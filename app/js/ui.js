'use strict';
/* =====================================================================
   Каркас интерфейса: иконки, роутер, раскладки, окна, вход, SSE.
   ===================================================================== */
const IC = {
  grid: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  home: '<path d="M3 20V9l9-5 9 5v11"/><path d="M9 20v-6h6v6"/>',
  building:
    '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1"/>',
  bed: '<path d="M2 18V7"/><path d="M2 14h20v4"/><path d="M22 14v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="10.5" r="2"/>',
  wrench:
    '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7"/><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  sport: '<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download:
    '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M7 17 17 7M8 7h9v9"/>',
  camera:
    '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15v3M12 10v8M17 6v12"/>',
  cal: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  broom:
    '<path d="M19 3 9.5 12.5"/><path d="M12 15c-2.5 3-5 4-9 5 1-4 2-6.5 5-9z"/><path d="m8.5 11 4.5 4.5"/>',
  swap: '<path d="M7 4 3 8l4 4"/><path d="M3 8h14"/><path d="m17 20 4-4-4-4"/><path d="M21 16H7"/>',
  door: '<path d="M4 21V4a1 1 0 0 1 1-1h11a1 1 0 0 1 1 1v17"/><path d="M2 21h20M13 12h.01"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l4 2"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
  spark:
    '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 5h-5L8 10z"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  bus: '<rect x="4" y="3" width="16" height="15" rx="3"/><path d="M4 11h16M8 21v-3M16 21v-3"/><circle cx="8" cy="14.5" r=".5"/><circle cx="16" cy="14.5" r=".5"/>',
};

const ic = (n, c = '') => `<svg class="i ${c}" viewBox="0 0 24 24">${IC[n] || ''}</svg>`;
const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

/* Валидация безопасного URL для изображений (защита от XSS через src/data-src) */
function safePhotoUrl(p) {
  if (typeof p !== 'string') return '';
  const s = p.trim();
  if (/^\/api\/photo\/\d+$/.test(s)) return s;
  if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(s)) return s;
  return '';
}

const ini = n =>
  (n || '?')
    .split(' ')
    .slice(0, 2)
    .map(x => x[0])
    .join('')
    .toUpperCase();

const plural = (n, a, b, c) => {
  const m = Math.abs(n) % 100;
  const k = m % 10;
  return m > 10 && m < 20 ? c : k > 1 && k < 5 ? b : k === 1 ? a : c;
};
const pn = (n, a, b, c) => `${n} ${plural(n, a, b, c)}`;

const tBadge = t =>
  t.st === 'rej'
    ? '<span class="badge b-n">Отклонена</span>'
    : t.st === 'done'
      ? '<span class="badge b-done">Выполнено</span>'
      : t.st === 'work'
        ? '<span class="badge b-work">В работе</span>'
        : t.urgent
          ? '<span class="badge b-urg">Срочно</span>'
          : '<span class="badge b-new">Новая</span>';

const dt = s => {
  if (!s) return '';
  const [d, t] = s.split(' ');
  return (
    (d === ST.today ? 'сегодня' : d === addDays(ST.today, -1) ? 'вчера' : ddmm(d)) +
    (t ? ' ' + t : '')
  );
};

const LOGO_W = 'assets/logo-color-white.svg';
const LOGO_B = 'assets/logo-color-black.svg';

/* ---------- сессия и роутер ---------- */
const SES_KEY = 'jeruy-ses';
const SERVER = !!window.ME;
const ME = window.ME || null;
let SES = SERVER
  ? { role: ME.role, id: ME.person_id || ME.role }
  : JSON.parse(localStorage.getItem(SES_KEY) || '{}');

const setSes = s => {
  SES = s;
  if (!SERVER) localStorage.setItem(SES_KEY, JSON.stringify(s));
};

if (!SERVER) {
  const m = location.search.match(/[?&]as=([a-z]+)\.?([^&]*)/);
  if (m) setSes({ role: m[1], id: decodeURIComponent(m[2]) || m[1] });
}

const HOME = {
  kom: '#/kom/overview',
  ruk: '#/ruk/dash',
  vah: '#/vah/home',
  gst: '#/gst/home',
  ins: '#/ins/today',
  mas: '#/mas/jobs',
};

function syncClock(clock) {
  if (clock && clock.time) {
    window.SRV_CLOCK = { ...clock, syncedAt: Date.now() };
  }
}

/* ---------- связь с сервером ---------- */
async function api(url, body) {
  let r;
  try {
    r = await fetch(
      url,
      body === undefined
        ? { headers: { 'X-Camp': '1' } }
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Camp': '1' },
            body: JSON.stringify(body),
          }
    );
  } catch {
    return { ok: false, msg: 'Нет связи с сервером лагеря. Проверьте Wi-Fi' };
  }
  if (r.status === 401) {
    location.replace('/');
    return { ok: false, msg: 'Сессия закончилась, войдите снова' };
  }
  const ct = r.headers.get('content-type') || '';
  return ct.includes('json') ? r.json() : { ok: r.ok };
}

let BUSY = 0;

async function act(name, args, local) {
  if (!SERVER) {
    const r = local();
    save();
    return r && typeof r === 'object' ? r : { ok: true, value: r };
  }
  BUSY += 1;
  document.body.classList.add('busy');
  try {
    const r = await api('/api/act', {
      name,
      args,
      source: args && args.__src === 'ai' ? 'ai' : 'ui',
    });
    if (r.clock) syncClock(r.clock);
    if (r.st) {
      replaceState(r.st);
      SRV.version = r.version;
    }
    return r;
  } finally {
    if (!--BUSY) document.body.classList.remove('busy');
  }
}

/* Живые обновления через SSE: перерисовывает и открытый drawer,
   если пользователь сейчас не вводит текст; при 401 завершает сессию. */
function liveUpdates() {
  if (!SERVER || !window.EventSource) return;
  let pending = false;
  let checkingAuth = false;

  const isTyping = () => {
    const ae = document.activeElement;
    return !!(ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName));
  };

  const pull = async () => {
    if (MODAL || BUSY || isTyping()) {
      pending = true;
      return;
    }
    pending = false;
    const r = await api('/api/state');
    if (r.clock) syncClock(r.clock);
    if (r.ok && r.version > SRV.version) {
      replaceState(r.st);
      SRV.version = r.version;
      render();
    }
  };

  const es = new EventSource('/api/events');
  es.addEventListener('change', e => {
    try {
      const v = JSON.parse(e.data).v;
      if (v > SRV.version) pull();
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('error', async () => {
    if (checkingAuth) return;
    checkingAuth = true;
    try {
      const r = await fetch('/api/me', { headers: { 'X-Camp': '1' } });
      if (r.status === 401) {
        es.close();
        location.replace('/');
      }
    } catch {
      // временная потеря сети — EventSource переподключится сам
    } finally {
      setTimeout(() => {
        checkingAuth = false;
      }, 5000);
    }
  });
  setInterval(() => {
    if (pending) pull();
  }, 3000);
}

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, q = ''] = h.split('?');
  const [role, page] = path.split('/');
  const params = Object.fromEntries(new URLSearchParams(q));
  return { role: role || '', page: page || '', params };
}

const go = h => {
  if (location.hash === h) render();
  else location.hash = h;
};

const PAGES = {};
const A = {};
const F = {};
const CH = {};
const AFTER_RENDER = [];
let MODAL = null;
let DRAWER = null;
let MORE = false;

function render() {
  const r = route();
  const def = PAGES[r.role];
  if (SERVER && SES.role !== r.role) {
    location.replace(HOME[SES.role]);
    return;
  }
  if (!def || !SES.role || SES.role !== r.role) {
    document.body.dataset.role = '';
    document.getElementById('app').innerHTML = loginView();
    return;
  }
  document.body.dataset.role = r.role;
  const page = def.pages[r.page] ? r.page : def.nav[0].id;
  const html = def.pages[page](r.params);
  const scrollY = window.scrollY;
  const sameP = render._last === r.role + '/' + page;
  document.getElementById('app').innerHTML =
    def.layout === 'console' ? consoleShell(def, page, html) : siteShell(def, page, html);
  if (sameP) window.scrollTo(0, scrollY);
  else window.scrollTo(0, 0);
  render._last = r.role + '/' + page;
  document.title = (def.nav.find(n => n.id === page)?.label || def.title) + ' · ' + def.title;
  renderOverlays();
  if (def.after) def.after(page, r.params);
  AFTER_RENDER.forEach(fn => fn(r.role, page, r.params));
}

function refresh() {
  render();
}

function renderOverlays() {
  const m = document.getElementById('modal');
  m.innerHTML = MODAL
    ? `<div class="overlay" data-a="closeModalBg"><div class="modal ${MODAL.cls || ''}" role="dialog">${MODAL.fn()}</div></div>`
    : '';
  const d = document.getElementById('drawer');
  d.innerHTML = DRAWER
    ? `<div class="drawer-ov" data-a="closeDrawer"></div><aside class="drawer">${DRAWER.fn()}</aside>`
    : '';
}

function openModal(fn, cls = '') {
  MODAL = { fn, cls };
  renderOverlays();
}
function closeModal() {
  MODAL = null;
  renderOverlays();
}
function openDrawer(fn, onClose = null) {
  DRAWER = { fn, onClose };
  renderOverlays();
}
function closeDrawer() {
  const cb = DRAWER && DRAWER.onClose;
  DRAWER = null;
  renderOverlays();
  if (typeof cb === 'function') cb();
}

A.closeModal = () => closeModal();
A.closeModalBg = (d, el, ev) => {
  if (ev.target === el) closeModal();
};
A.closeDrawer = () => {
  closeDrawer();
  refresh();
};
A.go = d => {
  MORE = false;
  go(d.h);
};
A.logout = async () => {
  if (SERVER) {
    await api('/api/logout', {});
    location.replace('/');
    return;
  }
  setSes({});
  MODAL = null;
  DRAWER = null;
  go('#/');
};
A.more = () => {
  MORE = !MORE;
  refresh();
};
A.reset = () => {
  if (confirm('Сбросить все изменения и вернуть данные на утро 10.12.2026?')) {
    resetState();
    setSes({});
    MODAL = null;
    DRAWER = null;
    go('#/');
    toast('Данные сброшены');
  }
};

function toast(text, err) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.innerHTML = (err ? ic('alert', 's') : '<span class="dot"></span>') + esc(text);
  document.getElementById('toasts').appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

const modalHead = (title, sub = '') =>
  `<div class="modal-h"><div class="grow"><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div><button class="ibtn" data-a="closeModal">${ic('x')}</button></div>`;

/* ---------- делегирование событий ---------- */
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-a]');
  if (!el) return;
  const fn = A[el.dataset.a];
  if (!fn) return;
  if (el.tagName === 'A' || el.tagName === 'BUTTON') ev.preventDefault();
  fn(el.dataset, el, ev);
});
document.addEventListener('submit', ev => {
  const f = ev.target.closest('form[data-f]');
  if (!f) return;
  ev.preventDefault();
  if (F[f.dataset.f]) F[f.dataset.f](Object.fromEntries(new FormData(f)), f);
});
document.addEventListener('input', ev => {
  const el = ev.target.closest('[data-in]');
  if (el && CH[el.dataset.in]) CH[el.dataset.in](el.value, el, ev);
});
document.addEventListener('change', ev => {
  const el = ev.target.closest('[data-ch]');
  if (el && CH[el.dataset.ch]) {
    CH[el.dataset.ch](el.type === 'checkbox' ? el.checked : el.value, el, ev);
  }
});
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') {
    if (MODAL) closeModal();
    else if (DRAWER) {
      closeDrawer();
      refresh();
    }
  }
});
window.addEventListener('hashchange', () => {
  MORE = false;
  render();
});

/* ---------- оболочки ---------- */
function navLink(def, n, page) {
  const ct = n.count ? n.count() : '';
  return `<a href="#/${def.role}/${n.id}" class="${n.id === page ? 'on' : ''}">${ic(n.icon)}${esc(n.label)}${ct ? `<span class="ct ${n.hot ? 'o' : ''}">${esc(ct)}</span>` : ''}</a>`;
}

function consoleShell(def, page, html) {
  const main = def.nav.filter(n => !n.grp);
  const extra = def.nav.filter(n => n.grp);
  const user = userOf(def);
  const mob = def.nav.filter(n => n.mob).slice(0, 4);
  return `<div class="console">
    <aside class="side">
      <img class="logo" src="${LOGO_W}" alt="Альянс Алтын">
      <nav class="nav">${main.map(n => navLink(def, n, page)).join('')}
        ${extra.length ? `<div class="caps grp">${esc(extra[0].grp)}</div>${extra.map(n => navLink(def, n, page)).join('')}` : ''}</nav>
      <div class="bottom">
        <div class="srv"><b><span class="dot"></span>Локальный сервер</b>ЗИФ Джеруй · сеть лагерей. Работает без интернета. Данные сохранены ${esc(nowTime())}</div>
        <div class="me" data-a="userMenu"><div class="ava">${esc(ini(user.name))}</div><div class="grow">${esc(user.name)}<br><small>${esc(user.role)}</small></div>${ic('logout', 's')}</div>
      </div>
    </aside>
    <div class="main">
      <div class="mtop"><img src="${LOGO_W}" alt=""><span class="ibtn" data-a="notifs">${ic('bell')}${unread() ? '<span class="dotn"></span>' : ''}</span><span class="ibtn" data-a="userMenu">${ic('user')}</span></div>
      ${html}
    </div>
    <nav class="bnav">${mob.map(n => `<a href="#/${def.role}/${n.id}" class="${n.id === page ? 'on' : ''}">${ic(n.icon)}${esc(n.short || n.label)}${n.count && n.count() && n.hot ? '<span class="ct"></span>' : ''}</a>`).join('')}
      <button data-a="more" class="${mob.find(n => n.id === page) ? '' : 'on'}">${ic('menu')}Ещё</button></nav>
    <div class="more-sheet ${MORE ? 'on' : ''}" data-a="more"><div class="sheet"><nav class="nav">${def.nav.map(n => navLink(def, n, page)).join('')}<a data-a="logout">${ic('logout')}${SERVER ? 'Выйти' : 'Сменить роль'}</a></nav></div></div>
  </div>`;
}

function siteShell(def, page, html) {
  const user = userOf(def);
  const mob = def.nav.filter(n => n.mob !== false).slice(0, 5);
  const logo = def.dark ? LOGO_W : LOGO_B;
  return `<div class="site">
    <header class="hdr"><div class="hdr-in">
      <a href="#/${def.role}/${def.nav[0].id}"><img class="logo" src="${logo}" alt="Альянс Алтын"></a>
      <nav class="hnav">${def.nav
        .map(n => {
          const c = n.count ? n.count() : '';
          return `<a href="#/${def.role}/${n.id}" class="${n.id === page ? 'on' : ''}">${esc(n.label)}${c ? `<span class="ct">${esc(c)}</span>` : ''}</a>`;
        })
        .join('')}</nav>
      <div class="row g8 right">
        <span class="hide-m small muted row g6"><span class="dot"></span>Сеть лагеря</span>
        <button class="ibtn" data-a="notifs" style="${def.dark ? 'background:#222;color:#fff' : ''}">${ic('bell')}${unread() ? '<span class="dotn"></span>' : ''}</button>
        <div class="uchip" data-a="userMenu"><span class="ava sm ${def.avaCls || ''}">${esc(ini(user.name))}</span><span class="nm">${esc(user.short || user.name)}</span>${ic('down', 's')}</div>
      </div>
    </div></header>
    <main class="wrap-main">${html}</main>
    <nav class="bnav">${mob.map(n => `<a href="#/${def.role}/${n.id}" class="${n.id === page ? 'on' : ''}">${ic(n.icon)}${esc(n.short || n.label)}${n.count && n.count() ? '<span class="ct"></span>' : ''}</a>`).join('')}</nav>
  </div>`;
}

function topbar(title, sub, right = '') {
  return `<div class="topbar"><div><h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</div><div class="row g8 right wrap">${right}</div></div>`;
}

const notifKey = () =>
  ({
    kom: 'kom',
    ruk: 'ruk',
    vah: 'tab:' + SES.id,
    gst: 'g:' + SES.id,
    ins: 'ins:' + SES.id,
    mas: 'mas:' + SES.id,
  })[SES.role];

const unread = () => myNotif(notifKey()).filter(n => !n.read).length;

A.notifs = () => {
  const key = notifKey();
  openDrawer(() => {
    const list = myNotif(key);
    return `<div class="modal-h"><div class="grow"><h3 style="font-size:26px;font-weight:400">Уведомления</h3><p>${list.filter(n => !n.read).length} непрочитанных</p></div><button class="ibtn" style="background:var(--surface2)" data-a="closeDrawer">${ic('x')}</button></div>
    ${list.length ? list.map(n => `<div class="li ${n.link ? 'click' : ''}" ${n.link ? `data-a="go" data-h="${esc(n.link)}"` : ''}><span class="dot ${n.read ? '' : 'o'}" style="${n.read ? 'background:var(--line);box-shadow:none' : ''}"></span><div class="grow">${esc(n.text)}<div class="xs muted">${esc(dt(n.t))}</div></div></div>`).join('') : '<div class="empty">Пока ничего нет</div>'}
    ${list.length ? '<button class="btn w" data-a="readAll">Отметить все прочитанными</button>' : ''}`;
  });
};

A.readAll = async () => {
  await act('readNotifs', {}, () => readNotifs(notifKey()));
  closeDrawer();
  refresh();
};

A.userMenu = () => {
  const def = PAGES[SES.role];
  const u = userOf(def);
  openModal(() =>
    SERVER
      ? `${modalHead(esc(u.name), esc(u.role) + ' · вход: ' + esc(ME.login))}
    <div class="col g8">
      <div class="card" style="background:var(--surface2)"><div class="row"><span class="dot"></span><div class="small">Сервер лагеря. Работает в сети Wi-Fi без интернета, данные хранятся в базе на сервере ЗИФ. Ваши действия записываются в журнал аудита.</div></div></div>
      <button class="btn w block" data-a="pwForm">${ic('key')}${SES.role === 'vah' || SES.role === 'gst' ? 'Сменить ПИН-код' : 'Сменить пароль'}</button>
      <button class="btn w block" data-a="logout">${ic('logout')}Выйти</button>
    </div>`
      : `${modalHead(esc(u.name), esc(u.role))}
    <div class="col g8">
      <div class="card" style="background:var(--surface2)"><div class="row"><span class="dot"></span><div class="small">Автономная демо-версия: данные хранятся только в этом браузере. Рабочая версия работает с сервером лагеря и входом по паролю.</div></div></div>
      <button class="btn w block" data-a="logout">${ic('swap')}Сменить роль (демо)</button>
      <button class="btn danger block" data-a="reset">${ic('history')}Сбросить демо-данные</button>
    </div>`
  );
};

const PIN_ROLE = () => SES.role === 'vah' || SES.role === 'gst';

A.pwForm = () =>
  openModal(
    () => `${modalHead(PIN_ROLE() ? 'Смена ПИН-кода' : 'Смена пароля', PIN_ROLE() ? 'Шесть цифр' : 'Не короче 10 символов, буквы и цифры')}
  <form data-f="pwSave" class="col" autocomplete="off">
    <label class="fld"><span>Текущий ${PIN_ROLE() ? 'ПИН-код' : 'пароль'}</span><input class="inp" type="password" name="old" autocomplete="current-password" required></label>
    <label class="fld"><span>Новый</span><input class="inp" type="password" name="new" autocomplete="new-password" required ${PIN_ROLE() ? 'inputmode="numeric" maxlength="6" pattern="\\d{6}"' : 'minlength="10"'}></label>
    <label class="fld"><span>Ещё раз</span><input class="inp" type="password" name="new2" autocomplete="new-password" required></label>
    <button class="btn p lg">Сохранить</button><p class="xs muted">Другие ваши входы на других устройствах будут закрыты.</p></form>`
  );

F.pwSave = async d => {
  if (d.new !== d.new2) return toast('Новые значения не совпадают', true);
  const r = await api('/api/password', { old: d.old, new: d.new });
  if (!r.ok) return toast(r.msg, true);
  ME.must_change = false;
  closeModal();
  toast('Сохранено');
};

const userOf = def => {
  const u = def.user();
  return SERVER
    ? {
        ...u,
        name: ME.display_name || u.name,
        short: (ME.display_name || u.name).split(' ').slice(0, 2).join(' '),
      }
    : u;
};

/* ---------- экран входа (автономный режим) ---------- */
const ROLE_CARDS = [
  {
    id: 'kom',
    main: true,
    ic: 'key',
    t: 'Комендант',
    p: 'Номерной фонд, пересменка по Excel, уборка, заявки и мастера, инвентарь, гости, корпуса.',
    dev: ['Компьютер', 'Телефон'],
  },
  {
    id: 'vah',
    ic: 'user',
    t: 'Вахтовик',
    p: 'Моё место и сменщик, заявка о поломке с фото, запись в спортзал и секции, бронь площадок.',
    dev: ['Телефон', 'Сайт'],
  },
  {
    id: 'gst',
    ic: 'door',
    t: 'Гость',
    p: 'Командировка или подрядчик: номер и даты брони, поломки, спортзал.',
    dev: ['Телефон'],
  },
  {
    id: 'ins',
    ic: 'sport',
    t: 'Инструктор по спорту',
    p: 'Занятия на сегодня, отметка посещения, лимит мест, расписание и площадки.',
    dev: ['Телефон', 'Планшет'],
  },
  {
    id: 'mas',
    ic: 'wrench',
    t: 'Мастер',
    p: 'Сантехник, электрик, плотник: назначенные заявки, фото, отметка «Выполнено».',
    dev: ['Телефон'],
  },
  {
    id: 'ruk',
    ic: 'chart',
    t: 'Руководитель',
    p: 'Загрузка лагерей, прогноз мест на два месяца, заявки и спорт в цифрах.',
    dev: ['Компьютер'],
  },
];

function loginView() {
  const s = stats();
  return `<div class="login"><div class="login-in">
    <div class="login-top"><img src="${LOGO_W}" alt="Альянс Алтын"><span class="ln"></span><span class="caps" style="color:#8a8a8a">Месторождение Джеруй · Таласская область</span></div>
    <h1>Вахтовые лагеря<br><span>Пионерский и 2700</span></h1>
    <p class="lead">Расселение по спискам вахты, заявки по номерам и спорт в одном месте. Работает в локальной сети лагеря, без интернета. Сейчас в лагерях живут ${s.busy} человек, свободно ${s.free} мест.</p>
    <div class="plusrow"><i class="plus"></i><i class="plus" style="opacity:.3"></i><i class="plus" style="opacity:.3"></i><i class="plus" style="opacity:.3"></i><i class="plus"></i></div>
    <div class="caps" style="color:var(--o);margin-bottom:14px">Войти как</div>
    <div class="roles">${ROLE_CARDS.map(r => `<button class="rcard ${r.main ? 'main' : ''}" data-a="pickRole" data-r="${esc(r.id)}"><span class="ic">${ic(r.ic, 'l')}</span><h3>${esc(r.t)}</h3><p>${esc(r.p)}</p><div class="dev">${r.dev.map(d => `<span>${esc(d)}</span>`).join('')}</div></button>`).join('')}</div>
    <div class="login-foot"><span class="row g8"><span class="dot"></span>Локальный сервер в сети</span><span>Данные на ${esc(isoToRu(ST.today))}</span><button class="btn ghost" data-a="reset">Сбросить демо-данные</button></div>
  </div></div>`;
}

const QUICK_VAH = ['1360', '1488', '1702', '1003'];

A.pickRole = d => {
  const r = d.r;
  if (r === 'kom') {
    setSes({ role: 'kom', id: 'kom' });
    return go('#/kom/overview');
  }
  if (r === 'ruk') {
    setSes({ role: 'ruk', id: 'ruk' });
    return go('#/ruk/dash');
  }
  if (r === 'vah') {
    return openModal(
      () => `${modalHead('Вход для вахтовика', 'Табельный номер. В рабочей версии вход по табельному номеру и ПИН-коду от коменданта.')}
    <form data-f="loginVah" class="col">
      <label class="fld"><span>Табельный номер</span><input class="inp" name="tab" value="1360" inputmode="numeric" autofocus></label>
      <div class="col g6"><span class="xs muted">Быстрый выбор</span>${QUICK_VAH.map(t => {
        const e = emp(t);
        const b = whereIs(t);
        return `<button type="button" class="li click" data-a="loginVahQ" data-t="${esc(t)}"><span class="ava sm">${esc(ini(e.name))}</span><div class="grow small">${esc(e.name)}<div class="xs muted">${esc(t)} · ${esc(e.pos)} · ${SHIFT[e.shift].toLowerCase()} · ${b ? esc(b) : 'дома'}</div></div>${ic('right', 's')}</button>`;
      }).join('')}</div>
      <button class="btn p lg">Войти</button></form>`
    );
  }
  if (r === 'gst') {
    const gs = Object.values(BASE.guests)
      .filter(g => ST.gst[g.id].st !== 'out')
      .sort((a, b) => a.in.localeCompare(b.in))
      .slice(0, 5);
    return openModal(
      () => `${modalHead('Вход для гостя', 'Номер брони из письма о командировке')}
    <form data-f="loginGst" class="col"><label class="fld"><span>Номер брони</span><input class="inp" name="id" value="Г-003"></label>
    <div class="col g6"><span class="xs muted">Ближайшие брони</span>${gs.map(g => `<button type="button" class="li click" data-a="loginGstQ" data-g="${esc(g.id)}"><span class="ava sm h">${esc(ini(g.name))}</span><div class="grow small">${esc(g.name)}<div class="xs muted">${esc(g.id)} · ${esc(g.org)} · ${ddmm(g.in)}–${ddmm(g.out)} · ${ST.gst[g.id].st === 'in' ? 'проживает' : 'ожидается'}</div></div>${ic('right', 's')}</button>`).join('')}</div>
    <button class="btn p lg">Войти</button></form>`
    );
  }
  if (r === 'ins') {
    const ins = [...new Set(BASE.sobj.map(o => o.instr))];
    return openModal(
      () =>
        `${modalHead('Инструктор по спорту', 'Выберите себя')}<div class="col g6">${ins
          .map(
            n =>
              `<button class="li click" data-a="loginIns" data-n="${esc(n)}"><span class="ava sm">${esc(ini(n))}</span><div class="grow">${esc(n)}<div class="xs muted">${BASE.sobj
                .filter(o => o.instr === n)
                .map(o => esc(o.name) + ', ' + CAMPS[o.camp])
                .join(' · ')}</div></div>${ic('right', 's')}</button>`
          )
          .join('')}</div>`
    );
  }
  if (r === 'mas') {
    return openModal(
      () =>
        `${modalHead('Мастер', 'Выберите себя')}<div class="col g6">${ST.masters.map(m => `<button class="li click" data-a="loginMas" data-m="${esc(m.id)}"><span class="ava sm dk">${esc(ini(m.name))}</span><div class="grow">${esc(m.name)}<div class="xs muted">${esc(m.spec)} · в работе ${ST.tickets.filter(t => t.master === m.id && t.st === 'work').length}</div></div>${ic('right', 's')}</button>`).join('')}</div>`
    );
  }
};

F.loginVah = d => loginVah(d.tab.trim());
A.loginVahQ = d => loginVah(d.t);
function loginVah(tab) {
  if (!emp(tab)) return toast('Табельный номер не найден', true);
  MODAL = null;
  setSes({ role: 'vah', id: tab });
  go('#/vah/home');
}
F.loginGst = d => loginGst(d.id.trim().toUpperCase().replace('G', 'Г'));
A.loginGstQ = d => loginGst(d.g);
function loginGst(id) {
  if (!guestBy(id)) return toast('Бронь не найдена', true);
  MODAL = null;
  setSes({ role: 'gst', id });
  go('#/gst/home');
}
A.loginIns = d => {
  MODAL = null;
  setSes({ role: 'ins', id: d.n });
  go('#/ins/today');
};
A.loginMas = d => {
  MODAL = null;
  setSes({ role: 'mas', id: d.m });
  go('#/mas/jobs');
};

/* ---------- общие виджеты ---------- */
function roomTile(r, opts = {}) {
  const st = roomStatus(r.id);
  const bl = bedsOf(r.id);
  const nx = nextShiftDate();
  const shifts = new Set();
  bl.forEach(b => {
    const o = ST.occ[b.id];
    const e = o && emp(o.id);
    if (e) shifts.add(e.shift);
    else {
      const a = bedAssign(b);
      const ea = emp(a.a) || emp(a.b);
      if (ea) shifts.add(ea.shift);
    }
  });
  const sh = shifts.has('Н')
    ? '<span class="sh n">Н</span>'
    : shifts.has('Д')
      ? '<span class="sh">Д</span>'
      : '';
  const bs = bl
    .map(b => {
      const o = ST.occ[b.id];
      return `<i class="bed ${st === 'rep' ? '' : !o ? 'free' : o.kind === 'G' ? 'guest' : o.out === nx ? 'out' : ''}"></i>`;
    })
    .join('');
  const ridEsc = esc(r.id);
  return `<button class="room ${st === 'rep' ? 'rep' : ''} ${st === 'clean' ? 'clean' : ''} ${opts.sel ? 'sel' : ''} ${opts.hl ? 'hl' : ''} ${opts.dim ? 'dim' : ''}" data-a="openRoom" data-r="${ridEsc}" title="${ridEsc}">
    <div class="rt"><span>${esc(r.id.split('-')[1])}</span>${st === 'rep' ? '<span style="font-size:10px">ремонт</span>' : st === 'clean' ? `<span class="row g6">${sh}<span class="cl-ic" title="Нужна уборка"></span></span>` : sh}</div><div class="beds">${bs}</div></button>`;
}

const LEGEND =
  '<div class="legend"><span><i class="lgd" style="background:var(--g3)"></i>Занято</span><span><i class="lgd" style="background:var(--surface);box-shadow:inset 0 0 0 1px var(--ga)"></i>Свободно</span><span><i class="lgd" style="background:var(--o)"></i>Выезд в пересменку</span><span><i class="lgd" style="background:var(--y)"></i>Гость</span><span><i class="lgd" style="box-shadow:inset 0 0 0 1.5px var(--y)"></i>Нужна уборка</span><span><i class="lgd" style="background:repeating-linear-gradient(135deg,#fff 0 3px,#f4b7a6 3px 6px)"></i>Ремонт</span><span><span class="sh n" style="width:16px;height:16px">Н</span>Ночная смена</span></div>';

function capBar(n, max) {
  const k = Math.min(max, 30);
  const f = Math.round((n / max) * k);
  return `<div class="cap">${Array.from({ length: k }, (_, i) => `<i class="${i < f ? '' : 'f'}"></i>`).join('')}</div>`;
}

/* Фото: сжатие перед сохранением */
function readPhoto(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => {
      const img = new Image();
      img.onload = () => {
        const s = Math.min(1, 720 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = img.width * s;
        c.height = img.height * s;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = rej;
      img.src = fr.result;
    };
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}

/* Карточка заявки (общая для коменданта, мастера, жильца) */
function ticketView(t, mode) {
  const m = t.master && masterBy(t.master);
  const rep = repeatsFor(t.room, t.cat, t.id);
  const steps = t.st === 'done' || t.st === 'rej' ? 3 : t.st === 'work' ? 2 : 1;
  const safePhotos = (t.photos || []).map(safePhotoUrl).filter(Boolean);
  return `<div class="col g16">
    <div class="row wrap g8">${tBadge(t)}<span class="badge b-n">${esc(t.cat)}</span><span class="ai">ИИ</span><span class="xs muted">категория и срочность определены по тексту</span></div>
    <div style="font-size:20px;line-height:1.35">${esc(t.text)}</div>
    ${safePhotos.length ? `<div class="row wrap g8">${safePhotos.map(p => `<img class="photo" src="${esc(p)}" alt="Фото поломки" data-a="zoomPhoto" data-src="${esc(p)}" style="cursor:zoom-in">`).join('')}</div>` : ''}
    ${rep && mode !== 'author' ? `<div class="card" style="background:var(--pend);padding:14px"><div class="row top"><span class="ai" style="background:#fff">ИИ</span><div class="small">В комнате ${esc(t.room)} это ${rep + 1}-я заявка «${esc(t.cat)}» за 30 дней. Возможно, нужна замена, а не ремонт.</div></div></div>` : ''}
    <div class="card" style="background:var(--surface2);padding:4px 16px">
      <div class="kv"><span>Комната</span><span><b>${esc(t.room)}</b> · ${CAMPS[room(t.room)?.camp] || ''}</span></div>
      <div class="kv"><span>Автор</span><span>${esc(t.byName)}</span></div>
      <div class="kv"><span>Создана</span><span>${esc(dt(t.created))}</span></div>
      <div class="kv"><span>Мастер</span><span>${m ? esc(m.name) + ', ' + esc(m.spec).toLowerCase() : '—'}</span></div>
    </div>
    <div><div class="track"><i class="${steps >= 1 ? 'on' : ''}"></i><i class="${steps >= 2 ? 'on' : ''}"></i><i class="${steps >= 3 ? 'on' : ''}"></i></div><div class="row xs muted" style="justify-content:space-between;margin-top:6px"><span>Принята</span><span>Мастер назначен</span><span>${t.st === 'rej' ? 'Отклонена' : 'Выполнено'}</span></div></div>
    <div><div class="caps muted" style="margin-bottom:10px">История</div><div class="timeline">${[
      ...t.hist,
    ]
      .reverse()
      .map(
        h =>
          `<div class="tl"><i></i><div>${esc(h.text)}<small>${esc(dt(h.t))} · ${esc(h.who)}</small></div></div>`
      )
      .join('')}</div></div>
  </div>`;
}

A.zoomPhoto = d => {
  const src = safePhotoUrl(d.src);
  if (!src) return;
  openModal(() => `${modalHead('Фото')}<img class="photo big" src="${esc(src)}" alt="">`);
};

window.__render = () => {
  render();
  liveUpdates();
  if (SERVER && ME.must_change) {
    toast('Смените выданный пароль на свой', true);
    A.pwForm();
  }
};
