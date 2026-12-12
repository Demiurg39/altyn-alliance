'use strict';
/* =====================================================================
   ИНСТРУКТОР, МАСТЕР, РУКОВОДИТЕЛЬ.
   ===================================================================== */
const I = { day: '', fday: '', open: '', q: '', mt: 'work', rk: 'all' };

/* ---------- ИНСТРУКТОР ---------- */
const myObjs = () => BASE.sobj.filter(o => o.instr === SES.id);
PAGES.ins = {
  role: 'ins',
  layout: 'site',
  title: 'Инструктор',
  dark: true,
  avaCls: '',
  user: () => ({
    name: SES.id,
    short: SES.id.split(' ')[1],
    role:
      'Инструктор · ' +
      myObjs()
        .map(o => o.name)
        .join(', '),
  }),
  nav: [
    { id: 'today', label: 'Отметка', short: 'Сегодня', icon: 'check' },
    { id: 'week', label: 'Расписание', icon: 'cal' },
    { id: 'fields', label: 'Площадки', icon: 'ball' },
    { id: 'stats', label: 'Посещаемость', icon: 'chart' },
  ],
  pages: {},
};
const PI = PAGES.ins.pages;

PI.today = () => {
  if (!I.day) I.day = ST.today;
  const objs = myObjs().map(o => o.id);
  const sess = sessionsOn(I.day).filter(s => objs.includes(s.obj));
  const days = Array.from({ length: 7 }, (_, i) => addDays(ST.today, i - 1));
  const now = nowTime();
  if (!I.open || !sess.find(s => s.key === I.open)) {
    I.open = (sess.find(s => s.end > now && I.day === ST.today) || sess[0] || {}).key || '';
  }
  const s = sess.find(x => x.key === I.open);
  return `<div class="row wrap"><div class="hero-t">Отметка посещения<br><span>${myObjs()
    .map(o => esc(o.name) + ', ' + (o.camp === 'П' ? 'Пионерский' : '2700'))
    .join(' · ')}</span></div></div>
  <div class="days">${days.map(d => `<button class="day ${d === I.day ? 'on' : ''}" data-a="iDay" data-d="${esc(d)}">${WD[wdIdx(d)]}<b>${d.slice(8)}</b></button>`).join('')}</div>
  <div class="grid split-main" style="grid-template-columns:340px minmax(0,1fr);align-items:start">
    <div class="col g8">${
      sess
        .map(x => {
          const n = regsOf(x.key).length;
          const a = (ST.att[x.key] || []).length;
          return `<button class="card p16" style="text-align:left;${x.key === I.open ? 'box-shadow:inset 0 0 0 2px var(--o)' : ''}" data-a="iOpen" data-k="${esc(x.key)}"><div class="row"><span class="num" style="font-size:22px">${x.start}–${x.end}</span><span class="right">${sessionPast(x) ? '<span class="badge b-n">Прошло</span>' : x.start <= now && x.end > now && x.date === ST.today ? '<span class="badge b-new">Идёт</span>' : ''}</span></div><div class="small" style="margin:4px 0 10px">${esc(x.name)} · ${esc(x.type)}</div>${capBar(n, x.cap)}<div class="row xs muted" style="margin-top:6px"><span>записано ${n} из ${x.cap}</span><span class="right">пришли ${a}</span></div></button>`;
        })
        .join('') || '<div class="card empty">В этот день занятий нет</div>'
    }</div>
    ${s ? insSessionView(s) : '<div></div>'}
  </div>`;
};

function insSessionView(s) {
  const regs = regsOf(s.key);
  const att = new Set(ST.att[s.key] || []);
  const wl = ST.wait[s.key] || [];
  const walk = (ST.att[s.key] || []).filter(id => !regs.some(r => r.id === id));
  const fullCap = regs.length + walk.length >= s.cap;
  const skEsc = esc(s.key);
  return `<div class="card p24"><div class="row wrap"><div><div class="caps acc">${esc(s.name)} · ${WD_FULL[wdIdx(s.date)]}, ${longDate(s.date)}</div><div class="num" style="font-size:44px;line-height:1.1;margin-top:6px">${s.start}–${s.end}</div></div>
    <div class="right row g16"><div><div class="num" style="font-size:32px">${regs.length}<span class="muted" style="font-size:16px"> / ${s.cap}</span></div><div class="xs muted">записано</div></div><div><div class="num ok-c" style="font-size:32px">${att.size}</div><div class="xs muted">пришли</div></div></div></div>
    <div class="row wrap g8" style="margin:16px 0"><button class="btn w sm" data-a="iAll" data-k="${skEsc}">Отметить всех</button><button class="btn w sm" data-a="iNone" data-k="${skEsc}">Снять отметки</button><button class="btn dk sm right${fullCap ? ' dis' : ''}" data-a="iWalk" data-k="${skEsc}" ${fullCap ? 'disabled' : ''}>${ic('plus', 's')}Пришёл без записи</button></div>
    <div class="col g6">${
      regs
        .map(r => {
          const e = emp(r.id) || guestBy(r.id);
          return `<div class="att ${att.has(r.id) ? 'on' : ''}" data-a="iMark" data-k="${skEsc}" data-id="${esc(r.id)}"><span class="box">${att.has(r.id) ? ic('check', 's') : ''}</span><div class="grow">${esc(r.name)}<div class="xs muted">${r.id.startsWith('Г-') ? 'Гость' : 'Таб. № ' + esc(r.id)}${e && e.dept ? ' · ' + esc(e.dept) : ''}${whereIs(r.id) ? ' · ' + esc(whereIs(r.id)) : ''}</div></div>${att.has(r.id) ? '<span class="badge b-done">Пришёл</span>' : ''}</div>`;
        })
        .join('') || '<div class="empty">Никто не записан</div>'
    }
    ${walk
      .map(id => {
        const e = emp(id);
        return `<div class="att on" data-a="iMark" data-k="${skEsc}" data-id="${esc(id)}"><span class="box">${ic('check', 's')}</span><div class="grow">${esc(e ? e.name : id)}<div class="xs muted">без записи</div></div></div>`;
      })
      .join('')}</div>
    ${wl.length ? `<div class="caps muted" style="margin:18px 0 8px">Лист ожидания</div>${wl.map((w, i) => `<div class="li"><span class="badge b-work">${i + 1}</span><div class="grow small">${esc(w.name)}</div></div>`).join('')}` : ''}
  </div>`;
}

A.iDay = d => {
  I.day = d.d;
  I.open = '';
  refresh();
};
A.iOpen = d => {
  I.open = d.k;
  refresh();
};
async function sAct(name, args, local, okMsg) {
  const r = await act(name, args, local);
  if (r && r.ok === false) toast(r.msg || 'Не удалось', true);
  else if (okMsg) toast(okMsg);
  refresh();
  return r;
}
A.iMark = d => {
  const on = !(ST.att[d.k] || []).includes(d.id);
  sAct('markAtt', { key: d.k, id: d.id, on }, () => markAtt(d.k, d.id, on));
};
A.iAll = d => sAct('markAttAll', { key: d.k }, () => markAttAll(d.k), 'Все отмечены');
A.iNone = d => sAct('clearAtt', { key: d.k }, () => clearAtt(d.k));
A.iWalk = d => {
  I.q = '';
  openModal(() => walkModal(d.k));
};

function walkModal(key) {
  const s = findSess(key);
  const q = I.q.trim().toLowerCase();
  const list =
    q.length >= 2
      ? Object.entries(ST.occ)
          .filter(
            ([b, o]) =>
              room(bedById(b).room)?.camp === s.camp &&
              (o.name.toLowerCase().includes(q) || o.id.toLowerCase().includes(q))
          )
          .slice(0, 12)
      : [];
  const freeLeft =
    s.cap -
    regsOf(key).length -
    (ST.att[key] || []).filter(id => !regsOf(key).some(r => r.id === id)).length;
  return `${modalHead('Пришёл без записи', `Свободных мест: ${Math.max(0, freeLeft)}`)}
  <div class="search" style="background:var(--surface2)">${ic('search', 's')}<input id="wq" placeholder="ФИО или таб. №" value="${esc(I.q)}" data-in="walkQ" data-k="${esc(key)}"></div>
  <div class="col g6">${list.map(([b, o]) => `<button class="li click" data-a="iWalkAdd" data-k="${esc(key)}" data-id="${esc(o.id)}" data-n="${esc(o.name)}"><span class="ava sm h">${esc(ini(o.name))}</span><div class="grow small" style="text-align:left">${esc(o.name)}<div class="xs muted">${esc(o.id)} · ${esc(b)}</div></div>${ic('plus', 's')}</button>`).join('') || '<div class="empty">Начните вводить ФИО</div>'}</div>`;
}

CH.walkQ = (v, el) => {
  I.q = v;
  MODAL.fn = () => walkModal(el.dataset.k);
  renderOverlays();
  const i = document.getElementById('wq');
  i.focus();
  i.setSelectionRange(v.length, v.length);
};
A.iWalkAdd = async d => {
  const r = await act('walkIn', { key: d.k, id: d.id }, () => walkIn(d.k, d.id, d.n));
  if (!r.ok) return toast(r.msg, true);
  closeModal();
  toast(`${d.n} отмечен`);
  refresh();
};

PI.week = () => {
  const objs = myObjs();
  const days = Array.from({ length: 7 }, (_, i) => addDays(ST.today, i));
  return `<div class="hero-t">Расписание на неделю</div>${objs
    .map(
      o => `<div class="card"><div class="card-h"><h3>${esc(o.name)}</h3><span class="more">${CAMPS[o.camp]} · лимит ${o.cap}</span></div>
  <div class="grid" style="grid-template-columns:repeat(7,minmax(0,1fr));gap:8px;overflow-x:auto">${days
    .map(
      d =>
        `<div style="min-width:100px"><div class="xs muted" style="margin-bottom:6px">${WD[wdIdx(d)]}, ${ddmm(d)}</div>${
          sessionsOn(d)
            .filter(s => s.obj === o.id)
            .map(s => {
              const n = regsOf(s.key).length;
              return `<button class="card p16" style="background:var(--surface2);padding:10px;margin-bottom:6px;width:100%;text-align:left" data-a="iJump" data-d="${esc(d)}" data-k="${esc(s.key)}"><div class="num small">${s.start}</div><div class="xs ${n >= s.cap ? 'bad-c' : 'muted'}">${n}/${s.cap}</div></button>`;
            })
            .join('') || '<div class="xs muted">—</div>'
        }</div>`
    )
    .join('')}</div></div>`
    )
    .join('')}`;
};
A.iJump = d => {
  I.day = d.d;
  I.open = d.k;
  go('#/ins/today');
};

PI.fields = () => {
  if (!I.fday) I.fday = ST.today;
  const sel = I.fday;
  return `<div class="hero-t">Площадки</div><div class="days">${Array.from({ length: 7 }, (_, i) =>
    addDays(ST.today, i)
  )
    .map(
      d =>
        `<button class="day ${d === sel ? 'on' : ''}" data-a="iFieldDay" data-d="${esc(d)}">${WD[wdIdx(d)]}<b>${d.slice(8)}</b></button>`
    )
    .join('')}</div>
  <div class="grid g2">${FIELDS.map(
    f =>
      `<div class="card"><div class="card-h"><h3>${esc(f.name)}</h3><span class="more">до ${f.max} человек</span></div>${timeline(f.id, sel)}${
        fieldBusy(f.id, sel)
          .map(
            x =>
              `<div class="slot ${x.kind === 'sec' ? '' : 'busy'}"><span class="tm">${x.start}–${x.end}</span><div class="info">${x.kind === 'sec' ? esc(x.title) : esc(x.byName)}<small>${x.kind === 'sec' ? esc(x.people) : `${x.people} чел. · «${esc(x.comment)}»`}</small></div></div>`
          )
          .join('') || '<div class="empty">Свободно весь день</div>'
      }</div>`
  ).join('')}</div>`;
};
A.iFieldDay = d => {
  I.fday = d.d;
  refresh();
};

PI.stats = () => {
  const objs = myObjs().map(o => o.id);
  const rows = [];
  for (let i = -7; i <= 0; i++) {
    const d = addDays(ST.today, i);
    sessionsOn(d)
      .filter(s => objs.includes(s.obj) && (sessionPast(s) || (ST.att[s.key] || []).length))
      .forEach(s => rows.push(s));
  }
  const tot = rows.reduce((a, s) => a + regsOf(s.key).length, 0);
  const came = rows.reduce((a, s) => a + (ST.att[s.key] || []).length, 0);
  return `<div class="hero-t">Посещаемость</div>
  <div class="grid g3"><div class="card kpi dark"><span class="caps">Записалось</span><div class="big">${tot}</div><div class="sub">за последние 7 дней</div></div><div class="card kpi"><span class="caps">Пришли</span><div class="big ok-c">${came}</div><div class="sub">${tot ? Math.round((came / tot) * 100) : 0}% явки</div></div><div class="card kpi yel"><span class="caps">Занятий</span><div class="big">${rows.length}</div><div class="sub">с отметкой посещения</div></div></div>
  <div class="card"><table class="tbl resp"><thead><tr><th>Дата</th><th>Время</th><th>Объект</th><th>Записано</th><th>Пришли</th><th>Явка</th></tr></thead><tbody>${
    rows
      .map(s => {
        const n = regsOf(s.key).length;
        const a = (ST.att[s.key] || []).length;
        return `<tr><td data-l="Дата">${ddmm(s.date)}</td><td data-l="Время" class="num">${s.start}</td><td data-l="Объект">${esc(s.name)}</td><td data-l="Записано">${n}/${s.cap}</td><td data-l="Пришли">${a}</td><td data-l="Явка">${n ? Math.round((a / n) * 100) : 0}%</td></tr>`;
      })
      .join('') || '<tr><td colspan="6" class="empty">Данных пока нет</td></tr>'
  }</tbody></table></div>`;
};

/* ---------- МАСТЕР ---------- */
PAGES.mas = {
  role: 'mas',
  layout: 'site',
  title: 'Мастер',
  dark: true,
  avaCls: '',
  user: () => {
    const m = masterBy(SES.id);
    return { name: m.name, short: m.name.split(' ')[1], role: m.spec };
  },
  nav: [
    {
      id: 'jobs',
      label: 'Мои заявки',
      short: 'Заявки',
      icon: 'wrench',
      count: () => ST.tickets.filter(t => t.master === SES.id && t.st === 'work').length || '',
    },
    {
      id: 'free',
      label: 'Без мастера',
      icon: 'list',
      count: () =>
        ST.tickets.filter(t => t.st === 'new' && masterBy(SES.id).cats.includes(t.cat)).length ||
        '',
    },
    { id: 'done', label: 'Выполнено', icon: 'check' },
  ],
  pages: {},
};
const PM = PAGES.mas.pages;

function jobCard(t, mode) {
  const e = emp(t.by);
  const bed = whereIs(t.by);
  const safePhotos = (t.photos || []).map(safePhotoUrl).filter(Boolean);
  const idEsc = esc(t.id);
  return `<div class="job ${t.urgent && tOpen(t) ? 'urg' : ''} ${t.st === 'done' ? 'done' : ''}">
    <div class="row"><span class="rn">${esc(t.room)}</span><div class="right col g6" style="align-items:flex-end">${tBadge(t)}<span class="xs muted">№ ${t.no} · ${esc(dt(t.created))}</span></div></div>
    <div style="font-size:18px;line-height:1.35">${esc(t.text)}</div>
    ${safePhotos.length ? `<div class="row wrap g8">${safePhotos.map(p => `<img class="photo" src="${esc(p)}" alt="Фото поломки" data-a="zoomPhoto" data-src="${esc(p)}" style="cursor:zoom-in">`).join('')}</div>` : ''}
    <div class="row wrap g8 small muted"><span class="badge b-n">${esc(t.cat)}</span>${room(t.room) ? CAMPS[room(t.room).camp] + ', корпус ' + esc(room(t.room).k) + ', ' + room(t.room).floor + ' этаж' : ''}${e ? ' · жилец ' + esc(e.name) + (bed ? '' : ' (на смене или дома)') : ''}</div>
    ${mode === 'work' ? `<div class="row g8"><button class="btn p lg grow" data-a="mDone" data-id="${idEsc}">${ic('check')}Выполнено</button><button class="btn w lg" data-a="mNote" data-id="${idEsc}">Нужна деталь</button></div>` : mode === 'free' ? `<button class="btn p lg" data-a="mTake" data-id="${idEsc}">Взять в работу</button>` : ''}
  </div>`;
}

PM.jobs = () => {
  const l = ST.tickets
    .filter(t => t.master === SES.id && t.st === 'work')
    .sort((a, b) => b.urgent - a.urgent);
  return `<div class="hero-t">Мои заявки<br><span>${pn(l.length, 'заявка', 'заявки', 'заявок')} в работе</span></div><div class="grid g2">${l.map(t => jobCard(t, 'work')).join('') || '<div class="card empty">Нет назначенных заявок</div>'}</div>`;
};
PM.free = () => {
  const m = masterBy(SES.id);
  const l = ST.tickets.filter(t => t.st === 'new' && m.cats.includes(t.cat));
  return `<div class="hero-t">Без мастера<br><span>по вашим категориям: ${esc(m.cats.join(', ').toLowerCase())}</span></div><div class="grid g2">${l.map(t => jobCard(t, 'free')).join('') || '<div class="card empty">Все заявки распределены</div>'}</div>`;
};
PM.done = () => {
  const l = ST.tickets.filter(t => t.master === SES.id && t.st === 'done');
  return `<div class="hero-t">Выполнено</div><div class="grid g2">${l.map(t => jobCard(t, 'done')).join('') || '<div class="card empty">Пока пусто</div>'}</div>`;
};
A.mDone = d =>
  openModal(
    () =>
      `${modalHead('Заявка выполнена', 'Коротко, что сделано. Жилец и комендант получат уведомление.')}<form data-f="mDone" class="col"><input type="hidden" name="id" value="${esc(d.id)}"><textarea class="ta" name="c" placeholder="Заменил картридж смесителя"></textarea><div class="chips">${['Отремонтировано', 'Заменено', 'Требуется закупка'].map(c => `<button type="button" class="chip" data-a="mQuick" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div><button class="btn p lg">Готово</button></form>`
  );
A.mQuick = (d, el) => {
  const ta = el.closest('form').querySelector('textarea');
  ta.value = d.c;
};
F.mDone = async d => {
  const r = await sAct(
    'masterDone',
    { id: d.id, c: d.c || '' },
    () => masterDone(d.id, SES.id, d.c || ''),
    'Заявка закрыта'
  );
  if (r && r.ok !== false) closeModal();
};
A.mNote = d =>
  sAct('masterNote', { id: d.id }, () => masterNote(d.id, SES.id), 'Комендант уведомлён');
A.mTake = d => sAct('masterTake', { id: d.id }, () => masterTake(d.id, SES.id), 'Заявка ваша');

/* ---------- РУКОВОДИТЕЛЬ ---------- */
PAGES.ruk = {
  role: 'ruk',
  layout: 'console',
  title: 'Руководитель',
  user: () => ({ name: 'Руководитель лагерей', role: 'Администрация рудника' }),
  nav: [
    { id: 'dash', label: 'Сводка', icon: 'grid', mob: 1 },
    { id: 'forecast', label: 'Прогноз мест', short: 'Прогноз', icon: 'chart', mob: 1 },
    { id: 'cleaning', label: 'Уборка', icon: 'broom' },
    { id: 'service', label: 'Заявки и сервис', short: 'Заявки', icon: 'wrench', mob: 1 },
    { id: 'sportan', label: 'Спорт', icon: 'sport', mob: 1 },
  ],
  pages: {},
};
const PR = PAGES.ruk.pages;

function hbars(items, color = 'var(--y)') {
  const mx = Math.max(...items.map(i => i.v), 1);
  return `<div class="col g8">${items.map(i => `<div><div class="row small"><span>${esc(i.l)}</span><span class="right num">${esc(i.t ?? i.v)}</span></div><div class="bar" style="height:8px;margin-top:4px"><i style="width:${(i.v / mx) * 100}%;background:${i.c || color}"></i></div></div>`).join('')}</div>`;
}

function closeHours() {
  const d = ST.tickets.filter(t => t.st === 'done');
  if (!d.length) return 0;
  const h = d
    .map(t => {
      const a = t.hist[0].t;
      const b = t.hist[t.hist.length - 1].t;
      return (new Date(b.replace(' ', 'T')) - new Date(a.replace(' ', 'T'))) / 36e5;
    })
    .filter(x => x >= 0);
  return h.length ? Math.round(h.reduce((s, x) => s + x, 0) / h.length) : 0;
}

PR.dash = () => {
  const sP = stats(r => r.camp === 'П');
  const sL = stats(r => r.camp === 'Л');
  const s = stats();
  const fc = forecast();
  const worst = fc.reduce((m, f) => (f.none > (m?.none || 0) ? f : m), null);
  const open = openT();
  const cats = TICKET_CATS.map(c => ({
    l: c,
    v: ST.tickets.filter(t => t.cat === c).length,
  })).filter(x => x.v);
  const ks = korpuses().map(k => {
    const st = stats(r => r.k === k);
    return {
      l: `${k} · ${korpusInfo(k)}`,
      v: st.pct,
      t: `${st.busy}/${st.total}`,
      c: st.pct > 92 ? 'var(--o)' : 'var(--y)',
    };
  });
  let regs = 0;
  let att = 0;
  Object.entries(ST.att).forEach(([k, a]) => {
    regs += regsOf(k).length;
    att += a.length;
  });
  return (
    topbar(
      'Сводка',
      `Оба лагеря · ${WD_FULL[wdIdx(ST.today)]}, ${longDate(ST.today)}`,
      '<span class="small muted row g6"><span class="dot"></span>данные с сервера лагеря</span>'
    ) +
    `<div class="page">
    <div class="card grad p24"><div class="row wrap g16"><div><div class="caps">Проживает сейчас</div><div class="num" style="font-size:72px;line-height:1">${s.busy}</div><div class="small muted">из ${s.total} мест · загрузка ${s.pct}%</div></div>
      <div class="right grid g3" style="min-width:min(520px,100%)"><div><div class="caps">Пионерский</div><div class="num" style="font-size:36px">${sP.busy}<span style="font-size:16px"> / ${sP.total}</span></div></div><div><div class="caps">Лагерь 2700</div><div class="num" style="font-size:36px">${sL.busy}<span style="font-size:16px"> / ${sL.total}</span></div></div><div><div class="caps">Гостей</div><div class="num" style="font-size:36px">${s.guests}</div></div></div></div></div>
    <div class="grid g4">
      <div class="card kpi"><span class="caps">Открытые заявки</span><div class="big">${open.length}</div><div class="sub">срочных ${open.filter(t => t.urgent).length} · без мастера ${open.filter(t => t.st === 'new').length}</div></div>
      <div class="card kpi"><span class="caps">Среднее время закрытия</span><div class="big">${closeHours()}<small> ч</small></div><div class="sub">по выполненным заявкам</div></div>
      <div class="card kpi"><span class="caps">Явка на спорт</span><div class="big">${regs ? Math.round((att / regs) * 100) : 0}<small>%</small></div><div class="sub">отмечено инструкторами</div></div>
      <div class="card kpi" style="${worst ? 'box-shadow:inset 0 0 0 2px var(--av)' : ''}"><span class="caps">Риск нехватки мест</span><div class="big ${worst ? 'bad-c' : ''}">${worst ? worst.none : 0}</div><div class="sub">${worst ? `пик ${ddmm(worst.date)}, нужно решение` : 'на два месяца мест хватает'}</div></div>
    </div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><div class="card-h"><h3>Загрузка корпусов</h3></div>${hbars(ks)}</div>
      <div class="card"><div class="card-h"><h3>Заявки по категориям</h3><span class="more">за всё время</span></div>${hbars(cats, 'var(--o)')}</div>
    </div>
    <div class="card"><div class="card-h"><h3>Свободные места по пересменкам</h3><span class="more" data-a="go" data-h="#/ruk/forecast">Подробно ${ic('arrow', 's')}</span></div>${fcChart(fc)}</div>
  </div>`
  );
};

function fcChart(fc) {
  if (!fc.length) return '<div class="empty">Нет будущих списков</div>';
  const W = 900;
  const H = 220;
  const pad = 30;
  const bw = (W - pad * 2) / fc.length;
  const mx = Math.max(...fc.map(f => f.freeП + f.freeЛ), 10);
  const y = v => H - pad - (v / mx) * (H - pad * 2);
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">
    ${[0, 0.5, 1].map(t => `<line x1="${pad}" x2="${W - pad}" y1="${y(mx * t)}" y2="${y(mx * t)}" stroke="var(--line)"/><text x="${pad - 6}" y="${y(mx * t) + 4}" fill="var(--muted)" font-size="11" text-anchor="end">${Math.round(mx * t)}</text>`).join('')}
    ${fc
      .map((f, i) => {
        const x = pad + i * bw + bw * 0.18;
        const w = bw * 0.64;
        return `<rect x="${x}" y="${y(f.freeП)}" width="${w}" height="${H - pad - y(f.freeП)}" rx="4" fill="var(--y)"/><rect x="${x}" y="${y(f.freeП + f.freeЛ)}" width="${w}" height="${y(f.freeП) - y(f.freeП + f.freeЛ)}" rx="4" fill="var(--ga)"/>${f.none ? `<circle cx="${x + w / 2}" cy="${y(f.freeП + f.freeЛ) - 12}" r="9" fill="var(--av)"/><text x="${x + w / 2}" y="${y(f.freeП + f.freeЛ) - 8}" fill="#fff" font-size="10" text-anchor="middle">${f.none}</text>` : ''}<text x="${x + w / 2}" y="${H - 10}" fill="var(--muted)" font-size="11" text-anchor="middle">${ddmm(f.date)}</text>`;
      })
      .join('')}
  </svg><div class="legend"><span><i class="lgd" style="background:var(--y)"></i>Пионерский</span><span><i class="lgd" style="background:var(--ga)"></i>Лагерь 2700</span><span><i class="lgd" style="background:var(--av);border-radius:50%;width:10px;height:10px"></i>Без места</span></div>`;
}

PR.forecast = () => {
  const fc = forecast();
  return (
    topbar(
      'Прогноз мест',
      'Система проводит все загруженные пересменки по правилам и показывает, где не хватит кроватей'
    ) +
    `<div class="page"><div class="card">${fcChart(fc)}</div>
  <div class="card pad0"><div class="tbl-wrap"><table class="tbl resp"><thead><tr><th>Пересменка</th><th>Заезд</th><th>Выезд</th><th>Новые сотрудники</th><th>Свободно П</th><th>Свободно 2700</th><th>Без места</th></tr></thead><tbody>
  ${fc.map(f => `<tr><td data-l="Дата"><b>${isoToRu(f.date)}</b> <span class="xs muted">${WD[wdIdx(f.date)]}</span></td><td data-l="Заезд">${f.arr}</td><td data-l="Выезд">${f.dep}</td><td data-l="Новые">${f.news}</td><td data-l="Свободно П">${f.freeП}</td><td data-l="Свободно 2700">${f.freeЛ}</td><td data-l="Без места">${f.none ? `<span class="badge b-urg">${f.none}</span>` : '<span class="badge b-done">0</span>'}</td></tr>`).join('')}
  </tbody></table></div></div>
  <div class="card"><div class="card-h"><span class="ai">ИИ</span><h4>Вывод</h4></div><div class="small">${
    fc.some(f => f.none)
      ? `Нехватка ожидается ${fc
          .filter(f => f.none)
          .map(f => ddmm(f.date))
          .join(
            ', '
          )}. Чаще всего не хватает мест в комнатах нужной смены. Решения: вернуть в работу комнаты после ремонта, ввести новый блок через раздел «Корпуса и комнаты» или перераспределить комнаты между сменами.`
      : `На горизонте ${fc.length} пересменок мест хватает. Минимальный запас: ${Math.min(...fc.map(f => f.freeП))} в Пионерском и ${Math.min(...fc.map(f => f.freeЛ))} в Лагере 2700. Новые сотрудники (${fc.reduce((s, f) => s + f.news, 0)} человек) постепенно занимают свободные кровати.`
  }</div></div></div>`
  );
};

PR.cleaning = () => cleaningPage(true);

PR.service = () => {
  const byM = ST.masters.map(m => ({
    l: `${m.name} · ${m.spec}`,
    v: ST.tickets.filter(t => t.master === m.id).length,
    t: `${ST.tickets.filter(t => t.master === m.id && t.st === 'done').length} из ${ST.tickets.filter(t => t.master === m.id).length}`,
  }));
  const rep = {};
  ST.tickets.forEach(t => {
    const k = t.room + '|' + t.cat;
    rep[k] = (rep[k] || 0) + 1;
  });
  const hot = Object.entries(rep)
    .filter(([, v]) => v > 1)
    .sort((a, b) => b[1] - a[1]);
  return (
    topbar('Заявки и сервис', `Всего ${ST.tickets.length} · открыто ${openT().length}`) +
    `<div class="page"><div class="grid g3">${['new', 'work', 'done'].map(s => `<div class="card kpi"><span class="caps">${T_ST[s]}</span><div class="big">${ST.tickets.filter(t => t.st === s).length}</div></div>`).join('')}</div>
  <div class="grid g2" style="align-items:start"><div class="card"><div class="card-h"><h3>Нагрузка мастеров</h3></div>${hbars(byM)}</div>
  <div class="card"><div class="card-h"><span class="ai">ИИ</span><h3>Повторные поломки</h3></div>${
    hot
      .map(([k, v]) => {
        const [r, c] = k.split('|');
        return `<div class="li"><span class="rm">${esc(r)}</span><div class="grow small">${esc(c)}<div class="xs muted">${v} заявки: стоит заменить, а не чинить</div></div></div>`;
      })
      .join('') || '<div class="empty">Повторов нет</div>'
  }</div></div>
  <div class="card">${ST.tickets
    .slice(0, 20)
    .map(
      t =>
        `<div class="li"><span class="rm">${esc(t.room)}</span><div class="grow small">${esc(t.text)}<div class="xs muted">${esc(t.cat)} · ${esc(dt(t.created))}</div></div>${tBadge(t)}</div>`
    )
    .join('')}</div></div>`
  );
};

PR.sportan = () => sportOverview('ruk');
