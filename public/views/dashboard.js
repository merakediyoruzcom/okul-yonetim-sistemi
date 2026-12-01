import { api, escapeHtml, formatCurrency, formatDate, navigate } from '../app.js';

export async function renderDashboard(container, state) {
  const data = await api('/api/dashboard');

  if (data.role === 'parent') {
    const cards = data.children || [];
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Veli Bilgilendirme Özeti</h3>
          <span class="badge badge-info">${escapeHtml(data.settings?.school_name || '')}</span>
        </div>
        ${
          cards.length === 0
            ? '<div class="empty-state">Hesabınıza bağlı öğrenci bulunamadı. Okul idaresi ile iletişime geçin.</div>'
            : `<div class="grid-2">
                ${cards
                  .map(
                    (c) => `
                  <div class="card" style="margin-bottom:0;border-color:#CBD5E1;">
                    <div class="card-header" style="margin-bottom:10px;">
                      <div>
                        <strong style="font-size:16px;">${escapeHtml(c.student.first_name + ' ' + c.student.last_name)}</strong>
                        <div style="font-size:12px;color:#475569;">Okul No: ${escapeHtml(c.student.school_no)} • Sınıf: ${escapeHtml(c.student.class_name || '-')}</div>
                      </div>
                      <span class="badge badge-success">${escapeHtml(c.certificate)}</span>
                    </div>
                    <div class="kpi-grid" style="margin-bottom:12px;">
                      <div class="kpi-card" style="padding:10px 12px;">
                        <div class="kpi-label">Dönem Ortalaması</div>
                        <div class="kpi-value" style="font-size:20px;">${c.weighted_average !== null ? c.weighted_average : '-'}</div>
                      </div>
                      <div class="kpi-card" style="padding:10px 12px;">
                        <div class="kpi-label">Devamsızlık (Yok/Geç)</div>
                        <div class="kpi-value" style="font-size:20px;">${c.attendance.absent_count} / ${c.attendance.late_count}</div>
                      </div>
                      <div class="kpi-card" style="padding:10px 12px;">
                        <div class="kpi-label">Kalan Aidat/Ücret</div>
                        <div class="kpi-value" style="font-size:18px;">${formatCurrency(c.remaining_fee_total)}</div>
                      </div>
                    </div>
                    <div style="display:flex;gap:8px;flex-wrap:wrap;">
                      <button class="btn btn-primary btn-sm" data-go="academics" data-sid="${c.student.id}">Karne & Notlar</button>
                      <button class="btn btn-secondary btn-sm" data-go="attendance" data-sid="${c.student.id}">Devamsızlık</button>
                      <button class="btn btn-secondary btn-sm" data-go="finance" data-sid="${c.student.id}">Ödemeler</button>
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>`
        }
      </div>
    `;

    container.querySelectorAll('[data-go]').forEach((btn) => {
      btn.onclick = () => navigate(btn.dataset.go, { studentId: Number(btn.dataset.sid) });
    });
    return;
  }

  const att = data.attendance_today || { present: 0, absent: 0, late: 0, excused: 0 };
  const totalAtt = att.present + att.absent + att.late + att.excused;

  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">Aktif Öğrenci</div>
        <div class="kpi-value">${data.counts.students}</div>
        <div class="kpi-sub">${data.counts.classes} şubede kayıtlı</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Aktif Öğretmen</div>
        <div class="kpi-value">${data.counts.teachers}</div>
        <div class="kpi-sub">Kadro ve branş öğretmenleri</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Bugünkü Yoklama (${formatDate(data.today)})</div>
        <div class="kpi-value">${att.present} / ${totalAtt}</div>
        <div class="kpi-sub">Yok: ${att.absent} • Geç: ${att.late} • İzinli: ${att.excused}</div>
      </div>
      ${
        state.user.role === 'admin'
          ? `<div class="kpi-card">
              <div class="kpi-label">Bekleyen Tahsilat</div>
              <div class="kpi-value">${formatCurrency(data.pending_fee_total)}</div>
              <div class="kpi-sub">Tüm aktif öğrenciler toplamı</div>
            </div>`
          : ''
      }
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Hızlı İşlemler</h3>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button class="btn btn-primary" id="q-att">Günlük Yoklama Al</button>
        <button class="btn btn-secondary" id="q-grades">Sınav / Not Girişi</button>
        ${state.user.role === 'admin' ? '<button class="btn btn-secondary" id="q-student">Öğrenci Listesi</button>' : ''}
        ${state.user.role === 'admin' ? '<button class="btn btn-secondary" id="q-finance">Tahsilat İşlemleri</button>' : ''}
        <button class="btn btn-secondary" id="q-docs">Kimlik & Karne Yazdır</button>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Son Sınavlar</h3>
        </div>
        ${
          data.recent_exams.length === 0
            ? '<div class="empty-state">Henüz sınav tanımlanmadı.</div>'
            : `<div class="table-wrap"><table>
                <thead><tr><th>Sınıf</th><th>Ders</th><th>Sınav</th><th>Tarih</th></tr></thead>
                <tbody>
                  ${data.recent_exams
                    .map(
                      (e) => `<tr>
                        <td><span class="badge badge-info">${escapeHtml(e.class_name)}</span></td>
                        <td>${escapeHtml(e.subject_name)}</td>
                        <td>${escapeHtml(e.title)}</td>
                        <td class="tabular">${formatDate(e.exam_date)}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table></div>`
        }
      </div>

      ${
        state.user.role === 'admin'
          ? `<div class="card">
              <div class="card-header">
                <h3 class="card-title">Son Tahsilatlar</h3>
              </div>
              ${
                data.recent_payments.length === 0
                  ? '<div class="empty-state">Henüz tahsilat kaydı yok.</div>'
                  : `<div class="table-wrap"><table>
                      <thead><tr><th>Makbuz</th><th>Öğrenci</th><th>Tutar</th><th>Tarih</th></tr></thead>
                      <tbody>
                        ${data.recent_payments
                          .map(
                            (p) => `<tr>
                              <td class="tabular"><strong>${escapeHtml(p.receipt_no)}</strong></td>
                              <td>${escapeHtml(p.student_name)} (${escapeHtml(p.school_no)})</td>
                              <td class="tabular">${formatCurrency(p.amount)}</td>
                              <td class="tabular">${formatDate(p.payment_date)}</td>
                            </tr>`
                          )
                          .join('')}
                      </tbody>
                    </table></div>`
              }
            </div>`
          : ''
      }
    </div>
  `;

  document.getElementById('q-att').onclick = () => navigate('attendance');
  document.getElementById('q-grades').onclick = () => navigate('academics');
  document.getElementById('q-docs').onclick = () => navigate('documents');
  const qSt = document.getElementById('q-student');
  if (qSt) qSt.onclick = () => navigate('people');
  const qFin = document.getElementById('q-finance');
  if (qFin) qFin.onclick = () => navigate('finance');
}
