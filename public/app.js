import { renderDashboard } from './views/dashboard.js';
import { renderPeople } from './views/people.js';
import { renderAttendance } from './views/attendance.js';
import { renderAcademics } from './views/academics.js';
import { renderFinance } from './views/finance.js';
import { renderDocuments, buildIdCardsHtml, buildReportCardHtml, buildStudentCertHtml, buildReceiptHtml } from './views/documents.js';
import { renderSettings } from './views/settings.js';

export const state = {
  user: null,
  settings: null,
  route: 'dashboard',
  routeParams: {},
};

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Özet Panel', roles: ['admin', 'teacher', 'parent'], icon: 'home' },
  { id: 'people', label: 'Öğrenci & Kadro', roles: ['admin', 'teacher'], icon: 'users' },
  { id: 'attendance', label: 'Yoklama & Devamsızlık', roles: ['admin', 'teacher', 'parent'], icon: 'check' },
  { id: 'academics', label: 'Sınav, Karne & Program', roles: ['admin', 'teacher', 'parent'], icon: 'book' },
  { id: 'finance', label: 'Ücret & Tahsilat', roles: ['admin', 'parent'], icon: 'wallet' },
  { id: 'documents', label: 'Belge Merkezi', roles: ['admin', 'teacher', 'parent'], icon: 'printer' },
  { id: 'settings', label: 'Ayarlar & Yedekleme', roles: ['admin'], icon: 'settings' },
];

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M9 12l2 2 4-4"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
  printer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>',
  settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  school: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>',
};

export function escapeHtml(val) {
  if (val === null || val === undefined) return '';
  return String(val)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrency(amount) {
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: 'TRY',
    minimumFractionDigits: 2,
  }).format(Number(amount || 0));
}

export function formatDate(iso) {
  if (!iso) return '-';
  const parts = String(iso).slice(0, 10).split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function roleLabel(role) {
  if (role === 'admin') return 'Yönetici';
  if (role === 'teacher') return 'Öğretmen';
  if (role === 'parent') return 'Veli';
  return role;
}

export function numberToTurkishWords(amount) {
  const num = Number(amount || 0);
  const lira = Math.floor(num);
  const kurus = Math.round((num - lira) * 100);
  const ones = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz', 'dokuz'];
  const tens = ['', 'on', 'yirmi', 'otuz', 'kırk', 'elli', 'altmış', 'yetmiş', 'seksen', 'doksan'];
  const scales = ['', 'bin', 'milyon', 'milyar'];

  function threeDigits(n) {
    const h = Math.floor(n / 100);
    const t = Math.floor((n % 100) / 10);
    const o = n % 10;
    let out = '';
    if (h === 1) out += 'yüz';
    else if (h > 1) out += ones[h] + 'yüz';
    out += tens[t] + ones[o];
    return out;
  }

  function intWords(n) {
    if (n === 0) return 'sıfır';
    let rem = n;
    let idx = 0;
    const parts = [];
    while (rem > 0) {
      const chunk = rem % 1000;
      if (chunk > 0) {
        if (idx === 1 && chunk === 1) {
          parts.unshift('bin');
        } else {
          parts.unshift(threeDigits(chunk) + scales[idx]);
        }
      }
      rem = Math.floor(rem / 1000);
      idx++;
    }
    return parts.join('');
  }

  let text = `${intWords(lira)} Türk Lirası`;
  if (kurus > 0) text += ` ${intWords(kurus)} Kuruş`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export async function api(path, options = {}) {
  const opts = {
    method: options.method || 'GET',
    headers: { ...(options.headers || {}) },
    credentials: 'same-origin',
  };
  if (options.body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(options.body);
  }
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && state.user) {
      state.user = null;
      renderLogin();
    }
    throw new Error(data.error || `İstek başarısız (${res.status})`);
  }
  return data;
}

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

export function openModal(title, bodyHtml, footerHtml = '') {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-box" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-secondary btn-sm" id="modal-close-btn">Kapat</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;
  document.getElementById('modal-close-btn').onclick = closeModal;
  document.getElementById('active-modal-backdrop').onclick = (e) => {
    if (e.target.id === 'active-modal-backdrop') closeModal();
  };
  return root.querySelector('.modal-box');
}

export function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
}

export function printHtml(html) {
  const area = document.getElementById('print-area');
  area.innerHTML = html;
  setTimeout(() => {
    window.print();
  }, 60);
}

export async function printStudentIdCard(studentId) {
  const [{ student }, { settings }] = await Promise.all([
    api(`/api/students/${studentId}`),
    api('/api/settings'),
  ]);
  printHtml(buildIdCardsHtml([student], settings));
}

export async function printStudentReportCard(studentId, term = 1) {
  const data = await api(`/api/students/${studentId}/report-card?term=${term}`);
  printHtml(buildReportCardHtml(data));
}

export async function printStudentCertificate(studentId) {
  const [{ student }, { settings }] = await Promise.all([
    api(`/api/students/${studentId}`),
    api('/api/settings'),
  ]);
  printHtml(buildStudentCertHtml(student, settings));
}

export async function printPaymentReceipt(paymentId) {
  const data = await api(`/api/payments/${paymentId}/receipt`);
  printHtml(buildReceiptHtml(data.payment, data.settings));
}

export function navigate(route, params = {}) {
  state.route = route;
  state.routeParams = params;
  renderShell();
}

function renderLogin(errorMsg = '') {
  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="login-page">
      <div class="login-card">
        <div class="login-brand">
          <div class="logo-badge">${ICONS.school}</div>
          <div>
            <h1>OkulYönetim</h1>
            <p>Çevrimdışı Okul Yönetim Sistemi (MEB Uyumlu)</p>
          </div>
        </div>
        ${errorMsg ? `<div class="alert-error">${escapeHtml(errorMsg)}</div>` : ''}
        <form id="login-form">
          <div class="form-group">
            <label class="form-label" for="login-username">Kullanıcı Adı</label>
            <input id="login-username" class="form-control" type="text" required autocomplete="username" placeholder="Kullanıcı adınız" />
          </div>
          <div class="form-group">
            <label class="form-label" for="login-password">Parola</label>
            <input id="login-password" class="form-control" type="password" required autocomplete="current-password" placeholder="Parolanız" />
          </div>
          <button type="submit" class="btn btn-primary" style="width: 100%; padding: 10px;">Giriş Yap</button>
        </form>
        <div class="demo-box">
          <div class="demo-box-title">Hızlı Demo Girişi (Tek Tıkla Doldur):</div>
          <div class="demo-buttons">
            <button type="button" class="demo-btn" data-u="admin" data-p="admin123">Yönetici</button>
            <button type="button" class="demo-btn" data-u="ogretmen" data-p="ogretmen123">Öğretmen</button>
            <button type="button" class="demo-btn" data-u="veli" data-p="veli123">Veli</button>
          </div>
        </div>
      </div>
    </div>
  `;

  app.querySelectorAll('.demo-btn').forEach((btn) => {
    btn.onclick = () => {
      document.getElementById('login-username').value = btn.dataset.u;
      document.getElementById('login-password').value = btn.dataset.p;
    };
  });

  document.getElementById('login-form').onsubmit = async (e) => {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value;
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: { username, password },
      });
      state.user = data.user;
      const me = await api('/api/auth/me');
      state.settings = me.settings;
      state.route = 'dashboard';
      state.routeParams = {};
      renderShell();
    } catch (err) {
      renderLogin(err.message);
    }
  };
}

async function renderShell() {
  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(state.user.role));
  if (!allowedNav.some((i) => i.id === state.route)) {
    state.route = allowedNav[0].id;
  }
  const activeNav = allowedNav.find((i) => i.id === state.route);
  const schoolName = state.settings?.school_name || 'Okul Yönetim Sistemi';
  const termText = state.settings ? `${state.settings.academic_year} • ${state.settings.current_term}. Dönem` : '';

  const app = document.getElementById('app');
  app.innerHTML = `
    <div class="app-shell">
      <aside class="sidebar" id="sidebar">
        <div class="sidebar-header">
          <div style="width:28px;height:28px;color:#fff;">${ICONS.school}</div>
          <div>
            <div class="brand-title">${escapeHtml(schoolName)}</div>
            <div class="brand-sub">${escapeHtml(termText)}</div>
          </div>
        </div>
        <nav class="sidebar-nav">
          ${allowedNav
            .map(
              (item) => `
              <button type="button" class="nav-item ${item.id === state.route ? 'active' : ''}" data-route="${item.id}">
                ${ICONS[item.icon]}
                <span>${escapeHtml(item.label)}</span>
              </button>`
            )
            .join('')}
        </nav>
        <div class="sidebar-footer">
          <div><strong>%100 Çevrimdışı Mod</strong></div>
          <div style="opacity:0.8;margin-top:2px;">Yerel SQLite Veritabanı</div>
        </div>
      </aside>
      <div class="main-area">
        <header class="topbar">
          <div class="topbar-left">
            <button type="button" class="mobile-menu-btn" id="mobile-menu-btn">Menü</button>
            <h2 class="page-title">${escapeHtml(activeNav.label)}</h2>
          </div>
          <div class="topbar-right">
            <div class="user-pill">
              <strong>${escapeHtml(state.user.full_name)}</strong>
              <span class="badge badge-info">${escapeHtml(roleLabel(state.user.role))}</span>
            </div>
            <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">Çıkış</button>
          </div>
        </header>
        <main class="content" id="view-content">
          <div class="card">Yükleniyor...</div>
        </main>
      </div>
    </div>
  `;

  document.getElementById('mobile-menu-btn').onclick = () => {
    document.getElementById('sidebar').classList.toggle('open');
  };

  app.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      document.getElementById('sidebar').classList.remove('open');
      navigate(btn.dataset.route);
    };
  });

  document.getElementById('logout-btn').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    state.settings = null;
    renderLogin();
  };

  const container = document.getElementById('view-content');
  try {
    if (state.route === 'dashboard') await renderDashboard(container, state);
    else if (state.route === 'people') await renderPeople(container, state);
    else if (state.route === 'attendance') await renderAttendance(container, state);
    else if (state.route === 'academics') await renderAcademics(container, state);
    else if (state.route === 'finance') await renderFinance(container, state);
    else if (state.route === 'documents') await renderDocuments(container, state);
    else if (state.route === 'settings') await renderSettings(container, state);
  } catch (err) {
    container.innerHTML = `<div class="alert-error">${escapeHtml(err.message)}</div>`;
  }
}

async function boot() {
  try {
    const me = await api('/api/auth/me');
    state.user = me.user;
    state.settings = me.settings;
    renderShell();
  } catch {
    renderLogin();
  }
}

boot();
