'use strict';

const { hashPassword } = require('./auth');
const { withTransaction } = require('./db');

function isoDateOffset(daysOffset) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function seedIfEmpty(db) {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if (row && Number(row.cnt) > 0) {
    return false;
  }

  withTransaction(db, () => {
    db.prepare(
      `INSERT OR IGNORE INTO school_settings
       (id, school_name, province, district, principal_name, academic_year, current_term, phone, address)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'Örnek Anadolu Lisesi',
      'Ankara',
      'Merkez',
      'Mustafa Kaya',
      '2026-2027',
      1,
      '0312 000 00 00',
      'Cumhuriyet Mah. Eğitim Cad. No: 1 Merkez / Ankara'
    );

    const insertUser = db.prepare(
      'INSERT INTO users (username, password_hash, full_name, role, phone, email, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    const adminId = Number(
      insertUser.run('admin', hashPassword('admin123'), 'Mustafa Kaya', 'admin', '0500 000 00 01', 'mudur@okul.local')
        .lastInsertRowid
    );
    const teacherUserId = Number(
      insertUser.run('ogretmen', hashPassword('ogretmen123'), 'Selin Demir', 'teacher', '0500 000 00 02', 'selin@okul.local')
        .lastInsertRowid
    );
    const parentUserId = Number(
      insertUser.run('veli', hashPassword('veli123'), 'Ayşe Yılmaz', 'parent', '0500 000 00 03', 'ayse.yilmaz@okul.local')
        .lastInsertRowid
    );

    const insertTeacher = db.prepare(
      'INSERT INTO teachers (user_id, full_name, branch, phone, email, status) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const tMat = Number(insertTeacher.run(teacherUserId, 'Selin Demir', 'Matematik', '0500 000 00 02', 'selin@okul.local', 'active').lastInsertRowid);
    const tTde = Number(insertTeacher.run(null, 'Ahmet Öztürk', 'Türk Dili ve Edebiyatı', '0500 000 00 04', 'ahmet@okul.local', 'active').lastInsertRowid);
    const tFiz = Number(insertTeacher.run(null, 'Mehmet Arslan', 'Fizik', '0500 000 00 05', 'mehmet@okul.local', 'active').lastInsertRowid);
    const tIng = Number(insertTeacher.run(null, 'Elif Çelik', 'İngilizce', '0500 000 00 06', 'elif@okul.local', 'active').lastInsertRowid);
    const tTar = Number(insertTeacher.run(null, 'Hakan Şahin', 'Tarih', '0500 000 00 07', 'hakan@okul.local', 'active').lastInsertRowid);
    const tBio = Number(insertTeacher.run(null, 'Zehra Aydın', 'Biyoloji', '0500 000 00 08', 'zehra@okul.local', 'active').lastInsertRowid);

    const insertClass = db.prepare(
      'INSERT INTO classes (grade_level, section, name, advisor_teacher_id, room, capacity) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const c9A = Number(insertClass.run(9, 'A', '9-A', tMat, 'Z-101', 30).lastInsertRowid);
    const c9B = Number(insertClass.run(9, 'B', '9-B', tTde, 'Z-102', 30).lastInsertRowid);
    const c10A = Number(insertClass.run(10, 'A', '10-A', tFiz, '1-201', 30).lastInsertRowid);
    const c11A = Number(insertClass.run(11, 'A', '11-A', tIng, '2-301', 28).lastInsertRowid);

    const insertSubject = db.prepare(
      'INSERT INTO subjects (name, code, weekly_hours) VALUES (?, ?, ?)'
    );
    const sMat = Number(insertSubject.run('Matematik', 'MAT', 6).lastInsertRowid);
    const sTde = Number(insertSubject.run('Türk Dili ve Edebiyatı', 'TDE', 5).lastInsertRowid);
    const sFiz = Number(insertSubject.run('Fizik', 'FIZ', 2).lastInsertRowid);
    const sIng = Number(insertSubject.run('İngilizce', 'ING', 4).lastInsertRowid);
    const sTar = Number(insertSubject.run('Tarih', 'TAR', 2).lastInsertRowid);
    const sBio = Number(insertSubject.run('Biyoloji', 'BIO', 2).lastInsertRowid);

    const insertStudent = db.prepare(
      `INSERT INTO students
       (school_no, tc_no, first_name, last_name, gender, birth_date, class_id, guardian_name, guardian_relation, guardian_phone, parent_user_id, address, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
    );

    const studentsData = [
      ['1001', '12345678901', 'Zeynep', 'Yılmaz', 'K', '2012-03-14', c9A, 'Ayşe Yılmaz', 'Anne', '0500 000 00 03', parentUserId, 'Cumhuriyet Mah. Merkez'],
      ['1002', '12345678902', 'Kerem', 'Yılmaz', 'E', '2011-07-22', c10A, 'Ayşe Yılmaz', 'Anne', '0500 000 00 03', parentUserId, 'Cumhuriyet Mah. Merkez'],
      ['1003', '22345678903', 'Emir', 'Kaya', 'E', '2012-01-09', c9A, 'Hasan Kaya', 'Baba', '0500 000 00 11', null, 'Atatürk Mah. Merkez'],
      ['1004', '22345678904', 'Defne', 'Aksoy', 'K', '2012-05-19', c9A, 'Merve Aksoy', 'Anne', '0500 000 00 12', null, 'Yıldız Mah. Merkez'],
      ['1005', '22345678905', 'Yusuf', 'Demirtaş', 'E', '2012-09-02', c9A, 'Kemal Demirtaş', 'Baba', '0500 000 00 13', null, 'Bahçelievler Mah. Merkez'],
      ['1006', '22345678906', 'Elif Naz', 'Koç', 'K', '2012-11-28', c9A, 'Fatma Koç', 'Anne', '0500 000 00 14', null, 'Atatürk Mah. Merkez'],
      ['1007', '22345678907', 'Arda', 'Yıldız', 'E', '2012-04-17', c9B, 'Murat Yıldız', 'Baba', '0500 000 00 15', null, 'Güneş Mah. Merkez'],
      ['1008', '22345678908', 'Ecrin', 'Şimşek', 'K', '2012-08-11', c9B, 'Sevgi Şimşek', 'Anne', '0500 000 00 16', null, 'Cumhuriyet Mah. Merkez'],
      ['1009', '22345678909', 'Mert', 'Güneş', 'E', '2012-02-25', c9B, 'Ali Güneş', 'Baba', '0500 000 00 17', null, 'Yeni Mah. Merkez'],
      ['1010', '22345678910', 'Nehir', 'Polat', 'K', '2011-06-30', c10A, 'Derya Polat', 'Anne', '0500 000 00 18', null, 'Atatürk Mah. Merkez'],
      ['1011', '22345678911', 'Burak', 'Erdoğan', 'E', '2010-10-05', c11A, 'İsmail Erdoğan', 'Baba', '0500 000 00 19', null, 'Yıldız Mah. Merkez'],
      ['1012', '22345678912', 'Asya', 'Kurt', 'K', '2010-12-12', c11A, 'Zeliha Kurt', 'Anne', '0500 000 00 20', null, 'Yeni Mah. Merkez'],
    ];

    const studentIds = [];
    for (const s of studentsData) {
      const sid = Number(insertStudent.run(...s, '').lastInsertRowid);
      studentIds.push({ id: sid, no: s[0], classId: s[6] });
    }

    // Yoklama kayıtları (son 3 gün + bugün)
    const insertAttendance = db.prepare(
      'INSERT INTO attendance (student_id, class_id, date, status, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const dates = [isoDateOffset(-3), isoDateOffset(-2), isoDateOffset(-1), isoDateOffset(0)];
    const class9Students = studentIds.filter((s) => s.classId === c9A || s.classId === c9B);
    dates.forEach((d, dIdx) => {
      class9Students.forEach((st, sIdx) => {
        let status = 'present';
        let note = '';
        if (dIdx === 3 && sIdx === 2) {
          status = 'late';
          note = 'Servis gecikmesi';
        } else if (dIdx === 3 && sIdx === 4) {
          status = 'absent';
          note = '';
        } else if (dIdx === 2 && sIdx === 0) {
          status = 'excused';
          note = 'Sağlık raporu';
        } else if (dIdx === 1 && sIdx === 6) {
          status = 'absent';
          note = '';
        }
        insertAttendance.run(st.id, st.classId, d, status, note, teacherUserId);
      });
    });

    // Sınavlar ve notlar (9-A için eksiksiz karne örneği)
    const insertExam = db.prepare(
      'INSERT INTO exams (class_id, subject_id, term, title, exam_date, weight, created_by) VALUES (?, ?, 1, ?, ?, ?, ?)'
    );
    const exMat1 = Number(insertExam.run(c9A, sMat, '1. Yazılı', isoDateOffset(-25), 1, teacherUserId).lastInsertRowid);
    const exMat2 = Number(insertExam.run(c9A, sMat, '2. Yazılı', isoDateOffset(-5), 1, teacherUserId).lastInsertRowid);
    const exTde1 = Number(insertExam.run(c9A, sTde, '1. Yazılı', isoDateOffset(-20), 1, adminId).lastInsertRowid);
    const exFiz1 = Number(insertExam.run(c9A, sFiz, '1. Yazılı', isoDateOffset(-12), 1, adminId).lastInsertRowid);
    const exIng1 = Number(insertExam.run(c9A, sIng, '1. Yazılı', isoDateOffset(-10), 1, adminId).lastInsertRowid);

    const insertGrade = db.prepare(
      'INSERT INTO grades (exam_id, student_id, score, note) VALUES (?, ?, ?, ?)'
    );
    const c9AStudents = studentIds.filter((s) => s.classId === c9A);
    const sampleScores = [
      [92, 96, 88, 90, 94], // Zeynep -> Takdir
      [78, 82, 75, 70, 80], // Emir -> Teşekkür
      [85, 89, 86, 84, 88], // Defne -> Takdir
      [62, 58, 65, 45, 70], // Yusuf -> Zayıf var (Belge Yok)
      [74, 79, 81, 72, 76], // Elif Naz -> Teşekkür
    ];
    c9AStudents.forEach((st, idx) => {
      const sc = sampleScores[idx] || [75, 75, 75, 75, 75];
      insertGrade.run(exMat1, st.id, sc[0], '');
      insertGrade.run(exMat2, st.id, sc[1], '');
      insertGrade.run(exTde1, st.id, sc[2], '');
      insertGrade.run(exFiz1, st.id, sc[3], '');
      insertGrade.run(exIng1, st.id, sc[4], '');
    });

    // Ders programı (9-A ve 9-B)
    const insertSlot = db.prepare(
      'INSERT INTO timetable (class_id, day_of_week, period, subject_id, teacher_id, room) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const schedule9A = [
      [1, 1, sMat, tMat, 'Z-101'], [1, 2, sMat, tMat, 'Z-101'], [1, 3, sTde, tTde, 'Z-101'], [1, 4, sIng, tIng, 'Z-101'], [1, 5, sTar, tTar, 'Z-101'],
      [2, 1, sTde, tTde, 'Z-101'], [2, 2, sTde, tTde, 'Z-101'], [2, 3, sFiz, tFiz, 'Lab-1'], [2, 4, sFiz, tFiz, 'Lab-1'], [2, 5, sBio, tBio, 'Z-101'],
      [3, 1, sMat, tMat, 'Z-101'], [3, 2, sMat, tMat, 'Z-101'], [3, 3, sIng, tIng, 'Z-101'], [3, 4, sIng, tIng, 'Z-101'], [3, 5, sBio, tBio, 'Z-101'],
      [4, 1, sTde, tTde, 'Z-101'], [4, 2, sTar, tTar, 'Z-101'], [4, 3, sMat, tMat, 'Z-101'], [4, 4, sMat, tMat, 'Z-101'], [4, 5, sIng, tIng, 'Z-101'],
      [5, 1, sTde, tTde, 'Z-101'], [5, 2, sIng, tIng, 'Z-101'], [5, 3, sFiz, tFiz, 'Lab-1'], [5, 4, sBio, tBio, 'Z-101'],
    ];
    for (const [d, p, subj, tch, rm] of schedule9A) {
      insertSlot.run(c9A, d, p, subj, tch, rm);
    }

    // Ücret / Aidat ve Ödemeler
    const insertFee = db.prepare(
      'INSERT INTO fee_items (student_id, title, category, amount, discount, late_fee, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    const insertPay = db.prepare(
      'INSERT INTO payments (fee_item_id, student_id, receipt_no, amount, payment_date, method, note, recorded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );

    const f1 = Number(insertFee.run(studentIds[0].id, '1. Dönem Okul Aile Birliği Aidatı', 'Aidat', 1500, 0, 0, isoDateOffset(-10)).lastInsertRowid);
    insertPay.run(f1, studentIds[0].id, 'MKB-2026-0001', 1500, isoDateOffset(-8), 'havale', 'EFT ile ödendi', adminId);

    const f2 = Number(insertFee.run(studentIds[0].id, 'Yemekhane & Etüt Katkı Payı (Kasım)', 'Yemek', 2400, 200, 0, isoDateOffset(5)).lastInsertRowid);
    insertPay.run(f2, studentIds[0].id, 'MKB-2026-0002', 1000, isoDateOffset(-2), 'nakit', 'Kısmi peşinat', adminId);

    insertFee.run(studentIds[1].id, '1. Dönem Okul Aile Birliği Aidatı', 'Aidat', 1500, 0, 0, isoDateOffset(10));
    insertFee.run(studentIds[2].id, '1. Dönem Okul Aile Birliği Aidatı', 'Aidat', 1500, 0, 50, isoDateOffset(-5));
    insertFee.run(studentIds[3].id, 'Kültür Gezisi Katılım Payı', 'Etkinlik', 850, 0, 0, isoDateOffset(15));
  });

  return true;
}

module.exports = {
  seedIfEmpty,
};
