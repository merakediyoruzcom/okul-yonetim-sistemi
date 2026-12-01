import {
  api,
  escapeHtml,
  formatCurrency,
  formatDate,
  todayIso,
  numberToTurkishWords,
  printHtml,
} from '../app.js';

function schoolCrestSvg() {
  return `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L3 7v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-9-5z"/><path d="M9 12l2 2 4-4"/></svg>`;
}

function barcodeSvg(code) {
  const s = String(code || '0000');
  let bars = '';
  let x = 0;
  for (let i = 0; i < s.length; i++) {
    const val = s.charCodeAt(i);
    const w1 = (val % 2) + 1;
    const w2 = ((val >> 2) % 2) + 1;
    bars += `<rect x="${x}" y="0" width="${w1}" height="14" fill="#0F172A"/>`;
    x += w1 + 1.5;
    bars += `<rect x="${x}" y="0" width="${w2}" height="14" fill="#0F172A"/>`;
    x += w2 + 2;
  }
  return `<svg width="${Math.max(50, x)}" height="14" viewBox="0 0 ${Math.max(50, x)} 14">${bars}</svg>`;
}

export function buildIdCardsHtml(students, settings) {
  const schoolName = settings?.school_name || 'Okul';
  const year = settings?.academic_year || '';
  const cards = students
    .map((s) => {
      const initials = `${(s.first_name || 'Ö')[0]}${(s.last_name || '')[0] || ''}`.toUpperCase();
      return `
      <div class="id-card print-doc-sans">
        <div class="id-card-head">
          ${schoolCrestSvg()}
          <div>
            <div class="id-card-head-title">${escapeHtml(schoolName)}</div>
            <div class="id-card-head-sub">ÖĞRENCİ KİMLİK KARTI • ${escapeHtml(year)}</div>
          </div>
        </div>
        <div class="id-card-body">
          <div class="id-photo">${escapeHtml(initials)}</div>
          <div class="id-fields">
            <div class="id-name">${escapeHtml(s.first_name + ' ' + s.last_name)}</div>
            <div><strong>Okul No:</strong> ${escapeHtml(s.school_no)}</div>
            <div><strong>Sınıf / Şube:</strong> ${escapeHtml(s.class_name || '-')}</div>
            <div><strong>Doğum Tar.:</strong> ${formatDate(s.birth_date)}</div>
            <div><strong>Veli Tel:</strong> ${escapeHtml(s.guardian_phone || '-')}</div>
          </div>
        </div>
        <div class="id-card-foot">
          <span>${escapeHtml((settings?.district || '') + ' / ' + (settings?.province || ''))}</span>
          ${barcodeSvg(s.school_no)}
        </div>
      </div>`;
    })
    .join('');

  return `<div class="id-card-grid">${cards}</div>`;
}

export function buildReportCardHtml(data) {
  const { settings, student, term, subjects, weighted_average, certificate, attendance } = data;
  return `
    <div class="print-doc">
      <div class="official-header">
        <div class="ministry">T.C. MİLLÎ EĞİTİM BAKANLIĞI</div>
        <div class="school">${escapeHtml(settings?.school_name || '')}</div>
        <div class="doc-name">${escapeHtml(settings?.academic_year || '')} EĞİTİM ÖĞRETİM YILI • ${term}. DÖNEM KARNESİ</div>
      </div>

      <table class="official-table">
        <tr>
          <th style="width:18%;">Adı Soyadı</th><td style="width:32%;">${escapeHtml(student.first_name + ' ' + student.last_name)}</td>
          <th style="width:18%;">Okul No</th><td style="width:32%;">${escapeHtml(student.school_no)}</td>
        </tr>
        <tr>
          <th>Sınıf / Şube</th><td>${escapeHtml(student.class_name || '-')}</td>
          <th>T.C. Kimlik No</th><td>${escapeHtml(student.tc_no || '-')}</td>
        </tr>
      </table>

      <table class="official-table">
        <thead>
          <tr>
            <th>Dersin Adı</th>
            <th style="width:70px;">Haftalık Saat</th>
            <th>Sınav Puanları</th>
            <th style="width:85px;">Dönem Puanı</th>
            <th style="width:60px;">Not (5'lik)</th>
          </tr>
        </thead>
        <tbody>
          ${
            subjects.length === 0
              ? '<tr><td colspan="5" style="text-align:center;">Bu dönem için not kaydı bulunmuyor.</td></tr>'
              : subjects
                  .map(
                    (sub) => `<tr>
                      <td>${escapeHtml(sub.subject_name)}</td>
                      <td style="text-align:center;">${sub.weekly_hours}</td>
                      <td>${sub.exams.map((e) => `${escapeHtml(e.title)}: ${e.score !== null ? e.score : '-'}`).join(' | ')}</td>
                      <td style="text-align:center;"><strong>${sub.average !== null ? sub.average : '-'}</strong></td>
                      <td style="text-align:center;">${sub.five_scale !== null ? sub.five_scale : '-'}</td>
                    </tr>`
                  )
                  .join('')
          }
        </tbody>
      </table>

      <table class="official-table">
        <tr>
          <th>Dönem Ağırlıklı Ortalaması</th>
          <td><strong>${weighted_average !== null ? weighted_average : '-'}</strong></td>
          <th>Başarı Belgesi</th>
          <td><strong>${escapeHtml(certificate)}</strong></td>
        </tr>
        <tr>
          <th>Devamsızlık Özeti</th>
          <td colspan="3">Özürsüz Yok: ${attendance.absent_count} gün • Geç: ${attendance.late_count} gün • İzinli/Raporlu: ${attendance.excused_count} gün</td>
        </tr>
      </table>

      <div class="sign-row">
        <div class="sign-box">
          <div>Sınıf Rehber Öğretmeni</div>
          <div class="sign-line">${escapeHtml(student.advisor_name || 'İmza')}</div>
        </div>
        <div class="sign-box">
          <div>Düzenleme Tarihi: ${formatDate(todayIso())}</div>
          <div class="sign-line">${escapeHtml(settings?.principal_name || '')}<br/>Okul Müdürü</div>
        </div>
      </div>
    </div>
  `;
}

export function buildStudentCertHtml(student, settings) {
  return `
    <div class="print-doc" style="padding:12px 18px;">
      <div class="official-header">
        <div class="ministry">T.C.<br/>${escapeHtml((settings?.province || '').toUpperCase())} VALİLİĞİ<br/>${escapeHtml((settings?.district || '').toUpperCase())} İLÇE MİLLÎ EĞİTİM MÜDÜRLÜĞÜ</div>
        <div class="school">${escapeHtml(settings?.school_name || '')}</div>
        <div class="doc-name">ÖĞRENCİ BELGESİ</div>
      </div>

      <p style="text-align:right;font-size:13px;">Tarih: ${formatDate(todayIso())}</p>

      <table class="official-table">
        <tr><th style="width:32%;">T.C. Kimlik Numarası</th><td>${escapeHtml(student.tc_no || '-')}</td></tr>
        <tr><th>Adı ve Soyadı</th><td><strong>${escapeHtml(student.first_name + ' ' + student.last_name)}</strong></td></tr>
        <tr><th>Doğum Tarihi</th><td>${formatDate(student.birth_date)}</td></tr>
        <tr><th>Okul Numarası</th><td>${escapeHtml(student.school_no)}</td></tr>
        <tr><th>Sınıf / Şube</th><td>${escapeHtml(student.class_name || '-')}</td></tr>
        <tr><th>Öğretim Yılı</th><td>${escapeHtml(settings?.academic_year || '')}</td></tr>
        <tr><th>Kayıt Durumu</th><td>${student.status === 'active' ? 'Aktif Öğrenci' : student.status === 'graduated' ? 'Mezun' : 'Pasif'}</td></tr>
      </table>

      <p style="margin-top:20px;font-size:14px;line-height:1.7;text-indent:28px;">
        Yukarıda kimlik ve öğrenim bilgileri yazılı olan <strong>${escapeHtml(student.first_name + ' ' + student.last_name)}</strong>,
        okulumuzun ${escapeHtml(student.class_name || '-')} sınıfı ${escapeHtml(student.school_no)} numaralı kayıtlı öğrencisidir.
        İşbu belge ilgilinin isteği üzerine düzenlenmiştir.
      </p>

      <div class="sign-row" style="justify-content:flex-end;">
        <div class="sign-box">
          <div>Tasdik Olunur</div>
          <div class="sign-line">${escapeHtml(settings?.principal_name || '')}<br/>Okul Müdürü</div>
        </div>
      </div>
    </div>
  `;
}

export function buildReceiptHtml(payment, settings) {
  const methodTr =
    payment.method === 'havale' ? 'Havale / EFT' : payment.method === 'kart' ? 'Kredi Kartı' : 'Nakit';
  return `
    <div class="receipt-box print-doc-sans">
      <div class="official-header">
        <div class="school">${escapeHtml(settings?.school_name || '')}</div>
        <div style="font-size:12px;color:#475569;">${escapeHtml(settings?.address || '')} • Tel: ${escapeHtml(settings?.phone || '')}</div>
        <div class="doc-name">TAHSİLAT MAKBUZU</div>
      </div>

      <div class="receipt-meta">
        <div><strong>Makbuz No:</strong> ${escapeHtml(payment.receipt_no)}</div>
        <div><strong>Tarih:</strong> ${formatDate(payment.payment_date)}</div>
      </div>

      <table class="official-table">
        <tr><th style="width:28%;">Öğrenci Adı Soyadı</th><td>${escapeHtml(payment.first_name + ' ' + payment.last_name)} (${escapeHtml(payment.school_no)})</td></tr>
        <tr><th>Sınıf / Şube</th><td>${escapeHtml(payment.class_name || '-')}</td></tr>
        <tr><th>Veli Adı</th><td>${escapeHtml(payment.guardian_name || '-')}</td></tr>
        <tr><th>Ödeme Kalemi</th><td>${escapeHtml(payment.fee_title)} (${escapeHtml(payment.fee_category)})</td></tr>
        <tr><th>Ödeme Yöntemi</th><td>${escapeHtml(methodTr)}</td></tr>
        <tr><th>Tahsil Edilen Tutar</th><td><strong style="font-size:15px;">${formatCurrency(payment.amount)}</strong></td></tr>
        <tr><th>Yazı İle Tutar</th><td>${escapeHtml(numberToTurkishWords(payment.amount))}</td></tr>
        ${payment.note ? `<tr><th>Açıklama</th><td>${escapeHtml(payment.note)}</td></tr>` : ''}
      </table>

      <div class="sign-row">
        <div class="sign-box">
          <div>Ödemeyi Yapan</div>
          <div class="sign-line">${escapeHtml(payment.guardian_name || 'İmza')}</div>
        </div>
        <div class="sign-box">
          <div>Tahsil Eden Yetkili</div>
          <div class="sign-line">${escapeHtml(payment.recorded_by_name || settings?.principal_name || 'İmza')}</div>
        </div>
      </div>
    </div>
  `;
}

export async function renderDocuments(container, state) {
  const isTeacher = state.user.role === 'teacher';
  const [{ students }, { classes }, { settings }, payData] = await Promise.all([
    api('/api/students'),
    api('/api/classes'),
    api('/api/settings'),
    isTeacher ? Promise.resolve({ payments: [] }) : api('/api/payments'),
  ]);

  let currentDocType = 'idcard';
  let previewHtml = '';

  container.innerHTML = `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">Resmi Belge ve Kart Üretim Merkezi</h3>
        <button class="btn btn-primary" id="doc-print-now" disabled>Yazdır / PDF Kaydet</button>
      </div>
      <div class="form-grid" style="margin-bottom:14px;">
        <div class="form-group">
          <label class="form-label">Belge Türü</label>
          <select id="doc-type" class="form-control">
            <option value="idcard">Öğrenci Kimlik Kartı (Tek Öğrenci)</option>
            ${state.user.role !== 'parent' ? '<option value="idcard_class">Öğrenci Kimlik Kartı (Tüm Sınıf)</option>' : ''}
            <option value="reportcard">Dönem Karnesi</option>
            <option value="certificate">Öğrenci Belgesi</option>
            ${!isTeacher ? '<option value="receipt">Tahsilat Makbuzu</option>' : ''}
          </select>
        </div>
        <div class="form-group" id="doc-student-group">
          <label class="form-label">Öğrenci</label>
          <select id="doc-student" class="form-control">
            ${students.map((s) => `<option value="${s.id}">${escapeHtml(s.school_no)} - ${escapeHtml(s.first_name + ' ' + s.last_name)} (${escapeHtml(s.class_name || '-')})</option>`).join('')}
          </select>
        </div>
        <div class="form-group hidden" id="doc-class-group">
          <label class="form-label">Sınıf / Şube</label>
          <select id="doc-class" class="form-control">
            ${classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-group hidden" id="doc-term-group">
          <label class="form-label">Dönem</label>
          <select id="doc-term" class="form-control">
            <option value="1" ${settings?.current_term === 1 ? 'selected' : ''}>1. Dönem</option>
            <option value="2" ${settings?.current_term === 2 ? 'selected' : ''}>2. Dönem</option>
          </select>
        </div>
        <div class="form-group hidden" id="doc-payment-group">
          <label class="form-label">Makbuz Seçimi</label>
          <select id="doc-payment" class="form-control">
            ${payData.payments.map((p) => `<option value="${p.id}">${escapeHtml(p.receipt_no)} - ${escapeHtml(p.first_name + ' ' + p.last_name)} (${formatCurrency(p.amount)})</option>`).join('')}
          </select>
        </div>
      </div>
      <button class="btn btn-secondary" id="doc-generate-btn">Önizleme Oluştur</button>
    </div>

    <div class="doc-preview-frame" id="doc-preview">
      <div class="empty-state">Belge türünü seçip "Önizleme Oluştur" düğmesine tıklayın.</div>
    </div>
  `;

  const typeSel = document.getElementById('doc-type');
  function syncFields() {
    currentDocType = typeSel.value;
    document.getElementById('doc-student-group').classList.toggle('hidden', currentDocType === 'idcard_class' || currentDocType === 'receipt');
    document.getElementById('doc-class-group').classList.toggle('hidden', currentDocType !== 'idcard_class');
    document.getElementById('doc-term-group').classList.toggle('hidden', currentDocType !== 'reportcard');
    document.getElementById('doc-payment-group').classList.toggle('hidden', currentDocType !== 'receipt');
  }

  async function generatePreview() {
    syncFields();
    const previewEl = document.getElementById('doc-preview');
    const printBtn = document.getElementById('doc-print-now');

    if (currentDocType === 'idcard') {
      const sid = Number(document.getElementById('doc-student').value);
      const st = students.find((x) => x.id === sid);
      if (!st) return;
      previewHtml = buildIdCardsHtml([st], settings);
    } else if (currentDocType === 'idcard_class') {
      const cid = Number(document.getElementById('doc-class').value);
      const list = students.filter((x) => x.class_id === cid && x.status === 'active');
      if (list.length === 0) {
        previewEl.innerHTML = '<div class="empty-state">Bu sınıfta aktif öğrenci yok.</div>';
        printBtn.disabled = true;
        return;
      }
      previewHtml = buildIdCardsHtml(list, settings);
    } else if (currentDocType === 'reportcard') {
      const sid = Number(document.getElementById('doc-student').value);
      const term = Number(document.getElementById('doc-term').value);
      const data = await api(`/api/students/${sid}/report-card?term=${term}`);
      previewHtml = buildReportCardHtml(data);
    } else if (currentDocType === 'certificate') {
      const sid = Number(document.getElementById('doc-student').value);
      const st = students.find((x) => x.id === sid);
      if (!st) return;
      previewHtml = buildStudentCertHtml(st, settings);
    } else if (currentDocType === 'receipt') {
      const pid = document.getElementById('doc-payment').value;
      if (!pid) {
        previewEl.innerHTML = '<div class="empty-state">Henüz ödeme makbuzu yok.</div>';
        printBtn.disabled = true;
        return;
      }
      const data = await api(`/api/payments/${pid}/receipt`);
      previewHtml = buildReceiptHtml(data.payment, data.settings);
    }

    previewEl.innerHTML = previewHtml;
    printBtn.disabled = false;
  }

  typeSel.onchange = syncFields;
  document.getElementById('doc-generate-btn').onclick = generatePreview;
  document.getElementById('doc-print-now').onclick = () => {
    if (previewHtml) printHtml(previewHtml);
  };

  syncFields();
  if (students.length > 0) await generatePreview();
}
