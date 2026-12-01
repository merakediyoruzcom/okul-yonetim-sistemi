'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { toPlain, toPlainAll, withTransaction } = require('./db');
const {
  hashPassword,
  verifyPassword,
  createSession,
  getSessionUser,
  deleteSession,
  setSessionCookie,
  clearSessionCookie,
} = require('./auth');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        reject(new HttpError(413, 'İstek gövdesi çok büyük (maks 1 MB).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, 'Geçersiz JSON formatı.'));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function requireAuth(user) {
  if (!user) throw new HttpError(401, 'Oturum açmanız gerekiyor.');
}

function requireRole(user, roles) {
  requireAuth(user);
  if (!roles.includes(user.role)) {
    throw new HttpError(403, 'Bu işlem için yetkiniz bulunmuyor.');
  }
}

function getParentStudentIds(db, userId) {
  return toPlainAll(
    db.prepare('SELECT id FROM students WHERE parent_user_id = ?').all(userId)
  ).map((r) => r.id);
}

function canAccessStudent(db, user, studentId) {
  requireAuth(user);
  if (user.role === 'admin' || user.role === 'teacher') return true;
  if (user.role === 'parent') {
    const row = db
      .prepare('SELECT id FROM students WHERE id = ? AND parent_user_id = ?')
      .get(studentId, user.id);
    return Boolean(row);
  }
  return false;
}

function assertStudentAccess(db, user, studentId) {
  const exists = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId);
  if (!exists) throw new HttpError(404, 'Öğrenci bulunamadı.');
  if (!canAccessStudent(db, user, studentId)) {
    throw new HttpError(403, 'Bu öğrencinin bilgilerine erişim yetkiniz yok.');
  }
}

function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addMonthsIso(isoDate, monthsToAdd) {
  const parts = String(isoDate).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayIso();
  const [y, m, d] = parts;
  const target = new Date(y, m - 1 + monthsToAdd, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(d, lastDay));
  const ty = target.getFullYear();
  const tm = String(target.getMonth() + 1).padStart(2, '0');
  const td = String(target.getDate()).padStart(2, '0');
  return `${ty}-${tm}-${td}`;
}

function gradeFiveScale(score) {
  if (score >= 85) return 5;
  if (score >= 70) return 4;
  if (score >= 60) return 3;
  if (score >= 50) return 2;
  return 1;
}

function enrichFeeRow(row, todayStr) {
  const amount = Number(row.amount || 0);
  const discount = Number(row.discount || 0);
  const lateFee = Number(row.late_fee || 0);
  const netAmount = Math.max(0, Number((amount - discount + lateFee).toFixed(2)));
  const paidAmount = Number(Number(row.paid_amount || 0).toFixed(2));
  const remainingAmount = Math.max(0, Number((netAmount - paidAmount).toFixed(2)));
  let computedStatus = 'bekliyor';
  if (remainingAmount <= 0.009) {
    computedStatus = 'odendi';
  } else if (paidAmount > 0) {
    computedStatus = 'kismi';
  } else if (row.due_date && row.due_date < todayStr) {
    computedStatus = 'gecikti';
  }
  return {
    ...row,
    amount,
    discount,
    late_fee: lateFee,
    net_amount: netAmount,
    paid_amount: paidAmount,
    remaining_amount: remainingAmount,
    computed_status: computedStatus,
  };
}

function nextReceiptNo(db) {
  const year = new Date().getFullYear();
  const prefix = `MKB-${year}-`;
  const rows = toPlainAll(
    db.prepare('SELECT receipt_no FROM payments WHERE receipt_no LIKE ?').all(`${prefix}%`)
  );
  let maxSeq = 0;
  for (const r of rows) {
    const seq = parseInt(String(r.receipt_no).slice(prefix.length), 10);
    if (!Number.isNaN(seq) && seq > maxSeq) maxSeq = seq;
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function buildReportCard(db, studentId, term) {
  const student = toPlain(
    db
      .prepare(
        `SELECT s.*, c.name AS class_name, c.grade_level, c.section,
                t.full_name AS advisor_name
         FROM students s
         LEFT JOIN classes c ON c.id = s.class_id
         LEFT JOIN teachers t ON t.id = c.advisor_teacher_id
         WHERE s.id = ?`
      )
      .get(studentId)
  );
  if (!student) throw new HttpError(404, 'Öğrenci bulunamadı.');

  const settings = toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get());
  const subjects = toPlainAll(db.prepare('SELECT * FROM subjects ORDER BY name').all());

  const examGrades = toPlainAll(
    db
      .prepare(
        `SELECT e.id AS exam_id, e.subject_id, e.title, e.exam_date, e.weight, e.term, g.score
         FROM exams e
         LEFT JOIN grades g ON g.exam_id = e.id AND g.student_id = ?
         WHERE e.class_id = ? AND e.term = ?
         ORDER BY e.exam_date, e.id`
      )
      .all(studentId, student.class_id || -1, term)
  );

  const bySubject = new Map();
  for (const row of examGrades) {
    if (!bySubject.has(row.subject_id)) bySubject.set(row.subject_id, []);
    bySubject.get(row.subject_id).push(row);
  }

  const subjectRows = [];
  let weightedSum = 0;
  let totalHours = 0;
  let hasFail = false;

  for (const subj of subjects) {
    const exams = bySubject.get(subj.id) || [];
    const graded = exams.filter((e) => e.score !== null && e.score !== undefined);
    if (exams.length === 0 && graded.length === 0) continue;

    let avg = null;
    if (graded.length > 0) {
      let sumW = 0;
      let sumWS = 0;
      for (const e of graded) {
        const w = Number(e.weight || 1);
        sumW += w;
        sumWS += Number(e.score) * w;
      }
      avg = Number((sumWS / sumW).toFixed(2));
      weightedSum += avg * Number(subj.weekly_hours);
      totalHours += Number(subj.weekly_hours);
      if (avg < 50) hasFail = true;
    }

    subjectRows.push({
      subject_id: subj.id,
      subject_name: subj.name,
      subject_code: subj.code,
      weekly_hours: subj.weekly_hours,
      exams: exams.map((e) => ({
        exam_id: e.exam_id,
        title: e.title,
        exam_date: e.exam_date,
        score: e.score === null || e.score === undefined ? null : Number(e.score),
      })),
      average: avg,
      five_scale: avg === null ? null : gradeFiveScale(avg),
      passed: avg === null ? null : avg >= 50,
    });
  }

  const weightedAverage = totalHours > 0 ? Number((weightedSum / totalHours).toFixed(2)) : null;
  let certificate = 'Belge Yok';
  if (weightedAverage !== null && !hasFail) {
    if (weightedAverage >= 85) certificate = 'Takdir Belgesi';
    else if (weightedAverage >= 70) certificate = 'Teşekkür Belgesi';
  }

  const attSummary = toPlain(
    db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present_count,
           COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent_count,
           COALESCE(SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END), 0) AS late_count,
           COALESCE(SUM(CASE WHEN status = 'excused' THEN 1 ELSE 0 END), 0) AS excused_count
         FROM attendance WHERE student_id = ?`
      )
      .get(studentId)
  );

  return {
    settings,
    student,
    term,
    subjects: subjectRows,
    weighted_average: weightedAverage,
    has_fail: hasFail,
    certificate,
    attendance: attSummary,
  };
}

function mapSqliteError(err) {
  const msg = String(err && err.message ? err.message : '');
  if (msg.includes('UNIQUE constraint failed')) {
    if (msg.includes('school_no')) return new HttpError(400, 'Bu okul numarası zaten kayıtlı.');
    if (msg.includes('username')) return new HttpError(400, 'Bu kullanıcı adı zaten kullanımda.');
    if (msg.includes('classes.name')) return new HttpError(400, 'Bu sınıf adı zaten mevcut.');
    if (msg.includes('subjects.name') || msg.includes('subjects.code')) {
      return new HttpError(400, 'Bu ders adı veya kodu zaten mevcut.');
    }
    return new HttpError(400, 'Tekrar eden kayıt hatası: bu değer zaten mevcut.');
  }
  if (msg.includes('CHECK constraint failed') || msg.includes('FOREIGN KEY constraint failed')) {
    return new HttpError(400, 'Geçersiz veya ilişkili veri hatası.');
  }
  return null;
}

function createApiHandler(db, dbPath) {
  return async function handleApi(req, res, urlObj) {
    const pathname = urlObj.pathname;
    const method = req.method.toUpperCase();
    const user = getSessionUser(db, req);

    try {
      // --- AUTH ---
      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJsonBody(req);
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        if (!username || !password) {
          throw new HttpError(400, 'Kullanıcı adı ve parola zorunludur.');
        }
        const dbUser = toPlain(
          db.prepare('SELECT * FROM users WHERE username = ?').get(username)
        );
        if (!dbUser || dbUser.active !== 1 || !verifyPassword(password, dbUser.password_hash)) {
          throw new HttpError(401, 'Kullanıcı adı veya parola hatalı.');
        }
        const { token } = createSession(db, dbUser.id);
        setSessionCookie(res, token);
        return sendJson(res, 200, {
          user: {
            id: dbUser.id,
            username: dbUser.username,
            full_name: dbUser.full_name,
            role: dbUser.role,
            phone: dbUser.phone,
            email: dbUser.email,
          },
        });
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        if (user && user.token) deleteSession(db, user.token);
        clearSessionCookie(res);
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/auth/me' && method === 'GET') {
        requireAuth(user);
        const settings = toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get());
        return sendJson(res, 200, {
          user: {
            id: user.id,
            username: user.username,
            full_name: user.full_name,
            role: user.role,
            phone: user.phone,
            email: user.email,
          },
          settings,
        });
      }

      // --- DASHBOARD ---
      if (pathname === '/api/dashboard' && method === 'GET') {
        requireAuth(user);
        const settings = toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get());
        const today = todayIso();

        if (user.role === 'parent') {
          const children = toPlainAll(
            db
              .prepare(
                `SELECT s.*, c.name AS class_name
                 FROM students s
                 LEFT JOIN classes c ON c.id = s.class_id
                 WHERE s.parent_user_id = ?
                 ORDER BY s.first_name`
              )
              .all(user.id)
          );

          const cards = children.map((child) => {
            const rc = buildReportCard(db, child.id, settings ? settings.current_term : 1);
            const fees = toPlainAll(
              db
                .prepare(
                  `SELECT f.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.fee_item_id = f.id), 0) AS paid_amount
                   FROM fee_items f WHERE f.student_id = ?`
                )
                .all(child.id)
            ).map((f) => enrichFeeRow(f, today));
            const remainingTotal = fees.reduce((acc, f) => acc + f.remaining_amount, 0);
            return {
              student: child,
              weighted_average: rc.weighted_average,
              certificate: rc.certificate,
              attendance: rc.attendance,
              remaining_fee_total: Number(remainingTotal.toFixed(2)),
            };
          });

          return sendJson(res, 200, { role: 'parent', settings, children: cards });
        }

        const studentCount = Number(
          db.prepare("SELECT COUNT(*) AS cnt FROM students WHERE status = 'active'").get().cnt
        );
        const teacherCount = Number(
          db.prepare("SELECT COUNT(*) AS cnt FROM teachers WHERE status = 'active'").get().cnt
        );
        const classCount = Number(db.prepare('SELECT COUNT(*) AS cnt FROM classes').get().cnt);

        const attToday = toPlain(
          db
            .prepare(
              `SELECT
                 COALESCE(SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END), 0) AS present,
                 COALESCE(SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END), 0) AS absent,
                 COALESCE(SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END), 0) AS late,
                 COALESCE(SUM(CASE WHEN status = 'excused' THEN 1 ELSE 0 END), 0) AS excused
               FROM attendance WHERE date = ?`
            )
            .get(today)
        );

        const allFees = toPlainAll(
          db
            .prepare(
              `SELECT f.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.fee_item_id = f.id), 0) AS paid_amount
               FROM fee_items f`
            )
            .all()
        ).map((f) => enrichFeeRow(f, today));

        const pendingFeeTotal = Number(
          allFees.reduce((acc, f) => acc + f.remaining_amount, 0).toFixed(2)
        );

        const recentPayments =
          user.role === 'admin'
            ? toPlainAll(
                db
                  .prepare(
                    `SELECT p.*, s.first_name || ' ' || s.last_name AS student_name, s.school_no, f.title AS fee_title
                     FROM payments p
                     JOIN students s ON s.id = p.student_id
                     JOIN fee_items f ON f.id = p.fee_item_id
                     ORDER BY p.id DESC LIMIT 5`
                  )
                  .all()
              )
            : [];

        const recentExams = toPlainAll(
          db
            .prepare(
              `SELECT e.*, c.name AS class_name, sub.name AS subject_name
               FROM exams e
               JOIN classes c ON c.id = e.class_id
               JOIN subjects sub ON sub.id = e.subject_id
               ORDER BY e.exam_date DESC, e.id DESC LIMIT 5`
            )
            .all()
        );

        return sendJson(res, 200, {
          role: user.role,
          settings,
          today,
          counts: { students: studentCount, teachers: teacherCount, classes: classCount },
          attendance_today: attToday,
          pending_fee_total: pendingFeeTotal,
          recent_payments: recentPayments,
          recent_exams: recentExams,
        });
      }

      // --- CLASSES ---
      if (pathname === '/api/classes' && method === 'GET') {
        requireAuth(user);
        const rows = toPlainAll(
          db
            .prepare(
              `SELECT c.*, t.full_name AS advisor_name,
                      (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.status = 'active') AS student_count
               FROM classes c
               LEFT JOIN teachers t ON t.id = c.advisor_teacher_id
               ORDER BY c.grade_level, c.section`
            )
            .all()
        );
        return sendJson(res, 200, { classes: rows });
      }

      if (pathname === '/api/classes' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const gradeLevel = Number(b.grade_level);
        const section = String(b.section || '').trim().toUpperCase();
        if (!Number.isInteger(gradeLevel) || gradeLevel < 1 || gradeLevel > 12 || !section) {
          throw new HttpError(400, 'Sınıf düzeyi (1-12) ve şube zorunludur.');
        }
        const name = String(b.name || `${gradeLevel}-${section}`).trim();
        const advisorId = b.advisor_teacher_id ? Number(b.advisor_teacher_id) : null;
        const room = String(b.room || '').trim();
        const capacity = Number(b.capacity || 30);
        const resInsert = db
          .prepare(
            'INSERT INTO classes (grade_level, section, name, advisor_teacher_id, room, capacity) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .run(gradeLevel, section, name, advisorId, room, capacity);
        const created = toPlain(
          db.prepare('SELECT * FROM classes WHERE id = ?').get(Number(resInsert.lastInsertRowid))
        );
        return sendJson(res, 201, { class: created });
      }

      const classIdMatch = pathname.match(/^\/api\/classes\/(\d+)$/);
      if (classIdMatch) {
        const classId = Number(classIdMatch[1]);
        if (method === 'PUT') {
          requireRole(user, ['admin']);
          const b = await readJsonBody(req);
          const gradeLevel = Number(b.grade_level);
          const section = String(b.section || '').trim().toUpperCase();
          if (!Number.isInteger(gradeLevel) || gradeLevel < 1 || gradeLevel > 12 || !section) {
            throw new HttpError(400, 'Geçerli sınıf düzeyi ve şube girin.');
          }
          const name = String(b.name || `${gradeLevel}-${section}`).trim();
          const advisorId = b.advisor_teacher_id ? Number(b.advisor_teacher_id) : null;
          const room = String(b.room || '').trim();
          const capacity = Number(b.capacity || 30);
          const info = db
            .prepare(
              'UPDATE classes SET grade_level=?, section=?, name=?, advisor_teacher_id=?, room=?, capacity=? WHERE id=?'
            )
            .run(gradeLevel, section, name, advisorId, room, capacity, classId);
          if (info.changes === 0) throw new HttpError(404, 'Sınıf bulunamadı.');
          return sendJson(res, 200, {
            class: toPlain(db.prepare('SELECT * FROM classes WHERE id = ?').get(classId)),
          });
        }
        if (method === 'DELETE') {
          requireRole(user, ['admin']);
          const info = db.prepare('DELETE FROM classes WHERE id = ?').run(classId);
          if (info.changes === 0) throw new HttpError(404, 'Sınıf bulunamadı.');
          return sendJson(res, 200, { ok: true });
        }
      }

      // --- TEACHERS ---
      if (pathname === '/api/teachers' && method === 'GET') {
        requireAuth(user);
        const rows = toPlainAll(
          db.prepare('SELECT * FROM teachers ORDER BY full_name').all()
        );
        return sendJson(res, 200, { teachers: rows });
      }

      if (pathname === '/api/teachers' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const fullName = String(b.full_name || '').trim();
        const branch = String(b.branch || '').trim();
        if (!fullName || !branch) {
          throw new HttpError(400, 'Ad soyad ve branş zorunludur.');
        }
        const info = db
          .prepare(
            'INSERT INTO teachers (full_name, branch, phone, email, status) VALUES (?, ?, ?, ?, ?)'
          )
          .run(
            fullName,
            branch,
            String(b.phone || '').trim(),
            String(b.email || '').trim(),
            b.status === 'passive' ? 'passive' : 'active'
          );
        return sendJson(res, 201, {
          teacher: toPlain(db.prepare('SELECT * FROM teachers WHERE id = ?').get(Number(info.lastInsertRowid))),
        });
      }

      const teacherMatch = pathname.match(/^\/api\/teachers\/(\d+)$/);
      if (teacherMatch) {
        const tid = Number(teacherMatch[1]);
        if (method === 'PUT') {
          requireRole(user, ['admin']);
          const b = await readJsonBody(req);
          const fullName = String(b.full_name || '').trim();
          const branch = String(b.branch || '').trim();
          if (!fullName || !branch) throw new HttpError(400, 'Ad soyad ve branş zorunludur.');
          const info = db
            .prepare('UPDATE teachers SET full_name=?, branch=?, phone=?, email=?, status=? WHERE id=?')
            .run(
              fullName,
              branch,
              String(b.phone || '').trim(),
              String(b.email || '').trim(),
              b.status === 'passive' ? 'passive' : 'active',
              tid
            );
          if (info.changes === 0) throw new HttpError(404, 'Öğretmen bulunamadı.');
          return sendJson(res, 200, {
            teacher: toPlain(db.prepare('SELECT * FROM teachers WHERE id = ?').get(tid)),
          });
        }
        if (method === 'DELETE') {
          requireRole(user, ['admin']);
          const info = db.prepare('DELETE FROM teachers WHERE id = ?').run(tid);
          if (info.changes === 0) throw new HttpError(404, 'Öğretmen bulunamadı.');
          return sendJson(res, 200, { ok: true });
        }
      }

      // --- SUBJECTS ---
      if (pathname === '/api/subjects' && method === 'GET') {
        requireAuth(user);
        const rows = toPlainAll(db.prepare('SELECT * FROM subjects ORDER BY name').all());
        return sendJson(res, 200, { subjects: rows });
      }

      if (pathname === '/api/subjects' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const name = String(b.name || '').trim();
        const code = String(b.code || '').trim().toUpperCase();
        const weeklyHours = Number(b.weekly_hours || 2);
        if (!name || !code || !Number.isInteger(weeklyHours) || weeklyHours < 1 || weeklyHours > 20) {
          throw new HttpError(400, 'Geçerli ders adı, kodu ve haftalık ders saati (1-20) girin.');
        }
        const info = db
          .prepare('INSERT INTO subjects (name, code, weekly_hours) VALUES (?, ?, ?)')
          .run(name, code, weeklyHours);
        return sendJson(res, 201, {
          subject: toPlain(db.prepare('SELECT * FROM subjects WHERE id = ?').get(Number(info.lastInsertRowid))),
        });
      }

      const subjectMatch = pathname.match(/^\/api\/subjects\/(\d+)$/);
      if (subjectMatch && method === 'DELETE') {
        requireRole(user, ['admin']);
        const sid = Number(subjectMatch[1]);
        const info = db.prepare('DELETE FROM subjects WHERE id = ?').run(sid);
        if (info.changes === 0) throw new HttpError(404, 'Ders bulunamadı.');
        return sendJson(res, 200, { ok: true });
      }

      // --- STUDENTS ---
      if (pathname === '/api/students' && method === 'GET') {
        requireAuth(user);
        const classId = urlObj.searchParams.get('class_id');
        const q = (urlObj.searchParams.get('q') || '').trim();
        const status = urlObj.searchParams.get('status');

        const conditions = [];
        const params = [];

        if (user.role === 'parent') {
          conditions.push('s.parent_user_id = ?');
          params.push(user.id);
        }
        if (classId) {
          conditions.push('s.class_id = ?');
          params.push(Number(classId));
        }
        if (status) {
          conditions.push('s.status = ?');
          params.push(status);
        }
        if (q) {
          conditions.push(
            "(s.school_no LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR s.guardian_name LIKE ? OR (s.first_name || ' ' || s.last_name) LIKE ?)"
          );
          const like = `%${q}%`;
          params.push(like, like, like, like, like);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const rows = toPlainAll(
          db
            .prepare(
              `SELECT s.*, c.name AS class_name, c.grade_level, c.section
               FROM students s
               LEFT JOIN classes c ON c.id = s.class_id
               ${where}
               ORDER BY CAST(s.school_no AS INTEGER), s.school_no`
            )
            .all(...params)
        );
        return sendJson(res, 200, { students: rows });
      }

      if (pathname === '/api/students' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const schoolNo = String(b.school_no || '').trim();
        const firstName = String(b.first_name || '').trim();
        const lastName = String(b.last_name || '').trim();
        const tcNo = String(b.tc_no || '').trim();
        if (!schoolNo || !firstName || !lastName) {
          throw new HttpError(400, 'Okul numarası, ad ve soyad zorunludur.');
        }
        if (tcNo && !/^\d{11}$/.test(tcNo)) {
          throw new HttpError(400, 'T.C. Kimlik Numarası 11 haneli rakamlardan oluşmalıdır.');
        }

        const info = db
          .prepare(
            `INSERT INTO students
             (school_no, tc_no, first_name, last_name, gender, birth_date, class_id, guardian_name, guardian_relation, guardian_phone, parent_user_id, address, notes, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            schoolNo,
            tcNo,
            firstName,
            lastName,
            b.gender === 'E' ? 'E' : 'K',
            String(b.birth_date || '').trim(),
            b.class_id ? Number(b.class_id) : null,
            String(b.guardian_name || '').trim(),
            String(b.guardian_relation || 'Veli').trim(),
            String(b.guardian_phone || '').trim(),
            b.parent_user_id ? Number(b.parent_user_id) : null,
            String(b.address || '').trim(),
            String(b.notes || '').trim(),
            ['active', 'passive', 'graduated'].includes(b.status) ? b.status : 'active'
          );

        const created = toPlain(
          db
            .prepare(
              `SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
            )
            .get(Number(info.lastInsertRowid))
        );
        return sendJson(res, 201, { student: created });
      }

      const studentReportMatch = pathname.match(/^\/api\/students\/(\d+)\/report-card$/);
      if (studentReportMatch && method === 'GET') {
        const sid = Number(studentReportMatch[1]);
        assertStudentAccess(db, user, sid);
        const settings = toPlain(db.prepare('SELECT current_term FROM school_settings WHERE id = 1').get());
        const term = Number(urlObj.searchParams.get('term') || (settings ? settings.current_term : 1));
        if (term !== 1 && term !== 2) throw new HttpError(400, 'Dönem 1 veya 2 olmalıdır.');
        return sendJson(res, 200, buildReportCard(db, sid, term));
      }

      const studentMatch = pathname.match(/^\/api\/students\/(\d+)$/);
      if (studentMatch) {
        const sid = Number(studentMatch[1]);
        if (method === 'GET') {
          assertStudentAccess(db, user, sid);
          const student = toPlain(
            db
              .prepare(
                `SELECT s.*, c.name AS class_name, c.grade_level, c.section
                 FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
              )
              .get(sid)
          );
          return sendJson(res, 200, { student });
        }
        if (method === 'PUT') {
          requireRole(user, ['admin']);
          const b = await readJsonBody(req);
          const schoolNo = String(b.school_no || '').trim();
          const firstName = String(b.first_name || '').trim();
          const lastName = String(b.last_name || '').trim();
          const tcNo = String(b.tc_no || '').trim();
          if (!schoolNo || !firstName || !lastName) {
            throw new HttpError(400, 'Okul numarası, ad ve soyad zorunludur.');
          }
          if (tcNo && !/^\d{11}$/.test(tcNo)) {
            throw new HttpError(400, 'T.C. Kimlik Numarası 11 haneli rakamlardan oluşmalıdır.');
          }
          const info = db
            .prepare(
              `UPDATE students SET
               school_no=?, tc_no=?, first_name=?, last_name=?, gender=?, birth_date=?, class_id=?,
               guardian_name=?, guardian_relation=?, guardian_phone=?, parent_user_id=?, address=?, notes=?, status=?
               WHERE id=?`
            )
            .run(
              schoolNo,
              tcNo,
              firstName,
              lastName,
              b.gender === 'E' ? 'E' : 'K',
              String(b.birth_date || '').trim(),
              b.class_id ? Number(b.class_id) : null,
              String(b.guardian_name || '').trim(),
              String(b.guardian_relation || 'Veli').trim(),
              String(b.guardian_phone || '').trim(),
              b.parent_user_id ? Number(b.parent_user_id) : null,
              String(b.address || '').trim(),
              String(b.notes || '').trim(),
              ['active', 'passive', 'graduated'].includes(b.status) ? b.status : 'active',
              sid
            );
          if (info.changes === 0) throw new HttpError(404, 'Öğrenci bulunamadı.');
          return sendJson(res, 200, {
            student: toPlain(
              db
                .prepare('SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?')
                .get(sid)
            ),
          });
        }
        if (method === 'DELETE') {
          requireRole(user, ['admin']);
          const info = db.prepare('DELETE FROM students WHERE id = ?').run(sid);
          if (info.changes === 0) throw new HttpError(404, 'Öğrenci bulunamadı.');
          return sendJson(res, 200, { ok: true });
        }
      }

      // --- ATTENDANCE ---
      if (pathname === '/api/attendance' && method === 'GET') {
        requireRole(user, ['admin', 'teacher']);
        const classId = Number(urlObj.searchParams.get('class_id'));
        const date = urlObj.searchParams.get('date') || todayIso();
        if (!classId) throw new HttpError(400, 'Sınıf seçimi zorunludur.');

        const rows = toPlainAll(
          db
            .prepare(
              `SELECT s.id AS student_id, s.school_no, s.first_name, s.last_name,
                      a.status, a.note
               FROM students s
               LEFT JOIN attendance a ON a.student_id = s.id AND a.date = ?
               WHERE s.class_id = ? AND s.status = 'active'
               ORDER BY CAST(s.school_no AS INTEGER), s.school_no`
            )
            .all(date, classId)
        );
        return sendJson(res, 200, { class_id: classId, date, records: rows });
      }

      if (pathname === '/api/attendance/bulk' && method === 'POST') {
        requireRole(user, ['admin', 'teacher']);
        const b = await readJsonBody(req);
        const classId = Number(b.class_id);
        const date = String(b.date || '').trim();
        const records = Array.isArray(b.records) ? b.records : [];
        if (!classId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || records.length === 0) {
          throw new HttpError(400, 'Geçerli sınıf, tarih (YYYY-AA-GG) ve yoklama listesi zorunludur.');
        }

        const allowed = new Set(['present', 'absent', 'late', 'excused']);
        const upsert = db.prepare(
          `INSERT INTO attendance (student_id, class_id, date, status, note, recorded_by)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(student_id, date) DO UPDATE SET
             class_id = excluded.class_id,
             status = excluded.status,
             note = excluded.note,
             recorded_by = excluded.recorded_by`
        );

        withTransaction(db, () => {
          for (const rec of records) {
            const st = String(rec.status || 'present');
            if (!allowed.has(st)) {
              throw new HttpError(400, `Geçersiz yoklama durumu: ${st}`);
            }
            upsert.run(
              Number(rec.student_id),
              classId,
              date,
              st,
              String(rec.note || '').trim(),
              user.id
            );
          }
        });

        return sendJson(res, 200, { ok: true, count: records.length, date });
      }

      if (pathname === '/api/attendance/report' && method === 'GET') {
        requireAuth(user);
        const classId = urlObj.searchParams.get('class_id');
        const studentId = urlObj.searchParams.get('student_id');
        const from = urlObj.searchParams.get('from');
        const to = urlObj.searchParams.get('to');

        if (studentId) {
          assertStudentAccess(db, user, Number(studentId));
        }

        const stConds = [];
        const stParams = [];
        if (user.role === 'parent') {
          stConds.push('s.parent_user_id = ?');
          stParams.push(user.id);
        }
        if (classId) {
          stConds.push('s.class_id = ?');
          stParams.push(Number(classId));
        }
        if (studentId) {
          stConds.push('s.id = ?');
          stParams.push(Number(studentId));
        }
        const stWhere = stConds.length ? `WHERE ${stConds.join(' AND ')}` : '';

        const dateConds = [];
        const dateParams = [];
        if (from) {
          dateConds.push('a.date >= ?');
          dateParams.push(from);
        }
        if (to) {
          dateConds.push('a.date <= ?');
          dateParams.push(to);
        }
        const dateFilter = dateConds.length ? `AND ${dateConds.join(' AND ')}` : '';

        const summary = toPlainAll(
          db
            .prepare(
              `SELECT s.id AS student_id, s.school_no, s.first_name, s.last_name, c.name AS class_name,
                      COALESCE(SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END), 0) AS present_count,
                      COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) AS absent_count,
                      COALESCE(SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END), 0) AS late_count,
                      COALESCE(SUM(CASE WHEN a.status = 'excused' THEN 1 ELSE 0 END), 0) AS excused_count
               FROM students s
               LEFT JOIN classes c ON c.id = s.class_id
               LEFT JOIN attendance a ON a.student_id = s.id ${dateFilter}
               ${stWhere}
               GROUP BY s.id
               ORDER BY c.name, CAST(s.school_no AS INTEGER)`
            )
            .all(...dateParams, ...stParams)
        );

        const logConds = [];
        const logParams = [];
        if (user.role === 'parent') {
          logConds.push('s.parent_user_id = ?');
          logParams.push(user.id);
        }
        if (classId) {
          logConds.push('a.class_id = ?');
          logParams.push(Number(classId));
        }
        if (studentId) {
          logConds.push('a.student_id = ?');
          logParams.push(Number(studentId));
        }
        if (from) {
          logConds.push('a.date >= ?');
          logParams.push(from);
        }
        if (to) {
          logConds.push('a.date <= ?');
          logParams.push(to);
        }
        const logWhere = logConds.length ? `WHERE ${logConds.join(' AND ')}` : '';
        const logs = toPlainAll(
          db
            .prepare(
              `SELECT a.*, s.school_no, s.first_name, s.last_name, c.name AS class_name
               FROM attendance a
               JOIN students s ON s.id = a.student_id
               JOIN classes c ON c.id = a.class_id
               ${logWhere}
               ORDER BY a.date DESC, s.school_no
               LIMIT 100`
            )
            .all(...logParams)
        );

        return sendJson(res, 200, { summary, logs });
      }

      // --- EXAMS & GRADES ---
      if (pathname === '/api/exams' && method === 'GET') {
        requireAuth(user);
        const classId = urlObj.searchParams.get('class_id');
        const term = urlObj.searchParams.get('term');
        const conds = [];
        const params = [];
        if (classId) {
          conds.push('e.class_id = ?');
          params.push(Number(classId));
        }
        if (term) {
          conds.push('e.term = ?');
          params.push(Number(term));
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const rows = toPlainAll(
          db
            .prepare(
              `SELECT e.*, c.name AS class_name, sub.name AS subject_name, sub.code AS subject_code,
                      (SELECT COUNT(*) FROM grades g WHERE g.exam_id = e.id AND g.score IS NOT NULL) AS graded_count
               FROM exams e
               JOIN classes c ON c.id = e.class_id
               JOIN subjects sub ON sub.id = e.subject_id
               ${where}
               ORDER BY e.exam_date DESC, e.id DESC`
            )
            .all(...params)
        );
        return sendJson(res, 200, { exams: rows });
      }

      if (pathname === '/api/exams' && method === 'POST') {
        requireRole(user, ['admin', 'teacher']);
        const b = await readJsonBody(req);
        const classId = Number(b.class_id);
        const subjectId = Number(b.subject_id);
        const term = Number(b.term || 1);
        const title = String(b.title || '').trim();
        const examDate = String(b.exam_date || todayIso()).trim();
        const weight = Number(b.weight || 1);
        if (!classId || !subjectId || !title || ![1, 2].includes(term) || !(weight > 0)) {
          throw new HttpError(400, 'Sınıf, ders, dönem, başlık ve geçerli ağırlık zorunludur.');
        }
        const info = db
          .prepare(
            'INSERT INTO exams (class_id, subject_id, term, title, exam_date, weight, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)'
          )
          .run(classId, subjectId, term, title, examDate, weight, user.id);
        const created = toPlain(
          db
            .prepare(
              `SELECT e.*, c.name AS class_name, sub.name AS subject_name
               FROM exams e JOIN classes c ON c.id = e.class_id JOIN subjects sub ON sub.id = e.subject_id
               WHERE e.id = ?`
            )
            .get(Number(info.lastInsertRowid))
        );
        return sendJson(res, 201, { exam: created });
      }

      const examGradesMatch = pathname.match(/^\/api\/exams\/(\d+)\/grades$/);
      if (examGradesMatch) {
        const examId = Number(examGradesMatch[1]);
        const exam = toPlain(
          db
            .prepare(
              `SELECT e.*, c.name AS class_name, sub.name AS subject_name
               FROM exams e JOIN classes c ON c.id = e.class_id JOIN subjects sub ON sub.id = e.subject_id
               WHERE e.id = ?`
            )
            .get(examId)
        );
        if (!exam) throw new HttpError(404, 'Sınav bulunamadı.');

        if (method === 'GET') {
          requireRole(user, ['admin', 'teacher']);
          const rows = toPlainAll(
            db
              .prepare(
                `SELECT s.id AS student_id, s.school_no, s.first_name, s.last_name, g.score, g.note
                 FROM students s
                 LEFT JOIN grades g ON g.student_id = s.id AND g.exam_id = ?
                 WHERE s.class_id = ? AND s.status = 'active'
                 ORDER BY CAST(s.school_no AS INTEGER), s.school_no`
              )
              .all(examId, exam.class_id)
          );
          return sendJson(res, 200, { exam, grades: rows });
        }

        if (method === 'POST') {
          requireRole(user, ['admin', 'teacher']);
          const b = await readJsonBody(req);
          const grades = Array.isArray(b.grades) ? b.grades : [];
          const upsert = db.prepare(
            `INSERT INTO grades (exam_id, student_id, score, note, updated_at)
             VALUES (?, ?, ?, ?, datetime('now', 'localtime'))
             ON CONFLICT(exam_id, student_id) DO UPDATE SET
               score = excluded.score,
               note = excluded.note,
               updated_at = datetime('now', 'localtime')`
          );

          withTransaction(db, () => {
            for (const g of grades) {
              const raw = g.score;
              let score = null;
              if (raw !== null && raw !== undefined && raw !== '') {
                score = Number(raw);
                if (Number.isNaN(score) || score < 0 || score > 100) {
                  throw new HttpError(400, 'Sınav notları 0 ile 100 arasında olmalıdır.');
                }
              }
              upsert.run(examId, Number(g.student_id), score, String(g.note || '').trim());
            }
          });
          return sendJson(res, 200, { ok: true, count: grades.length });
        }
      }

      const examMatch = pathname.match(/^\/api\/exams\/(\d+)$/);
      if (examMatch && method === 'DELETE') {
        requireRole(user, ['admin', 'teacher']);
        const info = db.prepare('DELETE FROM exams WHERE id = ?').run(Number(examMatch[1]));
        if (info.changes === 0) throw new HttpError(404, 'Sınav bulunamadı.');
        return sendJson(res, 200, { ok: true });
      }

      // --- TIMETABLE ---
      if (pathname === '/api/timetable' && method === 'GET') {
        requireAuth(user);
        const classId = Number(urlObj.searchParams.get('class_id'));
        if (!classId) throw new HttpError(400, 'Sınıf seçimi zorunludur.');
        if (user.role === 'parent') {
          const allowedClasses = toPlainAll(
            db.prepare('SELECT DISTINCT class_id FROM students WHERE parent_user_id = ?').all(user.id)
          ).map((r) => r.class_id);
          if (!allowedClasses.includes(classId)) {
            throw new HttpError(403, 'Yalnızca kendi öğrencinizin sınıf programını görebilirsiniz.');
          }
        }
        const slots = toPlainAll(
          db
            .prepare(
              `SELECT tt.*, sub.name AS subject_name, sub.code AS subject_code, t.full_name AS teacher_name
               FROM timetable tt
               JOIN subjects sub ON sub.id = tt.subject_id
               LEFT JOIN teachers t ON t.id = tt.teacher_id
               WHERE tt.class_id = ?
               ORDER BY tt.day_of_week, tt.period`
            )
            .all(classId)
        );
        return sendJson(res, 200, { class_id: classId, slots });
      }

      if (pathname === '/api/timetable' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const classId = Number(b.class_id);
        const dayOfWeek = Number(b.day_of_week);
        const period = Number(b.period);
        if (!classId || dayOfWeek < 1 || dayOfWeek > 5 || period < 1 || period > 8) {
          throw new HttpError(400, 'Geçerli sınıf, gün (1-5) ve ders saati (1-8) girin.');
        }

        if (!b.subject_id) {
          db.prepare('DELETE FROM timetable WHERE class_id = ? AND day_of_week = ? AND period = ?').run(
            classId,
            dayOfWeek,
            period
          );
          return sendJson(res, 200, { ok: true, deleted: true });
        }

        db.prepare(
          `INSERT INTO timetable (class_id, day_of_week, period, subject_id, teacher_id, room)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(class_id, day_of_week, period) DO UPDATE SET
             subject_id = excluded.subject_id,
             teacher_id = excluded.teacher_id,
             room = excluded.room`
        ).run(
          classId,
          dayOfWeek,
          period,
          Number(b.subject_id),
          b.teacher_id ? Number(b.teacher_id) : null,
          String(b.room || '').trim()
        );
        return sendJson(res, 200, { ok: true });
      }

      // --- FEES & PAYMENTS ---
      if (pathname === '/api/fees' && method === 'GET') {
        requireAuth(user);
        if (user.role === 'teacher') {
          throw new HttpError(403, 'Ücret bilgilerine erişim yetkiniz yok.');
        }
        const studentId = urlObj.searchParams.get('student_id');
        const statusFilter = urlObj.searchParams.get('status');
        if (studentId) assertStudentAccess(db, user, Number(studentId));

        const conds = [];
        const params = [];
        if (user.role === 'parent') {
          conds.push('s.parent_user_id = ?');
          params.push(user.id);
        }
        if (studentId) {
          conds.push('f.student_id = ?');
          params.push(Number(studentId));
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const today = todayIso();

        let rows = toPlainAll(
          db
            .prepare(
              `SELECT f.*, s.school_no, s.first_name, s.last_name, c.name AS class_name,
                      COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.fee_item_id = f.id), 0) AS paid_amount
               FROM fee_items f
               JOIN students s ON s.id = f.student_id
               LEFT JOIN classes c ON c.id = s.class_id
               ${where}
               ORDER BY f.due_date ASC, f.id DESC`
            )
            .all(...params)
        ).map((r) => enrichFeeRow(r, today));

        if (statusFilter) {
          rows = rows.filter((r) => r.computed_status === statusFilter);
        }
        return sendJson(res, 200, { fees: rows });
      }

      if (pathname === '/api/fees' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const title = String(b.title || '').trim();
        const category = String(b.category || 'Aidat').trim();
        const totalAmount = Number(b.amount);
        const discount = Number(b.discount || 0);
        const lateFee = Number(b.late_fee || 0);
        const dueDate = String(b.due_date || todayIso()).trim();
        const installments = Math.min(12, Math.max(1, parseInt(b.installments || 1, 10) || 1));

        if (!title || Number.isNaN(totalAmount) || totalAmount <= 0 || discount < 0 || lateFee < 0) {
          throw new HttpError(400, 'Geçerli başlık ve pozitif tutar girin.');
        }

        let targetStudentIds = [];
        if (b.student_id) {
          targetStudentIds = [Number(b.student_id)];
        } else if (b.class_id) {
          targetStudentIds = toPlainAll(
            db
              .prepare("SELECT id FROM students WHERE class_id = ? AND status = 'active'")
              .all(Number(b.class_id))
          ).map((r) => r.id);
        }
        if (targetStudentIds.length === 0) {
          throw new HttpError(400, 'Hedef öğrenci veya aktif öğrencisi olan bir sınıf seçin.');
        }

        const insertFee = db.prepare(
          'INSERT INTO fee_items (student_id, title, category, amount, discount, late_fee, due_date) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        const createdIds = [];

        withTransaction(db, () => {
          for (const sid of targetStudentIds) {
            const perInstallment = Number((totalAmount / installments).toFixed(2));
            const perDiscount = Number((discount / installments).toFixed(2));
            let allocated = 0;
            let allocatedDisc = 0;

            for (let i = 0; i < installments; i++) {
              const isLast = i === installments - 1;
              const amt = isLast
                ? Number((totalAmount - allocated).toFixed(2))
                : perInstallment;
              const disc = isLast
                ? Number((discount - allocatedDisc).toFixed(2))
                : perDiscount;
              allocated += amt;
              allocatedDisc += disc;

              const itemTitle = installments > 1 ? `${title} (${i + 1}/${installments}. Taksit)` : title;
              const itemDue = addMonthsIso(dueDate, i);
              const info = insertFee.run(
                sid,
                itemTitle,
                category,
                amt,
                disc,
                i === 0 ? lateFee : 0,
                itemDue
              );
              createdIds.push(Number(info.lastInsertRowid));
            }
          }
        });

        return sendJson(res, 201, { ok: true, created_count: createdIds.length, ids: createdIds });
      }

      const feeMatch = pathname.match(/^\/api\/fees\/(\d+)$/);
      if (feeMatch && method === 'DELETE') {
        requireRole(user, ['admin']);
        const info = db.prepare('DELETE FROM fee_items WHERE id = ?').run(Number(feeMatch[1]));
        if (info.changes === 0) throw new HttpError(404, 'Ücret kalemi bulunamadı.');
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/payments' && method === 'GET') {
        requireAuth(user);
        if (user.role === 'teacher') {
          throw new HttpError(403, 'Ödeme kayıtlarına erişim yetkiniz yok.');
        }
        const studentId = urlObj.searchParams.get('student_id');
        if (studentId) assertStudentAccess(db, user, Number(studentId));

        const conds = [];
        const params = [];
        if (user.role === 'parent') {
          conds.push('s.parent_user_id = ?');
          params.push(user.id);
        }
        if (studentId) {
          conds.push('p.student_id = ?');
          params.push(Number(studentId));
        }
        const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
        const rows = toPlainAll(
          db
            .prepare(
              `SELECT p.*, s.school_no, s.first_name, s.last_name, c.name AS class_name, f.title AS fee_title
               FROM payments p
               JOIN students s ON s.id = p.student_id
               LEFT JOIN classes c ON c.id = s.class_id
               JOIN fee_items f ON f.id = p.fee_item_id
               ${where}
               ORDER BY p.id DESC`
            )
            .all(...params)
        );
        return sendJson(res, 200, { payments: rows });
      }

      if (pathname === '/api/payments' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const feeItemId = Number(b.fee_item_id);
        const amount = Number(b.amount);
        const paymentDate = String(b.payment_date || todayIso()).trim();
        const methodVal = ['nakit', 'havale', 'kart'].includes(b.method) ? b.method : 'nakit';
        const note = String(b.note || '').trim();

        if (!feeItemId || Number.isNaN(amount) || amount <= 0) {
          throw new HttpError(400, 'Ücret kalemi ve pozitif tahsilat tutarı zorunludur.');
        }

        const result = withTransaction(db, () => {
          const fee = toPlain(
            db
              .prepare(
                `SELECT f.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.fee_item_id = f.id), 0) AS paid_amount
                 FROM fee_items f WHERE f.id = ?`
              )
              .get(feeItemId)
          );
          if (!fee) throw new HttpError(404, 'Ücret kalemi bulunamadı.');

          const enriched = enrichFeeRow(fee, todayIso());
          if (amount > enriched.remaining_amount + 0.009) {
            throw new HttpError(
              400,
              `Tahsilat tutarı kalan bakiyeyi (${enriched.remaining_amount.toFixed(2)} TL) aşamaz.`
            );
          }

          const receiptNo = nextReceiptNo(db);
          const info = db
            .prepare(
              `INSERT INTO payments (fee_item_id, student_id, receipt_no, amount, payment_date, method, note, recorded_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(feeItemId, fee.student_id, receiptNo, amount, paymentDate, methodVal, note, user.id);

          return toPlain(
            db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(info.lastInsertRowid))
          );
        });

        return sendJson(res, 201, { payment: result });
      }

      const receiptMatch = pathname.match(/^\/api\/payments\/(\d+)\/receipt$/);
      if (receiptMatch && method === 'GET') {
        requireAuth(user);
        if (user.role === 'teacher') {
          throw new HttpError(403, 'Makbuz görüntüleme yetkiniz yok.');
        }
        const pid = Number(receiptMatch[1]);
        const payment = toPlain(
          db
            .prepare(
              `SELECT p.*, f.title AS fee_title, f.category AS fee_category,
                      s.school_no, s.first_name, s.last_name, s.guardian_name, s.tc_no,
                      c.name AS class_name, u.full_name AS recorded_by_name
               FROM payments p
               JOIN fee_items f ON f.id = p.fee_item_id
               JOIN students s ON s.id = p.student_id
               LEFT JOIN classes c ON c.id = s.class_id
               LEFT JOIN users u ON u.id = p.recorded_by
               WHERE p.id = ?`
            )
            .get(pid)
        );
        if (!payment) throw new HttpError(404, 'Makbuz bulunamadı.');
        assertStudentAccess(db, user, payment.student_id);
        const settings = toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get());
        return sendJson(res, 200, { payment, settings });
      }

      // --- SETTINGS, USERS, BACKUP ---
      if (pathname === '/api/settings' && method === 'GET') {
        requireAuth(user);
        const settings = toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get());
        return sendJson(res, 200, { settings });
      }

      if (pathname === '/api/settings' && method === 'PUT') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const term = Number(b.current_term) === 2 ? 2 : 1;
        db.prepare(
          `UPDATE school_settings SET
             school_name=?, province=?, district=?, principal_name=?, academic_year=?, current_term=?, phone=?, address=?
           WHERE id = 1`
        ).run(
          String(b.school_name || 'Okul').trim(),
          String(b.province || '').trim(),
          String(b.district || '').trim(),
          String(b.principal_name || '').trim(),
          String(b.academic_year || '2026-2027').trim(),
          term,
          String(b.phone || '').trim(),
          String(b.address || '').trim()
        );
        return sendJson(res, 200, {
          settings: toPlain(db.prepare('SELECT * FROM school_settings WHERE id = 1').get()),
        });
      }

      if (pathname === '/api/users' && method === 'GET') {
        requireRole(user, ['admin']);
        const rows = toPlainAll(
          db
            .prepare(
              'SELECT id, username, full_name, role, phone, email, active, created_at FROM users ORDER BY id'
            )
            .all()
        );
        return sendJson(res, 200, { users: rows });
      }

      if (pathname === '/api/users' && method === 'POST') {
        requireRole(user, ['admin']);
        const b = await readJsonBody(req);
        const username = String(b.username || '').trim();
        const password = String(b.password || '');
        const fullName = String(b.full_name || '').trim();
        const role = b.role;
        if (!username || password.length < 4 || !fullName || !['admin', 'teacher', 'parent'].includes(role)) {
          throw new HttpError(400, 'Kullanıcı adı, en az 4 karakterli parola, ad soyad ve rol zorunludur.');
        }

        const created = withTransaction(db, () => {
          const info = db
            .prepare(
              'INSERT INTO users (username, password_hash, full_name, role, phone, email, active) VALUES (?, ?, ?, ?, ?, ?, 1)'
            )
            .run(
              username,
              hashPassword(password),
              fullName,
              role,
              String(b.phone || '').trim(),
              String(b.email || '').trim()
            );
          const uid = Number(info.lastInsertRowid);

          if (role === 'parent' && Array.isArray(b.student_ids) && b.student_ids.length > 0) {
            const stmt = db.prepare('UPDATE students SET parent_user_id = ? WHERE id = ?');
            for (const sid of b.student_ids) {
              stmt.run(uid, Number(sid));
            }
          }
          if (role === 'teacher' && b.teacher_id) {
            db.prepare('UPDATE teachers SET user_id = ? WHERE id = ?').run(uid, Number(b.teacher_id));
          }
          return toPlain(
            db
              .prepare('SELECT id, username, full_name, role, phone, email, active, created_at FROM users WHERE id = ?')
              .get(uid)
          );
        });

        return sendJson(res, 201, { user: created });
      }

      const userToggleMatch = pathname.match(/^\/api\/users\/(\d+)\/toggle$/);
      if (userToggleMatch && method === 'PUT') {
        requireRole(user, ['admin']);
        const targetId = Number(userToggleMatch[1]);
        if (targetId === user.id) {
          throw new HttpError(400, 'Kendi yönetici hesabınızı pasife alamazsınız.');
        }
        const existing = toPlain(db.prepare('SELECT id, active FROM users WHERE id = ?').get(targetId));
        if (!existing) throw new HttpError(404, 'Kullanıcı bulunamadı.');
        const nextActive = existing.active === 1 ? 0 : 1;
        db.prepare('UPDATE users SET active = ? WHERE id = ?').run(nextActive, targetId);
        if (nextActive === 0) {
          db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        }
        return sendJson(res, 200, { ok: true, active: nextActive });
      }

      const userPwdMatch = pathname.match(/^\/api\/users\/(\d+)\/password$/);
      if (userPwdMatch && method === 'PUT') {
        requireRole(user, ['admin']);
        const targetId = Number(userPwdMatch[1]);
        const b = await readJsonBody(req);
        const pwd = String(b.password || '');
        if (pwd.length < 4) throw new HttpError(400, 'Parola en az 4 karakter olmalıdır.');
        const info = db
          .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
          .run(hashPassword(pwd), targetId);
        if (info.changes === 0) throw new HttpError(404, 'Kullanıcı bulunamadı.');
        return sendJson(res, 200, { ok: true });
      }

      if (pathname === '/api/backup' && method === 'GET') {
        requireRole(user, ['admin']);
        const dir = path.dirname(dbPath);
        const tmpFile = path.join(
          dir,
          `backup-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.db`
        );
        try {
          const escaped = tmpFile.replace(/'/g, "''");
          db.exec(`VACUUM INTO '${escaped}'`);
          const buf = fs.readFileSync(tmpFile);
          const filename = `okul-yedek-${todayIso()}.db`;
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="${filename}"`,
            'Content-Length': buf.length,
            'Cache-Control': 'no-store',
          });
          res.end(buf);
          return;
        } finally {
          if (fs.existsSync(tmpFile)) {
            try {
              fs.unlinkSync(tmpFile);
            } catch {
              // ignore cleanup error
            }
          }
        }
      }

      throw new HttpError(404, 'İstenen API uç noktası bulunamadı.');
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: err.message });
      }
      const mapped = mapSqliteError(err);
      if (mapped) {
        return sendJson(res, mapped.status, { error: mapped.message });
      }
      console.error('[API Hata]', err);
      return sendJson(res, 500, { error: 'Sunucu hatası oluştu.' });
    }
  };
}

module.exports = {
  createApiHandler,
};
