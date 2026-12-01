import { api, escapeHtml, formatDate, showToast, todayIso } from '../app.js';

let activeTab = 'take';

const STATUS_LABELS = {
  present: { text: 'Var', cls: 'badge-success' },
  absent: { text: 'Yok', cls: 'badge-danger' },
  late: { text: 'Geç', cls: 'badge-warning' },
  excused: { text: 'İzinli', cls: 'badge-info' },
};

export async function renderAttendance(container, state) {
  const isParent = state.user.role === 'parent';
  if (isParent) activeTab = 'report';

  const { classes } = await api('/api/classes');

  container.innerHTML = `
    <div class="tabs">
      ${!isParent ? `<button class="tab-btn ${activeTab === 'take' ? 'active' : ''}" data-tab="take">Günlük Yoklama</button>` : ''}
      <button class="tab-btn ${activeTab === 'report' ? 'active' : ''}" data-tab="report">Devamsızlık Raporu</button>
    </div>
    <div id="att-body"></div>
  `;

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      renderAttendance(container, state);
    };
  });

  const body = document.getElementById('att-body');
  if (activeTab === 'take' && !isParent) {
    await renderTakeTab(body, classes);
  } else {
    await renderReportTab(body, classes, state);
  }
}

async function renderTakeTab(body, classes) {
  if (classes.length === 0) {
    body.innerHTML = '<div class="card empty-state">Önce sınıf tanımlayın.</div>';
    return;
  }

  let selectedClass = classes[0].id;
  let selectedDate = todayIso();
  let currentRecords = [];

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Sınıf Yoklama Girişi</h3>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-secondary" id="mark-all-present">Tümü Var İşaretle</button>
          <button class="btn btn-primary" id="save-att-btn">Yoklamayı Kaydet</button>
        </div>
      </div>
      <div class="toolbar">
        <label class="form-label" style="margin:0;">Sınıf:</label>
        <select id="att-class" class="form-control">
          ${classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
        <label class="form-label" style="margin:0;">Tarih:</label>
        <input id="att-date" type="date" class="form-control" value="${selectedDate}" />
      </div>
      <div class="table-wrap" id="att-table"></div>
    </div>
  `;

  async function loadList() {
    const data = await api(`/api/attendance?class_id=${selectedClass}&date=${selectedDate}`);
    currentRecords = data.records.map((r) => ({
      ...r,
      status: r.status || 'present',
      note: r.note || '',
    }));
    renderTable();
  }

  function renderTable() {
    const wrap = document.getElementById('att-table');
    if (currentRecords.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Bu sınıfta aktif öğrenci bulunmuyor.</div>';
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr><th>Okul No</th><th>Adı Soyadı</th><th>Durum</th><th>Açıklama</th></tr>
        </thead>
        <tbody>
          ${currentRecords
            .map(
              (r, idx) => `<tr>
                <td class="tabular"><strong>${escapeHtml(r.school_no)}</strong></td>
                <td>${escapeHtml(r.first_name + ' ' + r.last_name)}</td>
                <td>
                  <div class="att-group" data-idx="${idx}">
                    ${[
                      ['present', 'Var'],
                      ['absent', 'Yok'],
                      ['late', 'Geç'],
                      ['excused', 'İzinli'],
                    ]
                      .map(
                        ([val, label]) =>
                          `<button type="button" class="att-btn ${r.status === val ? `active-${val}` : ''}" data-status="${val}">${label}</button>`
                      )
                      .join('')}
                  </div>
                </td>
                <td>
                  <input type="text" class="form-control att-note" data-idx="${idx}" value="${escapeHtml(r.note)}" placeholder="İsteğe bağlı not" style="padding:5px 8px;" />
                </td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.att-group').forEach((grp) => {
      const idx = Number(grp.dataset.idx);
      grp.querySelectorAll('.att-btn').forEach((btn) => {
        btn.onclick = () => {
          currentRecords[idx].status = btn.dataset.status;
          renderTable();
        };
      });
    });
    wrap.querySelectorAll('.att-note').forEach((inp) => {
      inp.oninput = () => {
        currentRecords[Number(inp.dataset.idx)].note = inp.value;
      };
    });
  }

  document.getElementById('att-class').onchange = (e) => {
    selectedClass = Number(e.target.value);
    loadList();
  };
  document.getElementById('att-date').onchange = (e) => {
    selectedDate = e.target.value;
    loadList();
  };
  document.getElementById('mark-all-present').onclick = () => {
    currentRecords = currentRecords.map((r) => ({ ...r, status: 'present' }));
    renderTable();
  };
  document.getElementById('save-att-btn').onclick = async () => {
    if (currentRecords.length === 0) return;
    try {
      await api('/api/attendance/bulk', {
        method: 'POST',
        body: {
          class_id: selectedClass,
          date: selectedDate,
          records: currentRecords.map((r) => ({
            student_id: r.student_id,
            status: r.status,
            note: r.note,
          })),
        },
      });
      showToast('Yoklama başarıyla kaydedildi.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  await loadList();
}

async function renderReportTab(body, classes, state) {
  const isParent = state.user.role === 'parent';
  const preStudent = state.routeParams?.studentId || '';

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Devamsızlık Özeti</h3>
      </div>
      <div class="toolbar">
        ${
          !isParent
            ? `<select id="rep-class" class="form-control">
                <option value="">Tüm Sınıflar</option>
                ${classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
              </select>`
            : ''
        }
        <input id="rep-from" type="date" class="form-control" title="Başlangıç Tarihi" />
        <input id="rep-to" type="date" class="form-control" title="Bitiş Tarihi" />
        <button class="btn btn-primary" id="rep-filter-btn">Listele</button>
      </div>
      <div class="table-wrap" id="rep-summary-wrap"></div>
    </div>
    <div class="card">
      <div class="card-header"><h3 class="card-title">Son Yoklama Kayıtları</h3></div>
      <div class="table-wrap" id="rep-logs-wrap"></div>
    </div>
  `;

  async function loadReport() {
    const qs = new URLSearchParams();
    const clsEl = document.getElementById('rep-class');
    if (clsEl && clsEl.value) qs.set('class_id', clsEl.value);
    if (preStudent) qs.set('student_id', preStudent);
    const fromVal = document.getElementById('rep-from').value;
    const toVal = document.getElementById('rep-to').value;
    if (fromVal) qs.set('from', fromVal);
    if (toVal) qs.set('to', toVal);

    const data = await api(`/api/attendance/report?${qs.toString()}`);

    document.getElementById('rep-summary-wrap').innerHTML =
      data.summary.length === 0
        ? '<div class="empty-state">Kayıt bulunamadı.</div>'
        : `<table>
            <thead><tr><th>Okul No</th><th>Adı Soyadı</th><th>Sınıf</th><th>Var</th><th>Yok (Özürsüz)</th><th>Geç</th><th>İzinli</th></tr></thead>
            <tbody>
              ${data.summary
                .map(
                  (r) => `<tr>
                    <td class="tabular">${escapeHtml(r.school_no)}</td>
                    <td><strong>${escapeHtml(r.first_name + ' ' + r.last_name)}</strong></td>
                    <td>${escapeHtml(r.class_name || '-')}</td>
                    <td class="tabular"><span class="badge badge-success">${r.present_count}</span></td>
                    <td class="tabular"><span class="badge ${r.absent_count > 0 ? 'badge-danger' : 'badge-neutral'}">${r.absent_count}</span></td>
                    <td class="tabular"><span class="badge ${r.late_count > 0 ? 'badge-warning' : 'badge-neutral'}">${r.late_count}</span></td>
                    <td class="tabular"><span class="badge badge-info">${r.excused_count}</span></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>`;

    document.getElementById('rep-logs-wrap').innerHTML =
      data.logs.length === 0
        ? '<div class="empty-state">Detay kaydı yok.</div>'
        : `<table>
            <thead><tr><th>Tarih</th><th>Sınıf</th><th>Öğrenci</th><th>Durum</th><th>Not</th></tr></thead>
            <tbody>
              ${data.logs
                .map((l) => {
                  const st = STATUS_LABELS[l.status] || { text: l.status, cls: 'badge-neutral' };
                  return `<tr>
                    <td class="tabular">${formatDate(l.date)}</td>
                    <td>${escapeHtml(l.class_name)}</td>
                    <td>${escapeHtml(l.first_name + ' ' + l.last_name)} (${escapeHtml(l.school_no)})</td>
                    <td><span class="badge ${st.cls}">${st.text}</span></td>
                    <td>${escapeHtml(l.note || '-')}</td>
                  </tr>`;
                })
                .join('')}
            </tbody>
          </table>`;
  }

  document.getElementById('rep-filter-btn').onclick = loadReport;
  await loadReport();
}
