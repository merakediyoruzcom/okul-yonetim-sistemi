import {
  api,
  escapeHtml,
  openModal,
  closeModal,
  showToast,
  printStudentIdCard,
  printStudentCertificate,
} from '../app.js';

let activeTab = 'students';

export async function renderPeople(container, state) {
  const isAdmin = state.user.role === 'admin';
  const [{ classes }, { teachers }] = await Promise.all([
    api('/api/classes'),
    api('/api/teachers'),
  ]);

  container.innerHTML = `
    <div class="tabs">
      <button class="tab-btn ${activeTab === 'students' ? 'active' : ''}" data-tab="students">Öğrenciler</button>
      <button class="tab-btn ${activeTab === 'teachers' ? 'active' : ''}" data-tab="teachers">Öğretmenler</button>
      <button class="tab-btn ${activeTab === 'classes' ? 'active' : ''}" data-tab="classes">Sınıflar & Şubeler</button>
    </div>
    <div id="people-body"></div>
  `;

  container.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.onclick = () => {
      activeTab = btn.dataset.tab;
      renderPeople(container, state);
    };
  });

  const body = document.getElementById('people-body');
  if (activeTab === 'students') await renderStudentsTab(body, classes, isAdmin);
  else if (activeTab === 'teachers') await renderTeachersTab(body, teachers, isAdmin, () => renderPeople(container, state));
  else await renderClassesTab(body, classes, teachers, isAdmin, () => renderPeople(container, state));
}

async function renderStudentsTab(body, classes, isAdmin) {
  let filterClass = '';
  let filterQ = '';

  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Öğrenci Kayıtları</h3>
        ${isAdmin ? '<button class="btn btn-primary" id="add-student-btn">+ Yeni Öğrenci</button>' : ''}
      </div>
      <div class="toolbar">
        <input id="st-search" class="form-control" type="search" placeholder="Okul no, ad soyad veya veli ara..." style="min-width:250px;" />
        <select id="st-class-filter" class="form-control">
          <option value="">Tüm Sınıflar</option>
          ${classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </div>
      <div class="table-wrap" id="students-table-wrap"></div>
    </div>
  `;

  async function loadTable() {
    const qs = new URLSearchParams();
    if (filterClass) qs.set('class_id', filterClass);
    if (filterQ) qs.set('q', filterQ);
    const { students } = await api(`/api/students?${qs.toString()}`);
    const wrap = document.getElementById('students-table-wrap');

    if (students.length === 0) {
      wrap.innerHTML = '<div class="empty-state">Kriterlere uygun öğrenci bulunamadı.</div>';
      return;
    }

    wrap.innerHTML = `
      <table>
        <thead>
          <tr>
            <th>Okul No</th>
            <th>Adı Soyadı</th>
            <th>Sınıf</th>
            <th>Veli & Telefon</th>
            <th>Durum</th>
            <th>İşlemler</th>
          </tr>
        </thead>
        <tbody>
          ${students
            .map(
              (s) => `<tr>
                <td class="tabular"><strong>${escapeHtml(s.school_no)}</strong></td>
                <td>${escapeHtml(s.first_name + ' ' + s.last_name)}</td>
                <td><span class="badge badge-info">${escapeHtml(s.class_name || '-')}</span></td>
                <td>${escapeHtml(s.guardian_name || '-')} ${s.guardian_phone ? `<br><small style="color:#64748B;">${escapeHtml(s.guardian_phone)}</small>` : ''}</td>
                <td><span class="badge ${s.status === 'active' ? 'badge-success' : 'badge-neutral'}">${s.status === 'active' ? 'Aktif' : s.status === 'graduated' ? 'Mezun' : 'Pasif'}</span></td>
                <td>
                  <div style="display:flex;gap:5px;flex-wrap:wrap;">
                    <button class="btn btn-secondary btn-sm" data-idcard="${s.id}">Kimlik</button>
                    <button class="btn btn-secondary btn-sm" data-cert="${s.id}">Belge</button>
                    ${isAdmin ? `<button class="btn btn-secondary btn-sm" data-edit="${s.id}">Düzenle</button>` : ''}
                    ${isAdmin ? `<button class="btn btn-danger btn-sm" data-del="${s.id}" data-name="${escapeHtml(s.first_name + ' ' + s.last_name)}">Sil</button>` : ''}
                  </div>
                </td>
              </tr>`
            )
            .join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('[data-idcard]').forEach((b) => {
      b.onclick = () => printStudentIdCard(Number(b.dataset.idcard));
    });
    wrap.querySelectorAll('[data-cert]').forEach((b) => {
      b.onclick = () => printStudentCertificate(Number(b.dataset.cert));
    });
    wrap.querySelectorAll('[data-edit]').forEach((b) => {
      b.onclick = () => {
        const st = students.find((x) => x.id === Number(b.dataset.edit));
        openStudentModal(st, classes, loadTable);
      };
    });
    wrap.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm(`${b.dataset.name} adlı öğrenciyi silmek istediğinize emin misiniz?`)) return;
        try {
          await api(`/api/students/${b.dataset.del}`, { method: 'DELETE' });
          showToast('Öğrenci kaydı silindi.', 'success');
          loadTable();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };
    });
  }

  document.getElementById('st-search').oninput = (e) => {
    filterQ = e.target.value.trim();
    loadTable();
  };
  document.getElementById('st-class-filter').onchange = (e) => {
    filterClass = e.target.value;
    loadTable();
  };
  const addBtn = document.getElementById('add-student-btn');
  if (addBtn) addBtn.onclick = () => openStudentModal(null, classes, loadTable);

  await loadTable();
}

function openStudentModal(student, classes, onSaved) {
  const isEdit = Boolean(student);
  const s = student || {
    school_no: '',
    tc_no: '',
    first_name: '',
    last_name: '',
    gender: 'K',
    birth_date: '',
    class_id: classes[0]?.id || '',
    guardian_name: '',
    guardian_relation: 'Anne',
    guardian_phone: '',
    address: '',
    status: 'active',
  };

  openModal(
    isEdit ? 'Öğrenci Düzenle' : 'Yeni Öğrenci Kaydı',
    `
    <form id="student-form">
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Okul No *</label>
          <input class="form-control" name="school_no" required value="${escapeHtml(s.school_no)}" />
        </div>
        <div class="form-group">
          <label class="form-label">T.C. Kimlik No (11 hane)</label>
          <input class="form-control" name="tc_no" maxlength="11" value="${escapeHtml(s.tc_no)}" placeholder="İsteğe bağlı" />
        </div>
        <div class="form-group">
          <label class="form-label">Ad *</label>
          <input class="form-control" name="first_name" required value="${escapeHtml(s.first_name)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Soyad *</label>
          <input class="form-control" name="last_name" required value="${escapeHtml(s.last_name)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Cinsiyet</label>
          <select class="form-control" name="gender">
            <option value="K" ${s.gender === 'K' ? 'selected' : ''}>Kız</option>
            <option value="E" ${s.gender === 'E' ? 'selected' : ''}>Erkek</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Doğum Tarihi</label>
          <input class="form-control" type="date" name="birth_date" value="${escapeHtml(s.birth_date)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Sınıf / Şube</label>
          <select class="form-control" name="class_id">
            <option value="">Atanmamış</option>
            ${classes.map((c) => `<option value="${c.id}" ${Number(s.class_id) === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Durum</label>
          <select class="form-control" name="status">
            <option value="active" ${s.status === 'active' ? 'selected' : ''}>Aktif</option>
            <option value="passive" ${s.status === 'passive' ? 'selected' : ''}>Pasif</option>
            <option value="graduated" ${s.status === 'graduated' ? 'selected' : ''}>Mezun</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label">Veli Adı Soyadı</label>
          <input class="form-control" name="guardian_name" value="${escapeHtml(s.guardian_name)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Yakınlık</label>
          <input class="form-control" name="guardian_relation" value="${escapeHtml(s.guardian_relation)}" />
        </div>
        <div class="form-group">
          <label class="form-label">Veli Telefon</label>
          <input class="form-control" name="guardian_phone" value="${escapeHtml(s.guardian_phone)}" />
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Adres</label>
        <input class="form-control" name="address" value="${escapeHtml(s.address)}" />
      </div>
    </form>
  `,
    `
      <button type="button" class="btn btn-secondary" id="st-cancel">Vazgeç</button>
      <button type="submit" form="student-form" class="btn btn-primary">${isEdit ? 'Güncelle' : 'Kaydet'}</button>
    `
  );

  document.getElementById('st-cancel').onclick = closeModal;
  document.getElementById('student-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    payload.class_id = payload.class_id ? Number(payload.class_id) : null;
    try {
      if (isEdit) {
        await api(`/api/students/${student.id}`, { method: 'PUT', body: payload });
        showToast('Öğrenci güncellendi.', 'success');
      } else {
        await api('/api/students', { method: 'POST', body: payload });
        showToast('Yeni öğrenci kaydedildi.', 'success');
      }
      closeModal();
      await onSaved();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

async function renderTeachersTab(body, teachers, isAdmin, reload) {
  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Öğretmen Kadrosu</h3>
        ${isAdmin ? '<button class="btn btn-primary" id="add-teacher-btn">+ Yeni Öğretmen</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Adı Soyadı</th><th>Branş</th><th>Telefon</th><th>E-posta</th><th>Durum</th>${isAdmin ? '<th>İşlem</th>' : ''}</tr></thead>
          <tbody>
            ${teachers
              .map(
                (t) => `<tr>
                  <td><strong>${escapeHtml(t.full_name)}</strong></td>
                  <td>${escapeHtml(t.branch)}</td>
                  <td>${escapeHtml(t.phone || '-')}</td>
                  <td>${escapeHtml(t.email || '-')}</td>
                  <td><span class="badge ${t.status === 'active' ? 'badge-success' : 'badge-neutral'}">${t.status === 'active' ? 'Aktif' : 'Pasif'}</span></td>
                  ${
                    isAdmin
                      ? `<td>
                          <button class="btn btn-secondary btn-sm" data-tedit="${t.id}">Düzenle</button>
                          <button class="btn btn-danger btn-sm" data-tdel="${t.id}">Sil</button>
                        </td>`
                      : ''
                  }
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (!isAdmin) return;
  document.getElementById('add-teacher-btn').onclick = () => openTeacherModal(null, reload);
  body.querySelectorAll('[data-tedit]').forEach((b) => {
    b.onclick = () => openTeacherModal(teachers.find((x) => x.id === Number(b.dataset.tedit)), reload);
  });
  body.querySelectorAll('[data-tdel]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Öğretmeni silmek istediğinize emin misiniz?')) return;
      try {
        await api(`/api/teachers/${b.dataset.tdel}`, { method: 'DELETE' });
        showToast('Öğretmen silindi.', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function openTeacherModal(teacher, reload) {
  const isEdit = Boolean(teacher);
  const t = teacher || { full_name: '', branch: '', phone: '', email: '', status: 'active' };
  openModal(
    isEdit ? 'Öğretmen Düzenle' : 'Yeni Öğretmen',
    `<form id="teacher-form">
      <div class="form-group"><label class="form-label">Adı Soyadı *</label><input class="form-control" name="full_name" required value="${escapeHtml(t.full_name)}" /></div>
      <div class="form-group"><label class="form-label">Branşı *</label><input class="form-control" name="branch" required value="${escapeHtml(t.branch)}" /></div>
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Telefon</label><input class="form-control" name="phone" value="${escapeHtml(t.phone)}" /></div>
        <div class="form-group"><label class="form-label">E-posta</label><input class="form-control" name="email" value="${escapeHtml(t.email)}" /></div>
      </div>
      <div class="form-group"><label class="form-label">Durum</label>
        <select class="form-control" name="status">
          <option value="active" ${t.status === 'active' ? 'selected' : ''}>Aktif</option>
          <option value="passive" ${t.status === 'passive' ? 'selected' : ''}>Pasif</option>
        </select>
      </div>
    </form>`,
    `<button class="btn btn-secondary" type="button" id="t-cancel">Vazgeç</button>
     <button class="btn btn-primary" type="submit" form="teacher-form">Kaydet</button>`
  );
  document.getElementById('t-cancel').onclick = closeModal;
  document.getElementById('teacher-form').onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api(isEdit ? `/api/teachers/${teacher.id}` : '/api/teachers', {
        method: isEdit ? 'PUT' : 'POST',
        body: payload,
      });
      closeModal();
      showToast('Öğretmen kaydedildi.', 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}

async function renderClassesTab(body, classes, teachers, isAdmin, reload) {
  body.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Sınıflar & Şubeler</h3>
        ${isAdmin ? '<button class="btn btn-primary" id="add-class-btn">+ Yeni Sınıf / Şube</button>' : ''}
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Sınıf Adı</th><th>Rehber Öğretmen</th><th>Derslik</th><th>Mevcut / Kontenjan</th>${isAdmin ? '<th>İşlem</th>' : ''}</tr></thead>
          <tbody>
            ${classes
              .map(
                (c) => `<tr>
                  <td><span class="badge badge-info">${escapeHtml(c.name)}</span></td>
                  <td>${escapeHtml(c.advisor_name || '-')}</td>
                  <td>${escapeHtml(c.room || '-')}</td>
                  <td class="tabular">${c.student_count} / ${c.capacity}</td>
                  ${
                    isAdmin
                      ? `<td>
                          <button class="btn btn-secondary btn-sm" data-cedit="${c.id}">Düzenle</button>
                          <button class="btn btn-danger btn-sm" data-cdel="${c.id}">Sil</button>
                        </td>`
                      : ''
                  }
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  if (!isAdmin) return;
  document.getElementById('add-class-btn').onclick = () => openClassModal(null, teachers, reload);
  body.querySelectorAll('[data-cedit]').forEach((b) => {
    b.onclick = () => openClassModal(classes.find((x) => x.id === Number(b.dataset.cedit)), teachers, reload);
  });
  body.querySelectorAll('[data-cdel]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Sınıfı silmek istediğinize emin misiniz?')) return;
      try {
        await api(`/api/classes/${b.dataset.cdel}`, { method: 'DELETE' });
        showToast('Sınıf silindi.', 'success');
        reload();
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}

function openClassModal(cls, teachers, reload) {
  const isEdit = Boolean(cls);
  const c = cls || { grade_level: 9, section: 'A', advisor_teacher_id: '', room: '', capacity: 30 };
  openModal(
    isEdit ? 'Sınıf Düzenle' : 'Yeni Sınıf / Şube',
    `<form id="class-form">
      <div class="form-grid">
        <div class="form-group"><label class="form-label">Sınıf Düzeyi (1-12) *</label><input class="form-control" type="number" min="1" max="12" name="grade_level" required value="${c.grade_level}" /></div>
        <div class="form-group"><label class="form-label">Şube (Örn: A) *</label><input class="form-control" name="section" required value="${escapeHtml(c.section)}" /></div>
        <div class="form-group"><label class="form-label">Derslik</label><input class="form-control" name="room" value="${escapeHtml(c.room)}" /></div>
        <div class="form-group"><label class="form-label">Kontenjan</label><input class="form-control" type="number" min="1" name="capacity" value="${c.capacity}" /></div>
      </div>
      <div class="form-group"><label class="form-label">Sınıf Rehber Öğretmeni</label>
        <select class="form-control" name="advisor_teacher_id">
          <option value="">Seçilmedi</option>
          ${teachers.map((t) => `<option value="${t.id}" ${Number(c.advisor_teacher_id) === t.id ? 'selected' : ''}>${escapeHtml(t.full_name)} (${escapeHtml(t.branch)})</option>`).join('')}
        </select>
      </div>
    </form>`,
    `<button class="btn btn-secondary" type="button" id="c-cancel">Vazgeç</button>
     <button class="btn btn-primary" type="submit" form="class-form">Kaydet</button>`
  );
  document.getElementById('c-cancel').onclick = closeModal;
  document.getElementById('class-form').onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.grade_level = Number(payload.grade_level);
    payload.capacity = Number(payload.capacity);
    payload.advisor_teacher_id = payload.advisor_teacher_id ? Number(payload.advisor_teacher_id) : null;
    payload.name = `${payload.grade_level}-${String(payload.section).trim().toUpperCase()}`;
    try {
      await api(isEdit ? `/api/classes/${cls.id}` : '/api/classes', {
        method: isEdit ? 'PUT' : 'POST',
        body: payload,
      });
      closeModal();
      showToast('Sınıf kaydedildi.', 'success');
      reload();
    } catch (err) {
      showToast(err.message, 'error');
    }
  };
}
