'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

/**
 * node:sqlite satırlarını null prototipten normal JS nesnesine dönüştürür.
 */
function toPlain(row) {
  if (!row) return null;
  return { ...row };
}

function toPlainAll(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.map((r) => ({ ...r }));
}

function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // rollback hatasını yut, asıl hatayı fırlat
    }
    throw err;
  }
}

function createDatabase(dbPath) {
  const dir = path.dirname(dbPath);
  if (dir && dir !== '.' && !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      school_name TEXT NOT NULL DEFAULT 'Örnek Anadolu Lisesi',
      province TEXT NOT NULL DEFAULT 'Ankara',
      district TEXT NOT NULL DEFAULT 'Merkez',
      principal_name TEXT NOT NULL DEFAULT 'Mustafa Kaya',
      academic_year TEXT NOT NULL DEFAULT '2026-2027',
      current_term INTEGER NOT NULL DEFAULT 1 CHECK (current_term IN (1, 2)),
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'teacher', 'parent')),
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      full_name TEXT NOT NULL,
      branch TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'passive')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grade_level INTEGER NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
      section TEXT NOT NULL,
      name TEXT NOT NULL UNIQUE,
      advisor_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      room TEXT NOT NULL DEFAULT '',
      capacity INTEGER NOT NULL DEFAULT 30 CHECK (capacity >= 1)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_no TEXT NOT NULL UNIQUE,
      tc_no TEXT DEFAULT '',
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'K' CHECK (gender IN ('K', 'E')),
      birth_date TEXT NOT NULL DEFAULT '',
      class_id INTEGER REFERENCES classes(id) ON DELETE SET NULL,
      guardian_name TEXT NOT NULL DEFAULT '',
      guardian_relation TEXT NOT NULL DEFAULT 'Veli',
      guardian_phone TEXT NOT NULL DEFAULT '',
      parent_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'passive', 'graduated')),
      enrolled_at TEXT NOT NULL DEFAULT (date('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      weekly_hours INTEGER NOT NULL DEFAULT 2 CHECK (weekly_hours BETWEEN 1 AND 20)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late', 'excused')),
      note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      UNIQUE (student_id, date)
    );

    CREATE TABLE IF NOT EXISTS exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      term INTEGER NOT NULL DEFAULT 1 CHECK (term IN (1, 2)),
      title TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      weight REAL NOT NULL DEFAULT 1 CHECK (weight > 0),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      score REAL CHECK (score IS NULL OR (score >= 0 AND score <= 100)),
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      UNIQUE (exam_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS timetable (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
      period INTEGER NOT NULL CHECK (period BETWEEN 1 AND 8),
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      room TEXT NOT NULL DEFAULT '',
      UNIQUE (class_id, day_of_week, period)
    );

    CREATE TABLE IF NOT EXISTS fee_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Aidat',
      amount REAL NOT NULL CHECK (amount >= 0),
      discount REAL NOT NULL DEFAULT 0 CHECK (discount >= 0),
      late_fee REAL NOT NULL DEFAULT 0 CHECK (late_fee >= 0),
      due_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fee_item_id INTEGER NOT NULL REFERENCES fee_items(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      receipt_no TEXT NOT NULL UNIQUE,
      amount REAL NOT NULL CHECK (amount > 0),
      payment_date TEXT NOT NULL,
      method TEXT NOT NULL CHECK (method IN ('nakit', 'havale', 'kart')),
      note TEXT NOT NULL DEFAULT '',
      recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_students_parent ON students(parent_user_id);
    CREATE INDEX IF NOT EXISTS idx_attendance_date_class ON attendance(date, class_id);
    CREATE INDEX IF NOT EXISTS idx_grades_exam ON grades(exam_id);
    CREATE INDEX IF NOT EXISTS idx_grades_student ON grades(student_id);
    CREATE INDEX IF NOT EXISTS idx_fee_items_student ON fee_items(student_id);
    CREATE INDEX IF NOT EXISTS idx_payments_student ON payments(student_id);
  `);

  return db;
}

module.exports = {
  createDatabase,
  toPlain,
  toPlainAll,
  withTransaction,
};
