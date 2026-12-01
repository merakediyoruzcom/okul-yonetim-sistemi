import { api, escapeHtml, openModal, closeModal, showToast, roleLabel } from '../app.js';

export async function renderSettings(container, state) {
  const [{ settings }, { users }, { subjects }, { students }, { teachers }] = await Promise.all([
    api('/api/settings'),
    api('/api/users'),
    api('/api/subjects'),
    api('/api/students'),
    api('/api/teachers'),
  ]);

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Okul Bilgileri</h3>
        </div>
        <form id="settings-form">
          <div class="form-group"><label class="form-label">Okul Adı</label><input class="form-control" name="school_name" required value="${escapeHtml(settings.school_name)}" /></div>
          <div class="form-grid">
            <div class="form-group"><label class="form-label">İl</label><input class="form-control" name="province" value="${escapeHtml(settings.province)}" /></div>
            <div class="form-group"><label class="form-label">İlçe</label><input class="form-control" name="district" value="${escapeHtml(settings.district)}" /></div>
            <div class="form-group"><label class="form-label">Okul Müdürü</label><input class="form-control" name="principal_name" value="${escapeHtml(settings.principal_name)}" /></div>
            <div class="form-group"><label class="form-label">Telefon</label><input class="form-control" name="phone" value="${escapeHtml(settings.phone)}" /></div>
            <div class="form-group"><label class="form-label">Eğitim Öğretim Yılı</label><input class="form-control" name="academic_year" value="${escapeHtml(settings.academic_year)}" /></div>
            <div class="form-group"><label class="form-label">Aktif Dönem</label>
              <select class="form-control" name="current_term">
                <option value="1" ${settings.current_term === 1 ? 'selected' : ''}>1. Dönem</option>
                <option value="2" ${settings.current_term === 2 ? 'selected' : ''}>2. Dönem</option>
              </select>
            </div>
          </div>
          <div class="form-group"><label class="form-label">Adres</label><input class="form-control" name="address" value="${escapeHtml(settings.address)}" /></div>
          <button type="submit" class="btn btn-primary">Bilgileri Kaydet</button>
        </form>
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Veritabanı Yedekleme & Ders Tanımları</h3>
          <a href="/api/backup" class="btn btn-success btn-sm">SQLite Yedeği İndir (.db)</a>
        </div>
        <p style="font-size:13px;color:#475569;margin-top:0;">
          Tüm öğrenci, yoklama, not ve tahsilat verileri yerel SQLite dosyasında tutulur. Yedek düğmesi sistem çalışırken tutarlı bir kopya indirir.
        </p>

        <hr style="border:none;border-top:1px solid #E2E8F0;margin:16px 0;" />

        <div class="card-header" style="margin-bottom:8px;">
          <h4 class="card-title">Ders Listesi</h4>
          <button type="button" class="btn btn-secondary btn-sm" id="add-subj-btn">+ Ders Ekle</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Kod</th><th>Ders Adı</th><th>Haftalık Saat</th><th>İşlem</th></tr></thead>
            <tbody>
              ${subjects
                .map(
                  (sub) => `<tr>
                    <td class="tabular"><strong>${escapeHtml(sub.code)}</strong></td>
                    <td>${escapeHtml(sub.name)}</td>
                    <td class="tabular">${sub.weekly_hours}</td>
                    <td><button class="btn btn-danger btn-sm" data-delsubj="${sub.id}">Sil</button></td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Kullanıcı Hesapları (Yönetici / Öğretmen / Veli)</h3>
        <button class="btn btn-primary" id="add-user-btn">+ Yeni Kullanıcı</button>
      </div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Kullanıcı Adı</th><th>Adı Soyadı</th><th>Rol</th><th>Durum</th><th>İşlemler</th></tr></thead>
          <tbody>
            ${users
              .map(
                (u) => `<tr>
                  <td><strong>${escapeHtml(u.username)}</strong></td>
                  <td>${escapeHtml(u.full_name)}</td>
                  <td><span class="badge badge-info">${escapeHtml(roleLabel(u.role))}</span></td>
                  <td><span class="badge ${u.active ? 'badge-success' : 'badge-neutral'}">${u.active ? 'Aktif' : 'Pasif'}</span></td>
                  <td>
                    <div style="display:flex;gap:6px;">
                      <button class="btn btn-secondary btn-sm" data-pwd="${u.id}" data-uname="${escapeHtml(u.username)}">Şifre Sıfırla</button>
                      ${u.id !== state.user.id ? `<button class="btn btn-secondary btn-sm" data-toggle="${u.id}">${u.active ? 'Pasife Al' : 'Aktifleştir'}</button>` : ''}
                    </div>
                  </td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('settings-form').onsubmit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    payload.current_term = Number(payload.current_term);
    try {
      const res = await api('/api/settings', { method: 'PUT', body: payload });
      state.settings = res.settings;
      showToast('Okul bilgileri güncellendi.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  };

  document.getElementById('add-subj-btn').onclick = () => {
    openModal(
      'Yeni Ders Tanımla',
      `<form id="subj-form">
        <div class="form-group"><label class="form-label">Ders Adı *</label><input class="form-control" name="name" required placeholder="Örn: Kimya" /></div>
        <div class="form-grid">
          <div class="form-group"><label class="form-label">Ders Kodu *</label><input class="form-control" name="code" required placeholder="Örn: KIM" /></div>
          <div class="form-group"><label class="form-label">Haftalık Saat *</label><input class="form-control" type="number" min="1" max="20" name="weekly_hours" value="2" required /></div>
        </div>
      </form>`,
      `<button type="button" class="btn btn-secondary" id="sj-cancel">Vazgeç</button>
       <button type="submit" form="subj-form" class="btn btn-primary">Kaydet</button>`
    );
    document.getElementById('sj-cancel').onclick = closeModal;
    document.getElementById('subj-form').onsubmit = async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(e.target).entries());
      fd.weekly_hours = Number(fd.weekly_hours);
      try {
        await api('/api/subjects', { method: 'POST', body: fd });
        closeModal();
        showToast('Ders eklendi.', 'success');
        renderSettings(container, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  };

  container.querySelectorAll('[data-delsubj]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('Bu dersi silmek istediğinize emin misiniz?')) return;
      try {
        await api(`/api/subjects/${b.dataset.delsubj}`, { method: 'DELETE' });
        showToast('Ders silindi.', 'success');
        renderSettings(container, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  document.getElementById('add-user-btn').onclick = () => {
    openModal(
      'Yeni Kullanıcı Hesabı',
      `<form id="user-form">
        <div class="form-grid">
          <div class="form-group"><label class="form-label">Kullanıcı Adı *</label><input class="form-control" name="username" required /></div>
          <div class="form-group"><label class="form-label">Parola (min 4 karakter) *</label><input class="form-control" type="password" name="password" required minlength="4" /></div>
          <div class="form-group"><label class="form-label">Adı Soyadı *</label><input class="form-control" name="full_name" required /></div>
          <div class="form-group"><label class="form-label">Rol *</label>
            <select class="form-control" name="role" id="new-user-role">
              <option value="teacher">Öğretmen</option>
              <option value="parent">Veli</option>
              <option value="admin">Yönetici</option>
            </select>
          </div>
        </div>
        <div class="form-group" id="link-teacher-box">
          <label class="form-label">Öğretmen Kaydına Bağla (İsteğe Bağlı)</label>
          <select class="form-control" name="teacher_id">
            <option value="">Seçilmedi</option>
            ${teachers.map((t) => `<option value="${t.id}">${escapeHtml(t.full_name)} (${escapeHtml(t.branch)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group hidden" id="link-student-box">
          <label class="form-label">Veliye Öğrenci Bağla (Ctrl ile çoklu seçim)</label>
          <select class="form-control" name="student_ids" multiple size="5">
            ${students.map((s) => `<option value="${s.id}">${escapeHtml(s.school_no)} - ${escapeHtml(s.first_name + ' ' + s.last_name)}</option>`).join('')}
          </select>
        </div>
      </form>`,
      `<button type="button" class="btn btn-secondary" id="u-cancel">Vazgeç</button>
       <button type="submit" form="user-form" class="btn btn-primary">Oluştur</button>`
    );

    const roleSel = document.getElementById('new-user-role');
    roleSel.onchange = () => {
      document.getElementById('link-teacher-box').classList.toggle('hidden', roleSel.value !== 'teacher');
      document.getElementById('link-student-box').classList.toggle('hidden', roleSel.value !== 'parent');
    };
    document.getElementById('u-cancel').onclick = closeModal;
    document.getElementById('user-form').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.target;
      const fd = new FormData(form);
      const payload = {
        username: fd.get('username'),
        password: fd.get('password'),
        full_name: fd.get('full_name'),
        role: fd.get('role'),
        teacher_id: fd.get('teacher_id') ? Number(fd.get('teacher_id')) : null,
        student_ids: fd.getAll('student_ids').map(Number),
      };
      try {
        await api('/api/users', { method: 'POST', body: payload });
        closeModal();
        showToast('Kullanıcı oluşturuldu.', 'success');
        renderSettings(container, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  };

  container.querySelectorAll('[data-toggle]').forEach((b) => {
    b.onclick = async () => {
      try {
        await api(`/api/users/${b.dataset.toggle}/toggle`, { method: 'PUT' });
        showToast('Kullanıcı durumu güncellendi.', 'success');
        renderSettings(container, state);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });

  container.querySelectorAll('[data-pwd]').forEach((b) => {
    b.onclick = async () => {
      const nextPwd = prompt(`${b.dataset.uname} için yeni parola girin (en az 4 karakter):`);
      if (!nextPwd) return;
      try {
        await api(`/api/users/${b.dataset.pwd}/password`, {
          method: 'PUT',
          body: { password: nextPwd },
        });
        showToast('Parola güncellendi.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
  });
}
