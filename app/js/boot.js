'use strict';
/* =====================================================================
   Загрузка приложения.
   С сервером лагеря: вход по паролю, данные из базы, права проверяет сервер.
   Без сервера (файл открыт с диска): автономная демо-версия на data.js.
   ===================================================================== */
(function initBoot() {
  const V = '12';
  const SCRIPTS = [
    'js/core.js',
    'js/ui.js',
    'js/kom.js',
    'js/people.js',
    'js/staff.js',
    'js/assistant.js',
    'js/extra.js',
  ];

  const loadScript = src =>
    new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src + '?v=' + V;
      s.onload = res;
      s.onerror = rej;
      document.body.appendChild(s);
    });

  const start = async list => {
    for (const s of list) await loadScript(s);
    if (window.__render) window.__render();
  };

  const esc = s =>
    String(s ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );

  const post = (url, body) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Camp': '1' },
      body: JSON.stringify(body || {}),
    }).then(r => r.json().catch(() => ({ ok: false, msg: 'Сервер недоступен' })));

  async function main() {
    if (location.protocol === 'file:') return start(['data.js', ...SCRIPTS]);
    let r;
    try {
      r = await fetch('/api/bootstrap', { headers: { 'X-Camp': '1' } });
    } catch {
      return start(['data.js', ...SCRIPTS]);
    }
    if (r.status === 404) return start(['data.js', ...SCRIPTS]);
    if (r.status === 401) return loginPage();
    const b = await r.json();
    window.SRC = b.src;
    window.ST0 = b.st;
    window.ME = b.me;
    window.SRV = { version: b.version, demo: b.demo, ai: b.ai };
    window.SRV_CLOCK = b.clock ? { ...b.clock, syncedAt: Date.now() } : null;
    start(SCRIPTS);
  }

  /* ---------- экран входа ---------- */
  const ROLES = [
    {
      id: 'kom',
      t: 'Комендант',
      p: 'Номерной фонд, пересменка, уборка, заявки и мастера, документы жильцов.',
      l: 'Логин',
      ph: 'komendant',
      pw: 'Пароль',
    },
    {
      id: 'vah',
      t: 'Вахтовик',
      p: 'Моё место и сменщик, заявки с фото, спорт, мои документы.',
      l: 'Табельный номер',
      ph: '1360',
      pw: 'ПИН-код от коменданта',
      num: 1,
    },
    {
      id: 'gst',
      t: 'Гость',
      p: 'Номер и даты брони, поломки, спортзал.',
      l: 'Номер брони',
      ph: 'Г-003',
      pw: 'ПИН-код из письма о брони',
    },
    {
      id: 'ins',
      t: 'Инструктор',
      p: 'Занятия на сегодня, отметка посещения.',
      l: 'Логин',
      ph: 'ins.фамилия',
      pw: 'Пароль',
    },
    {
      id: 'mas',
      t: 'Мастер',
      p: 'Назначенные заявки, отметка «Выполнено».',
      l: 'Логин',
      ph: 'mas.фамилия',
      pw: 'Пароль',
    },
    {
      id: 'ruk',
      t: 'Руководитель',
      p: 'Загрузка лагерей, прогноз, аудит действий, учётные записи.',
      l: 'Логин',
      ph: 'rukovoditel',
      pw: 'Пароль',
    },
  ];
  const IC = '<svg class="i s" viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>';
  let pub = {};
  let sel = null;
  let busy = false;
  let err = '';

  async function loginPage() {
    try {
      pub = await (await fetch('/api/public')).json();
    } catch {
      pub = {};
    }
    draw();
  }

  function draw() {
    const R = ROLES.find(r => r.id === sel);
    document.getElementById('app').innerHTML = `<div class="login"><div class="login-in">
      <div class="login-top"><img src="assets/logo-color-white.svg" alt="Альянс Алтын"><span class="ln"></span><span class="caps" style="color:#8a8a8a">Месторождение Джеруй · Таласская область</span></div>
      <h1>Вахтовые лагеря<br><span>Пионерский и 2700</span></h1>
      <p class="lead">Расселение по спискам вахты, заявки по номерам и спорт в одном месте. Работает в локальной сети лагеря, без интернета.${pub.busy ? ` Сейчас в лагерях живут ${pub.busy} человек, свободно ${pub.free} мест.` : ''}</p>
      ${
        R
          ? `<div class="login-form"><button class="btn ghost" data-b="back">← Другая роль</button>
        <h2>${esc(R.t)}</h2>
        <form id="lf" class="col" autocomplete="on">
          <label class="fld"><span>${esc(R.l)}</span><input class="inp" name="login" placeholder="${esc(R.ph)}" autocomplete="username" ${R.num ? 'inputmode="numeric"' : ''} required autofocus></label>
          <label class="fld"><span>${esc(R.pw)}</span><input class="inp" name="password" type="password" autocomplete="current-password" ${R.id === 'vah' || R.id === 'gst' ? 'inputmode="numeric" maxlength="6"' : ''} required></label>
          ${err ? `<div class="err-line">${esc(err)}</div>` : ''}
          <button class="btn p lg" ${busy ? 'disabled' : ''}>${busy ? 'Проверяем…' : 'Войти'}</button>
          <p class="xs muted">${R.id === 'vah' || R.id === 'gst' ? 'ПИН-код выдаёт комендант при заселении. Забыли — обратитесь к коменданту.' : 'Забыли пароль — обратитесь к руководителю, он выдаст новый.'} После 5 неверных попыток вход блокируется на 10 минут.</p>
          ${pub.demo ? '<button type="button" class="btn w" data-b="demo">Демо: войти без пароля</button>' : ''}
        </form></div>`
          : `<div class="caps" style="color:var(--o);margin-bottom:14px">Войти как</div>
      <div class="roles">${ROLES.map(r => `<button class="rcard ${r.id === 'kom' ? 'main' : ''}" data-b="role" data-r="${esc(r.id)}"><h3>${esc(r.t)}</h3><p>${esc(r.p)}</p>${IC}</button>`).join('')}</div>`
      }
      <div class="login-foot"><span class="row g8"><span class="dot"></span>Сервер лагеря в сети</span>${pub.today ? `<span>Данные на ${esc(pub.today.split('-').reverse().join('.'))}</span>` : ''}${pub.demo ? '<span>Демо-режим</span>' : ''}</div>
    </div></div>`;

    const f = document.getElementById('lf');
    if (f) {
      f.addEventListener('submit', async ev => {
        ev.preventDefault();
        if (busy) return;
        const d = Object.fromEntries(new FormData(f));
        busy = true;
        err = '';
        draw();
        const r = await post('/api/login', { login: d.login.trim(), password: d.password });
        busy = false;
        if (r.ok) return location.replace('/');
        err = r.msg || 'Не удалось войти';
        draw();
        const inp = document.querySelector('#lf [name=login]');
        if (inp) inp.value = d.login;
      });
    }
  }

  document.addEventListener('click', async ev => {
    const el = ev.target.closest('[data-b]');
    if (!el) return;
    if (el.dataset.b === 'role') {
      sel = el.dataset.r;
      err = '';
      draw();
    }
    if (el.dataset.b === 'back') {
      sel = null;
      err = '';
      draw();
    }
    if (el.dataset.b === 'demo') {
      const as = {
        kom: 'kom',
        ruk: 'ruk',
        vah: 'vah.1360',
        gst: 'gst.Г-003',
        ins: 'ins',
        mas: 'mas',
      }[sel];
      const r = await post('/api/demo-login', { as });
      if (r.ok) location.replace('/');
      else {
        err = r.msg;
        draw();
      }
    }
  });

  main();
})();
