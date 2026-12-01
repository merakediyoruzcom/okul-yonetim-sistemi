import {
  api,
  escapeHtml,
  formatCurrency,
  formatDate,
  openModal,
  closeModal,
  showToast,
  todayIso,
  printPaymentReceipt,
} from '../app.js';

let activeTab = 'fees';

const FEE_STATUS_MAP = {
  odendi: { text: 'Ödendi', cls: 'badge-success' },
  kismi: { text: 'Kısmi Ödeme', cls: 'badge-info' },
  gecikti: { text: 'Gecikti', cls: 'badge-danger' },
  bekliyor: { text: 'Bekliyor', cls: 'badge-warning' },
};

const METHOD_MAP = {
  nakit: 'Nakit',
  havale: 'Havale / EFT',
  kart: 'Kredi Kartı',
};

export async function renderFinance(container, state) {
  const isAdmin = state.user.role === 'admin';
  const [{ students }, { classes }] = await Promise.all([
    api('/api/students'),
    api('/api/classes'),
  ]);

  container.innerHTML = `
    <div class="tabs">
      <button class="tab-btn ${activeTab === 'fees' ? 'active' : ''}" data-tab="fees">Ücret & Taksit Takibi</button>
      <button class="tab-btn ${activeTab === 'payments' ? 'active' : ''}" data-tab="payments">Ödemeler & Makbuzlar</button>
    </div>
    <div id="fin-body"></div>
  `;

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      renderFinance(container, state);
    };
  });

  const body = document.getElementById('fin-body');
  if (activeTab === 'fees') {
    await renderFeesTab(body, students, classes, isAdmin, state);
  } else {
    await renderPaymentsTab(body, students, state);
  }
}

async function renderFeesTab(body, students, classes, isAdmin, state) {
  let filterStudent = state.routeParams?.studentId || '';
  let filterStatus = '';

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Ücret / Aidat Tahakkukları</h3>
        ${isAdmin ? '<button class="btn btn-primary" id="new-fee-btn">+ Yeni Ücret / Taksit</button>' : ''}
      </div>
      <div class="toolbar">
        <select id="fee-student-filter" class="form-control" style="min-width:220px;">
          <option value="">Tüm Öğrenciler</option>
          ${students.map((s) => `<option value="${s.id}" ${Number(filterStudent) === s.id ? 'selected' : ''}>${escapeHtml(s.school_no)} - ${escapeHtml(s.first_name + ' ' + s.last_name)}</option>`).join('')}
        </select>
        <select id="fee-status-filter" class="form-control">
          <option value="">Tüm Durumlar</option>
          <option value="bekliyor">Bekliyor</option>
          <option value="kismi">Kısmi Ödeme</option>
          <option value="gecikti">Gecikti</option>
          <option value="odendi">Ödendi</option>
        </select>
      </div>
      <div class="table-wrap" id="fees-table-wrap"></div>
    </div>
  `;

  async function loadFees() {
    const qs = new URLSearchParams();
    if (filterStudent) qs.set('student_id', filterStudent);
    if (filterStatus) qs.set('status', filterStatus);
    const { fees } = await api(`/api/fees?${qs.toString()}`);

    const wrap = document.getElementById('fees-table-wrap');
    if (fees.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Kayıtlı ücret kalemi bulunamadı.</div>';
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Öğrenci</th>
            <th>Kalem / Açıklama</th>
            <th>Vade</th>
            <th>Net Tutar</th>
            <th>Ödenen</th>
            <th>Kalan</th>
            <th>Durum</th>
            ${isAdmin ? '<th>İşlem</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${fees
            .map((f) => {
              const st = FEE_STATUS_MAP[f.computed_status] || { text: f.computed_status, cls: 'badge-neutral' };
              return `<tr>
                <td><strong>${escapeHtml(f.first_name + ' ' + f.last_name)}</strong><br><small style="color:#64748B;">${escapeHtml(f.school_no)} • ${escapeHtml(f.class_name || '-')}</small></td>
                <td>${escapeHtml(f.title)}<br><small style="color:#64748B;">${escapeHtml(f.category)}</small></td>
                <td class="tabular">${formatDate(f.due_date)}</td>
                <td class="tabular">${formatCurrency(f.net_amount)}</td>
                <td class="tabular">${formatCurrency(f.paid_amount)}</td>
                <td class="tabular"><strong>${formatCurrency(f.remaining_amount)}</strong></td>
                <td><span class="badge ${st.cls}">${st.text}</span></td>
                ${
                  isAdmin
                    ? `<td>
                        <div style="display:flex;gap:6px;">
                          ${f.remaining_amount > 0 ? `<button class="btn btn-success btn-sm" data-pay="${f.id}">Tahsilat Al</button>` : ''}
                          <button class="btn btn-danger btn-sm" data-delfee="${f.id}">Sil</button>
                        </div>
                      </td>`
                    : ''
                }
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-pay]').forEach((btn) => {
      btn.onclick = () => {
        const fee = fees.find((x) => x.id === Number(btn.dataset.pay));
        openPaymentModal(fee, loadFees);
      };
    });
    wrap.querySelectorAll('[data-delfee]').forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm('Ücret kalemini ve bağlı ödemeleri silmek istiyor musunuz?')) return;
        try {
          await api(`/api/fees/${btn.dataset.delfee}`, { method: 'DELETE' });
          showToast('Ücret kalemi silindi.', 'success');
          loadFees();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  }

  document.getElementById('fee-student-filter').onchange = (e) => {
    filterStudent = e.target.value;
    loadFees();
  };
  document.getElementById('fee-status-filter').onchange = (e) => {
    filterStatus = e.target.value;
    loadFees();
  };
  const newBtn = document.getElementById('new-fee-btn');
  if (newBtn) newBtn.onclick = () => openNewFeeModal(students, classes, loadFees);

  await loadFees();
}

function openNewFeeModal(students, classes, reload) {
  openModal(
    'Yeni Ücret / Aidat Tahakkuku',
    `<form id="new-fee-form">
      <div class="form-group">
        <label class="form-label">Hedef Seçimi</label>
        <select class="form-control" id="fee-target-type">
          <option value="student">Tek Öğrenci</option>
          <option value="class">Tüm Sınıf (Toplu Tahakkuk)</option>
        </select>
      </div>
      <div class="form-group" id="fee-student-box">
        <label class="form-label">Öğrenci *</label>
        <select class="form-control" name="student_id">
          ${students.map((s) => `<option value="${s.id}">${escapeHtml(s.school_no)} - ${escapeHtml(s.first_name + ' ' + s.last_name)} (${escapeHtml(s.class_name || '-')})</option>`).join('')}
        </select>
      </div>
      <div class="form-group hidden" id="fee-class-box">
        <label class="form-label">Sınıf *</label>
        <select class="form-control" name="class_id">
          ${classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Ücret Başlığı *</label><input class="form-control" name="title" required placeholder="Örn: Yıllık Aidat" /></div>
        <div class="form-group"><label class="form-label">Kategori</label>
          <select class="form-control" name="category">
            <option value="Aidat">Aidat</option>
            <option value="Yemek">Yemek</option>
            <option value="Servis">Servis</option>
            <option value="Etkinlik">Etkinlik / Gezi</option>
            <option value="Kitap/Materyal">Kitap / Materyal</option>
          </select>
        </div>
        <div class="form-group"><label class="form-label">Toplam Tutar (TL) *</label><input class="form-control" type="number" step="0.01" min="1" name="amount" required /></div>
        <div class="form-group"><label class="form-label">İndirim (TL)</label><input class="form-control" type="number" step="0.01" min="0" name="discount" value="0" /></div>
        <div class="form-group"><label class="form-label">Taksit Sayısı (1-12)</label><input class="form-control" type="number" min="1" max="12" name="installments" value="1" /></div>
        <div class="form-group"><label class="form-label">İlk Vade Tarihi</label><input class="form-control" type="date" name="due_date" value="${todayIso()}" /></div>
      </div>
    </form>`,
    `<button type="button" class="btn btn-secondary" id="nf-cancel">Vazgeç</button>
     <button type="submit" form="new-fee-form" class="btn btn-primary">Tahakkuk Oluştur</button>`
  );

  const typeSel = document.getElementById('fee-target-type');
  typeSel.onchange = () => {
    const isClass = typeSel.value === 'class';
    document.getElementById('fee-student-box').classList.toggle('hidden', isClass);
    document.getElementById('fee-class-box').classList.toggle('hidden', !isClass);
  };
  document.getElementById('nf-cancel').onclick = closeModal;
  document.getElementById('new-fee-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    const payload = {
      title: fd.title,
      category: fd.category,
      amount: Number(fd.amount),
      discount: Number(fd.discount || 0),
      installments: Number(fd.installments || 1),
      due_date: fd.due_date,
    };
    if (typeSel.value === 'class') payload.class_id = Number(fd.class_id);
    else payload.student_id = Number(fd.student_id);

    try {
      const res = await api('/api/fees', { method: 'POST', body: payload });
      closeModal();
      showToast(`${res.created_count} adet ücret kalemi oluşturuldu.`, 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

function openPaymentModal(fee, reload) {
  openModal(
    'Tahsilat Al & Makbuz Kes',
    `<div style="margin-bottom:12px;padding:10px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:6px;">
      <div><strong>${escapeHtml(fee.first_name + ' ' + fee.last_name)}</strong> (${escapeHtml(fee.school_no)})</div>
      <div style="font-size:12.5px;color:#475569;">${escapeHtml(fee.title)} • Kalan Bakiye: <strong>${formatCurrency(fee.remaining_amount)}</strong></div>
    </div>
    <form id="pay-form">
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Tahsil Edilen Tutar (TL) *</label>
          <input class="form-control" type="number" step="0.01" min="0.01" max="${fee.remaining_amount}" name="amount" required value="${fee.remaining_amount}" />
        </div>
        <div class="form-group"><label class="form-label">Ödeme Tarihi</label>
          <input class="form-control" type="date" name="payment_date" value="${todayIso()}" />
        </div>
        <div class="form-group"><label class="form-label">Ödeme Yöntemi</label>
          <select class="form-control" name="method">
            <option value="nakit">Nakit</option>
            <option value="havale">Havale / EFT</option>
            <option value="kart">Kredi Kartı</option>
          </select>
        </div>
      </div>
      <div class="form-group"><label class="form-label">Açıklama</label>
        <input class="form-control" name="note" placeholder="İsteğe bağlı not" />
      </div>
    </form>`,
    `<button type="button" class="btn btn-secondary" id="p-cancel">Vazgeç</button>
     <button type="submit" form="pay-form" class="btn btn-success">Tahsilatı Kaydet</button>`
  );

  document.getElementById('p-cancel').onclick = closeModal;
  document.getElementById('pay-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target).entries());
    try {
      const res = await api('/api/payments', {
        method: 'POST',
        body: {
          fee_item_id: fee.id,
          amount: Number(fd.amount),
          payment_date: fd.payment_date,
          method: fd.method,
          note: fd.note,
        },
      });
      closeModal();
      showToast(`Makbuz kesildi: ${res.payment.receipt_no}`, 'success');
      await reload();
      if (confirm(`Tahsilat kaydedildi (${res.payment.receipt_no}). Makbuzu şimdi yazdırmak ister misiniz?`)) {
        printPaymentReceipt(res.payment.id);
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

async function renderPaymentsTab(body, students, state) {
  const qs = state.routeParams?.studentId ? `?student_id=${state.routeParams.studentId}` : '';
  const { payments } = await api(`/api/payments${qs}`);

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Ödeme & Makbuz Geçmişi</h3>
      </div>
      ${
        payments.length === 0
          ? '<div class="empty-state">Henüz tahsilat kaydı bulunmuyor.</div>'
          : `<div class="table-wrap"><table>
              <thead><tr><th>Makbuz No</th><th>Tarih</th><th>Öğrenci</th><th>Kalem</th><th>Yöntem</th><th>Tutar</th><th>İşlem</th></tr></thead>
              <tbody>
                ${payments
                  .map(
                    (p) => `<tr>
                      <td class="tabular"><strong>${escapeHtml(p.receipt_no)}</strong></td>
                      <td class="tabular">${formatDate(p.payment_date)}</td>
                      <td>${escapeHtml(p.first_name + ' ' + p.last_name)} (${escapeHtml(p.school_no)})</td>
                      <td>${escapeHtml(p.fee_title)}</td>
                      <td>${escapeHtml(METHOD_MAP[p.method] || p.method)}</td>
                      <td class="tabular"><strong>${formatCurrency(p.amount)}</strong></td>
                      <td><button class="btn btn-secondary btn-sm" data-rec="${p.id}">Makbuz Yazdır</button></td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table></div>`
      }
    </div>
  `;

  body.querySelectorAll('[data-rec]').forEach((b) => {
    b.onclick = () => printPaymentReceipt(Number(b.dataset.rec));
  });
}
