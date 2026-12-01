'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer } = require('../server');

async function startTestServer() {
  const tmpDir = path.join(os.tmpdir(), `okul-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  const dbPath = path.join(tmpDir, 'test.db');
  const server = createServer({ dbPath });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    server,
    cleanup: () =>
      new Promise((resolve) => {
        server.close(() => {
          try {
            fs.rmSync(tmpDir, { recursive: true, force: true });
          } catch {
            // ignore cleanup lock on Windows if any
          }
          resolve();
        });
      }),
  };
}

async function reqJson(baseUrl, pathname, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { res, json, text };
}

async function login(baseUrl, username, password) {
  const { res, json } = await reqJson(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { username, password },
  });
  assert.equal(res.status, 200);
  const setCookie = res.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith('okul_sid='));
  return { cookie: cookiePair, user: json.user };
}

test('OkulYönetim API ve RBAC uçtan uca doğrulama', async (t) => {
  const env = await startTestServer();
  t.after(env.cleanup);

  let adminCookie;
  let teacherCookie;
  let parentCookie;

  await t.test('1. Kimlik doğrulama ve yetkisiz erişim engeli', async () => {
    const unauth = await reqJson(env.baseUrl, '/api/students');
    assert.equal(unauth.res.status, 401);

    const badLogin = await reqJson(env.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { username: 'admin', password: 'wrong' },
    });
    assert.equal(badLogin.res.status, 401);

    adminCookie = (await login(env.baseUrl, 'admin', 'admin123')).cookie;
    teacherCookie = (await login(env.baseUrl, 'ogretmen', 'ogretmen123')).cookie;
    parentCookie = (await login(env.baseUrl, 'veli', 'veli123')).cookie;
  });

  await t.test('2. RBAC: Veli ve Öğretmen sınırları', async () => {
    // Veli sadece kendi 2 çocuğunu (1001, 1002) görebilir
    const pStudents = await reqJson(env.baseUrl, '/api/students', { cookie: parentCookie });
    assert.equal(pStudents.res.status, 200);
    assert.equal(pStudents.json.students.length, 2);

    // Başka öğrencinin karnesine erişemez (403)
    const otherCard = await reqJson(env.baseUrl, '/api/students/3/report-card', { cookie: parentCookie });
    assert.equal(otherCard.res.status, 403);

    // Kendi çocuğunun karnesini görebilir (200)
    const ownCard = await reqJson(env.baseUrl, `/api/students/${pStudents.json.students[0].id}/report-card?term=1`, {
      cookie: parentCookie,
    });
    assert.equal(ownCard.res.status, 200);

    // Veli yeni öğrenci ekleyemez (403)
    const pCreate = await reqJson(env.baseUrl, '/api/students', {
      method: 'POST',
      cookie: parentCookie,
      body: { school_no: '9999', first_name: 'Test', last_name: 'Veli' },
    });
    assert.equal(pCreate.res.status, 403);

    // Öğretmen ücretlere erişemez ve öğrenci silemez (403)
    const tFees = await reqJson(env.baseUrl, '/api/fees', { cookie: teacherCookie });
    assert.equal(tFees.res.status, 403);

    const tDel = await reqJson(env.baseUrl, '/api/students/1', {
      method: 'DELETE',
      cookie: teacherCookie,
    });
    assert.equal(tDel.res.status, 403);
  });

  await t.test('3. Öğrenci CRUD ve 11 haneli TC Kimlik doğrulaması', async () => {
    const invalidTc = await reqJson(env.baseUrl, '/api/students', {
      method: 'POST',
      cookie: adminCookie,
      body: { school_no: '2001', tc_no: '123', first_name: 'Ali', last_name: 'Veli', class_id: 1 },
    });
    assert.equal(invalidTc.res.status, 400);

    const created = await reqJson(env.baseUrl, '/api/students', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        school_no: '2001',
        tc_no: '33344455566',
        first_name: 'Deniz',
        last_name: 'Aydın',
        class_id: 1,
      },
    });
    assert.equal(created.res.status, 201);
    const sid = created.json.student.id;

    const updated = await reqJson(env.baseUrl, `/api/students/${sid}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: {
        school_no: '2001',
        tc_no: '33344455566',
        first_name: 'Deniz Can',
        last_name: 'Aydın',
        class_id: 1,
      },
    });
    assert.equal(updated.res.status, 200);
    assert.equal(updated.json.student.first_name, 'Deniz Can');

    const del = await reqJson(env.baseUrl, `/api/students/${sid}`, {
      method: 'DELETE',
      cookie: adminCookie,
    });
    assert.equal(del.res.status, 200);
  });

  await t.test('4. Toplu yoklama kaydı ve idempotent güncelleme', async () => {
    const testDate = '2026-12-01';
    const listRes = await reqJson(env.baseUrl, `/api/attendance?class_id=1&date=${testDate}`, {
      cookie: teacherCookie,
    });
    assert.equal(listRes.res.status, 200);
    const students = listRes.json.records;
    assert.ok(students.length >= 5);

    const bulk1 = await reqJson(env.baseUrl, '/api/attendance/bulk', {
      method: 'POST',
      cookie: teacherCookie,
      body: {
        class_id: 1,
        date: testDate,
        records: students.map((s, i) => ({
          student_id: s.student_id,
          status: i === 0 ? 'absent' : 'present',
          note: i === 0 ? 'Gelmedi' : '',
        })),
      },
    });
    assert.equal(bulk1.res.status, 200);

    // Aynı gün ikinci kez gönderince duplicate hatası olmadan güncellenmeli
    const bulk2 = await reqJson(env.baseUrl, '/api/attendance/bulk', {
      method: 'POST',
      cookie: teacherCookie,
      body: {
        class_id: 1,
        date: testDate,
        records: students.map((s) => ({
          student_id: s.student_id,
          status: 'present',
          note: '',
        })),
      },
    });
    assert.equal(bulk2.res.status, 200);

    const verify = await reqJson(env.baseUrl, `/api/attendance?class_id=1&date=${testDate}`, {
      cookie: teacherCookie,
    });
    assert.ok(verify.json.records.every((r) => r.status === 'present'));
  });

  await t.test('5. Sınav notu girişi ve MEB karne ortalaması / Takdir hesabı', async () => {
    // 10-A sınıfında (id=3) öğrenci Kerem (id=2) için 2 sınav oluşturup yüksek not girelim
    const ex1 = await reqJson(env.baseUrl, '/api/exams', {
      method: 'POST',
      cookie: teacherCookie,
      body: { class_id: 3, subject_id: 1, term: 1, title: '1. Yazılı', exam_date: '2026-11-20', weight: 1 },
    });
    assert.equal(ex1.res.status, 201);

    const gr1 = await reqJson(env.baseUrl, `/api/exams/${ex1.json.exam.id}/grades`, {
      method: 'POST',
      cookie: teacherCookie,
      body: { grades: [{ student_id: 2, score: 90, note: 'Çok iyi' }] },
    });
    assert.equal(gr1.res.status, 200);

    const card = await reqJson(env.baseUrl, '/api/students/2/report-card?term=1', {
      cookie: parentCookie,
    });
    assert.equal(card.res.status, 200);
    assert.equal(card.json.weighted_average, 90);
    assert.equal(card.json.certificate, 'Takdir Belgesi');
  });

  await t.test('6. Taksitli ücret, kısmi tahsilat, makbuz ve fazla ödeme reddi', async () => {
    const feeRes = await reqJson(env.baseUrl, '/api/fees', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        student_id: 4,
        title: 'Etüt Ücreti',
        category: 'Aidat',
        amount: 3000,
        discount: 0,
        installments: 3,
        due_date: '2026-12-01',
      },
    });
    assert.equal(feeRes.res.status, 201);
    assert.equal(feeRes.json.created_count, 3);
    const firstFeeId = feeRes.json.ids[0];

    // 400 TL kısmi ödeme (taksit 1000 TL)
    const pay1 = await reqJson(env.baseUrl, '/api/payments', {
      method: 'POST',
      cookie: adminCookie,
      body: { fee_item_id: firstFeeId, amount: 400, method: 'nakit', payment_date: '2026-12-01' },
    });
    assert.equal(pay1.res.status, 201);
    assert.ok(pay1.json.payment.receipt_no.startsWith('MKB-'));

    // Kalan 600 TL'den fazla (700 TL) ödeme reddedilmeli
    const overPay = await reqJson(env.baseUrl, '/api/payments', {
      method: 'POST',
      cookie: adminCookie,
      body: { fee_item_id: firstFeeId, amount: 700, method: 'kart' },
    });
    assert.equal(overPay.res.status, 400);
  });

  await t.test('7. SQLite yedekleme uç noktası', async () => {
    const parentBackup = await fetch(`${env.baseUrl}/api/backup`, {
      headers: { Cookie: parentCookie },
    });
    assert.equal(parentBackup.status, 403);

    const adminBackup = await fetch(`${env.baseUrl}/api/backup`, {
      headers: { Cookie: adminCookie },
    });
    assert.equal(adminBackup.status, 200);
    const buf = Buffer.from(await adminBackup.arrayBuffer());
    assert.equal(buf.subarray(0, 15).toString('utf8'), 'SQLite format 3');
  });
});
