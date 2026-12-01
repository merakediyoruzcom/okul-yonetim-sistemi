import {
  api,
  escapeHtml,
  formatDate,
  openModal,
  closeModal,
  showToast,
  todayIso,
  printStudentReportCard,
} from '../app.js';

let activeTab = 'reportcard';
const DAYS = ['', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma'];

export async function renderAcademics(container, state) {
  const isParent = state.user.role === 'parent';
  const isAdmin = state.user.role === 'admin';
  if (isParent && activeTab === 'exams') activeTab = 'reportcard';
  if (!isParent && !state.routeParams?.studentId && activeTab === 'reportcard') {
    activeTab = 'exams';
  }

  const [{ classes }, { subjects }, { teachers }] = await Promise.all([
    api('/api/classes'),
    api('/api/subjects'),
    api('/api/teachers'),
  ]);

  container.innerHTML = `
    <div class="tabs">
      ${!isParent ? `<button class="tab-btn ${activeTab === 'exams' ? 'active' : ''}" data-tab="exams">Sınavlar & Not Girişi</button>` : ''}
      <button class="tab-btn ${activeTab === 'reportcard' ? 'active' : ''}" data-tab="reportcard">Karne & Not Durumu</button>
      <button class="tab-btn ${activeTab === 'timetable' ? 'active' : ''}" data-tab="timetable">Haftalık Ders Programı</button>
    </div>
    <div id="acad-body"></div>
  `;

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      renderAcademics(container, state);
    };
  });

  const body = document.getElementById('acad-body');
  if (activeTab === 'exams' && !isParent) {
    await renderExamsTab(body, classes, subjects, state);
  } else if (activeTab === 'reportcard') {
    await renderReportCardTab(body, state);
  } else {
    await renderTimetableTab(body, classes, subjects, teachers, isAdmin, isParent);
  }
}

async function renderExamsTab(body, classes, subjects, state) {
  let filterClass = classes[0]?.id || '';
  let filterTerm = state.settings?.current_term || 1;
  let selectedExamId = null;

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Sınavlar</h3>
        <button class="btn btn-primary" id="new-exam-btn">+ Yeni Sınav Tanımla</button>
      </div>
      <div class="toolbar">
        <select id="ex-class" class="form-control">
          <option value="">Tüm Sınıflar</option>
          ${classes.map((c) => `<option value="${c.id}" ${Number(filterClass) === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
        </select>
        <select id="ex-term" class="form-control">
          <option value="1" ${filterTerm === 1 ? 'selected' : ''}>1. Dönem</option>
          <option value="2" ${filterTerm === 2 ? 'selected' : ''}>2. Dönem</option>
        </select>
      </div>
      <div class="table-wrap" id="exams-list"></div>
    </div>
    <div class="card hidden" id="grade-entry-card"></div>
  `;

  async function loadExams() {
    const qs = new URLSearchParams();
    if (filterClass) qs.set('class_id', filterClass);
    if (filterTerm) qs.set('term', filterTerm);
    const { exams } = await api(`/api/exams?${qs.toString()}`);

    const listWrap = document.getElementById('exams-list');
    if (exams.length === 0) {
      listWrap.innerHTML = '<div class="empty-state">Seçili filtrede sınav bulunamadı.</div>';
      document.getElementById('grade-entry-card').classList.add('hidden');
      return;
    }

    listWrap.innerHTML = `
      <table>
        <thead><tr><th>Sınıf</th><th>Ders</th><th>Başlık</th><th>Tarih</th><th>Ağırlık</th><th>Notlu Öğrenci</th><th>İşlem</th></tr></thead>
        <tbody>
          ${exams
            .map(
              (ex) => `<tr>
                <td><span class="badge badge-info">${escapeHtml(ex.class_name)}</span></td>
                <td>${escapeHtml(ex.subject_name)}</td>
                <td><strong>${escapeHtml(ex.title)}</strong></td>
                <td class="tabular">${formatDate(ex.exam_date)}</td>
                <td class="tabular">${ex.weight}</td>
                <td class="tabular">${ex.graded_count}</td>
                <td>
                  <button class="btn btn-primary btn-sm" data-open-grades="${ex.id}">Not Girişi</button>
                  <button class="btn btn-danger btn-sm" data-del-exam="${ex.id}">Sil</button>
                </td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    listWrap.querySelectorAll('[data-open-grades]').forEach((b) => {
      b.onclick = () => loadGradeEditor(Number(b.dataset.openGrades));
    });
    listWrap.querySelectorAll('[data-del-exam]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('Sınavı ve tüm notlarını silmek istediğinize emin misiniz?')) return;
        await api(`/api/exams/${b.dataset.delExam}`, { method: 'DELETE' });
        showToast('Sınav silindi.', 'success');
        if (selectedExamId === Number(b.dataset.delExam)) {
          document.getElementById('grade-entry-card').classList.add('hidden');
        }
        loadExams();
      };
    });
  }

  async function loadGradeEditor(examId) {
    selectedExamId = examId;
    const data = await api(`/api/exams/${examId}/grades`);
    const card = document.getElementById('grade-entry-card');
    card.classList.remove('hidden');

    card.innerHTML = `
      <div class="card-header">
        <div>
          <h3 class="card-title">${escapeHtml(data.exam.class_name)} • ${escapeHtml(data.exam.subject_name)} — ${escapeHtml(data.exam.title)}</h3>
          <small style="color:#64748B;">0 ile 100 arasında not girin. Boş bırakılan alanlar değerlendirme dışı kalır.</small>
        </div>
        <button class="btn btn-success" id="save-grades-btn">Notları Kaydet</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Okul No</th><th>Adı Soyadı</th><th style="width:130px;">Puan (0-100)</th><th>Açıklama</th></tr></thead>
          <tbody>
            ${data.grades
              .map(
                (g) => `<tr>
                  <td class="tabular">${escapeHtml(g.school_no)}</td>
                  <td><strong>${escapeHtml(g.first_name + ' ' + g.last_name)}</strong></td>
                  <td><input type="number" min="0" max="100" step="0.5" class="form-control grade-score tabular" data-sid="${g.student_id}" value="${g.score !== null && g.score !== undefined ? g.score : ''}" /></td>
                  <td><input type="text" class="form-control grade-note" data-sid="${g.student_id}" value="${escapeHtml(g.note || '')}" /></td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById('save-grades-btn').onclick = async () => {
      const scores = [...card.querySelectorAll('.grade-score')];
      const payload = scores.map((inp) => {
        const sid = Number(inp.dataset.sid);
        const noteEl = card.querySelector(`.grade-note[data-sid="${sid}"]`);
        return {
          student_id: sid,
          score: inp.value === '' ? null : Number(inp.value),
          note: noteEl ? noteEl.value : '',
        };
      });
      try {
        await api(`/api/exams/${examId}/grades`, {
          method: 'POST',
          body: { grades: payload },
        });
        showToast('Sınav notları kaydedildi.', 'success');
        loadExams();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  }

  document.getElementById('ex-class').onchange = (e) => {
    filterClass = e.target.value;
    loadExams();
  };
  document.getElementById('ex-term').onchange = (e) => {
    filterTerm = Number(e.target.value);
    loadExams();
  };

  document.getElementById('new-exam-btn').onclick = () => {
    openModal(
      'Yeni Sınav Tanımla',
      `<form id="new-exam-form">
        <div class="form-grid">
          <div class="form-group"><label class="form-label">Sınıf *</label>
            <select class="form-control" name="class_id" required>
              ${classes.map((c) => `<option value="${c.id}" ${Number(filterClass) === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Ders *</label>
            <select class="form-control" name="subject_id" required>
              ${subjects.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label class="form-label">Dönem</label>
            <select class="form-control" name="term">
              <option value="1" ${filterTerm === 1 ? 'selected' : ''}>1. Dönem</option>
              <option value="2" ${filterTerm === 2 ? 'selected' : ''}>2. Dönem</option>
            </select>
          </div>
          <div class="form-group"><label class="form-label">Sınav Tarihi</label>
            <input class="form-control" type="date" name="exam_date" value="${todayIso()}" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-group"><label class="form-label">Sınav Başlığı *</label>
            <input class="form-control" name="title" required placeholder="Örn: 1. Yazılı" />
          </div>
          <div class="form-group"><label class="form-label">Ağırlık Katsayısı</label>
            <input class="form-control" type="number" step="0.1" min="0.1" name="weight" value="1" />
          </div>
        </div>
      </form>`,
      `<button class="btn btn-secondary" type="button" id="ex-cancel">Vazgeç</button>
       <button class="btn btn-primary" type="submit" form="new-exam-form">Oluştur</button>`
    );
    document.getElementById('ex-cancel').onclick = closeModal;
    document.getElementById('new-exam-form').onsubmit = async (e) => {
      e.preventDefault();
      const b = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await api('/api/exams', { method: 'POST', body: b });
        closeModal();
        showToast('Sınav oluşturuldu.', 'success');
        await loadExams();
        loadGradeEditor(res.exam.id);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  };

  await loadExams();
}

async function renderReportCardTab(body, state) {
  const { students } = await api('/api/students');
  if (students.length === 0) {
    body.innerHTML = '<div class="card empty-state">Görüntülenecek öğrenci yok.</div>';
    return;
  }

  let selectedStudent = state.routeParams?.studentId || students[0].id;
  let selectedTerm = state.settings?.current_term || 1;

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Dönem Karnesi & Not Çizelgesi</h3>
        <button class="btn btn-primary" id="rc-print-btn">Karne Yazdır</button>
      </div>
      <div class="toolbar">
        <select id="rc-student" class="form-control" style="min-width:260px;">
          ${students.map((s) => `<option value="${s.id}" ${Number(selectedStudent) === s.id ? 'selected' : ''}>${escapeHtml(s.school_no)} - ${escapeHtml(s.first_name + ' ' + s.last_name)} (${escapeHtml(s.class_name || '-')})</option>`).join('')}
        </select>
        <select id="rc-term" class="form-control">
          <option value="1" ${selectedTerm === 1 ? 'selected' : ''}>1. Dönem</option>
          <option value="2" ${selectedTerm === 2 ? 'selected' : ''}>2. Dönem</option>
        </select>
      </div>
      <div id="rc-view"></div>
    </div>
  `;

  async function loadCard() {
    const rc = await api(`/api/students/${selectedStudent}/report-card?term=${selectedTerm}`);
    const certBadge =
      rc.certificate === 'Takdir Belgesi'
        ? 'badge-success'
        : rc.certificate === 'Teşekkür Belgesi'
          ? 'badge-info'
          : 'badge-neutral';

    document.getElementById('rc-view').innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Öğrenci</div>
          <div class="kpi-value" style="font-size:18px;">${escapeHtml(rc.student.first_name + ' ' + rc.student.last_name)}</div>
          <div class="kpi-sub">No: ${escapeHtml(rc.student.school_no)} • Sınıf: ${escapeHtml(rc.student.class_name || '-')}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Ağırlıklı Ortalama</div>
          <div class="kpi-value">${rc.weighted_average !== null ? rc.weighted_average : '-'}</div>
          <div class="kpi-sub">${rc.has_fail ? '50 altı ders mevcut' : 'Tüm dersler geçer'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Başarı Belgesi</div>
          <div class="kpi-value" style="font-size:18px;"><span class="badge ${certBadge}" style="font-size:14px;padding:5px 12px;">${escapeHtml(rc.certificate)}</span></div>
          <div class="kpi-sub">85+ Takdir • 70+ Teşekkür</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Devamsızlık</div>
          <div class="kpi-value" style="font-size:20px;">${rc.attendance.absent_count} Gün Yok</div>
          <div class="kpi-sub">Geç: ${rc.attendance.late_count} • İzinli: ${rc.attendance.excused_count}</div>
        </div>
      </div>

      ${
        rc.subjects.length === 0
          ? '<div class="empty-state">Bu dönem için henüz sınav kaydı girilmemiş.</div>'
          : `<div class="table-wrap"><table>
              <thead><tr><th>Ders</th><th>Haftalık Saat</th><th>Sınav Notları</th><th>Ortalama</th><th>5\'lik Not</th><th>Durum</th></tr></thead>
              <tbody>
                ${rc.subjects
                  .map(
                    (sub) => `<tr>
                      <td><strong>${escapeHtml(sub.subject_name)}</strong></td>
                      <td class="tabular">${sub.weekly_hours}</td>
                      <td>${sub.exams.map((e) => `${escapeHtml(e.title)}: <strong>${e.score !== null ? e.score : '-'}</strong>`).join(' • ')}</td>
                      <td class="tabular"><strong>${sub.average !== null ? sub.average : '-'}</strong></td>
                      <td class="tabular">${sub.five_scale !== null ? sub.five_scale : '-'}</td>
                      <td>${
                        sub.passed === null
                          ? '<span class="badge badge-neutral">Bekliyor</span>'
                          : sub.passed
                            ? '<span class="badge badge-success">Geçti</span>'
                            : '<span class="badge badge-danger">Kaldı</span>'
                      }</td>
                    </tr>`
                  )
                  .join('')}
              </tbody>
            </table></div>`
      }
    `;
  }

  document.getElementById('rc-student').onchange = (e) => {
    selectedStudent = Number(e.target.value);
    loadCard();
  };
  document.getElementById('rc-term').onchange = (e) => {
    selectedTerm = Number(e.target.value);
    loadCard();
  };
  document.getElementById('rc-print-btn').onclick = () => {
    printStudentReportCard(selectedStudent, selectedTerm);
  };

  await loadCard();
}

async function renderTimetableTab(body, classes, subjects, teachers, isAdmin, isParent) {
  let allowedClasses = classes;
  if (isParent) {
    const { students } = await api('/api/students');
    const cIds = new Set(students.map((s) => s.class_id).filter(Boolean));
    allowedClasses = classes.filter((c) => cIds.has(c.id));
  }
  if (allowedClasses.length === 0) {
    body.innerHTML = '<div class="card empty-state">Görüntülenecek sınıf ders programı bulunamadı.</div>';
    return;
  }

  let selectedClass = allowedClasses[0].id;

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <div>
          <h3 class="card-title">Haftalık Ders Programı</h3>
          ${isAdmin ? '<small style="color:#64748B;">Ders atamak veya değiştirmek için ilgili hücreye tıklayın.</small>' : ''}
        </div>
        <select id="tt-class" class="form-control" style="width:auto;">
          ${allowedClasses.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap" id="tt-grid-wrap"></div>
    </div>
  `;

  async function loadGrid() {
    const { slots } = await api(`/api/timetable?class_id=${selectedClass}`);
    const slotMap = new Map();
    for (const sl of slots) {
      slotMap.set(`${sl.day_of_week}-${sl.period}`, sl);
    }

    let rowsHtml = '';
    for (let p = 1; p <= 8; p++) {
      let colsHtml = `<td class="tabular"><strong>${p}. Ders</strong></td>`;
      for (let d = 1; d <= 5; d++) {
        const sl = slotMap.get(`${d}-${p}`);
        colsHtml += `
          <td>
            <div class="tt-cell" data-day="${d}" data-period="${p}">
              ${
                sl
                  ? `<div class="tt-subj">${escapeHtml(sl.subject_name)}</div>
                     <div class="tt-meta">${escapeHtml(sl.teacher_name || '')}${sl.room ? ' • ' + escapeHtml(sl.room) : ''}</div>`
                  : `<div class="tt-empty">${isAdmin ? '+ Ata' : '-'}</div>`
              }
            </div>
          </td>
        `;
      }
      rowsHtml += `<tr>${colsHtml}</tr>`;
    }

    document.getElementById('tt-grid-wrap').innerHTML = `
      <table class="tt-grid">
        <thead>
          <tr><th>Saat</th><th>Pazartesi</th><th>Salı</th><th>Çarşamba</th><th>Perşembe</th><th>Cuma</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    `;

    if (isAdmin) {
      document.querySelectorAll('.tt-cell').forEach((cell) => {
        cell.onclick = () => {
          const day = Number(cell.dataset.day);
          const period = Number(cell.dataset.period);
          const existing = slotMap.get(`${day}-${period}`);
          openModal(
            `${DAYS[day]} — ${period}. Ders Saati`,
            `<form id="tt-slot-form">
              <div class="form-group"><label class="form-label">Ders (Boş bırakılırsa slot temizlenir)</label>
                <select class="form-control" name="subject_id">
                  <option value="">-- Ders Yok / Temizle --</option>
                  ${subjects.map((s) => `<option value="${s.id}" ${existing?.subject_id === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label class="form-label">Öğretmen</label>
                <select class="form-control" name="teacher_id">
                  <option value="">Seçilmedi</option>
                  ${teachers.map((t) => `<option value="${t.id}" ${existing?.teacher_id === t.id ? 'selected' : ''}>${escapeHtml(t.full_name)} (${escapeHtml(t.branch)})</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label class="form-label">Derslik</label>
                <input class="form-control" name="room" value="${escapeHtml(existing?.room || '')}" placeholder="Örn: Z-101" />
              </div>
            </form>`,
            `<button class="btn btn-secondary" type="button" id="tt-cancel">Vazgeç</button>
             <button class="btn btn-primary" type="submit" form="tt-slot-form">Kaydet</button>`
          );
          document.getElementById('tt-cancel').onclick = closeModal;
          document.getElementById('tt-slot-form').onsubmit = async (e) => {
            e.preventDefault();
            const fd = Object.fromEntries(new FormData(e.target).entries());
            try {
              await api('/api/timetable', {
                method: 'POST',
                body: {
                  class_id: selectedClass,
                  day_of_week: day,
                  period,
                  subject_id: fd.subject_id ? Number(fd.subject_id) : null,
                  teacher_id: fd.teacher_id ? Number(fd.teacher_id) : null,
                  room: fd.room,
                },
              });
              closeModal();
              showToast('Ders programı güncellendi.', 'success');
              loadGrid();
            } catch (err) {
              showToast(err.message, 'error');
            }
          };
        };
      });
    }
  }

  document.getElementById('tt-class').onchange = (e) => {
    selectedClass = Number(e.target.value);
    loadGrid();
  };
  await loadGrid();
}
