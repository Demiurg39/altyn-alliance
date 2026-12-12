'use strict';
/* =====================================================================
   КОМЕНДАНТ — рабочее место (десктоп + телефон).
   Обзор, номерной фонд, пересменка, уборка и экспорт Excel,
   заявки, жильцы, гости, инвентарь, спорт, корпуса, мастера, журнал.
   ===================================================================== */
const K = {
  camp: 'П',
  korpus: 'П2',
  filter: 'all',
  q: '',
  tf: 'all',
  tcamp: 'all',
  plan: null,
  planDate: '',
  ov: {},
  upl: null,
  uplFile: null,
  pq: '',
  pcamp: 'all',
  pst: 'all',
  gtab: 'in',
  invQ: '',
  selRoom: '',
  sdayByRole: {},
  lastTicketParam: '',
  lastPeopleParam: '',
  cl: {
    mode: 'shift',
    date: '',
    camp: 'all',
    korpus: '',
    scope: 'all',
    windowStart: '',
    selected: {},
  },
};
const WHO = 'Комендант';
const campF = () => (K.camp === 'all' ? () => true : r => r.camp === K.camp);
const openT = () => ST.tickets.filter(t => tOpen(t));

PAGES.kom = {
  role: 'kom',
  layout: 'console',
  title: 'Комендант',
  user: () => ({ name: 'Жумабекова Тамара', role: 'Комендант · отдел комендантов' }),
  nav: [
    { id: 'overview', label: 'Обзор', icon: 'grid', mob: 1 },
    { id: 'fund', label: 'Номерной фонд', short: 'Фонд', icon: 'building', mob: 1 },
    {
      id: 'shift',
      label: 'Пересменка',
      icon: 'bus',
      mob: 1,
      hot: 1,
      count: () => (nextShiftDate() ? ddmm(nextShiftDate()) : ''),
    },
    {
      id: 'cleaning',
      label: 'Уборка',
      icon: 'broom',
      mob: 1,
      count: () => stats().clean || '',
    },
    {
      id: 'tickets',
      label: 'Заявки',
      icon: 'wrench',
      hot: 1,
      count: () => ST.tickets.filter(t => t.st === 'new').length || '',
    },
    {
      id: 'people',
      label: 'Жильцы',
      icon: 'users',
      count: () => (ST.noBed.length ? '!' + ST.noBed.length : ''),
      hot: 1,
    },
    {
      id: 'guests',
      label: 'Гости',
      icon: 'door',
      count: () => Object.values(ST.gst).filter(g => g.st === 'in').length || '',
    },
    { id: 'inventory', label: 'Инвентарь', icon: 'box' },
    { id: 'sport', label: 'Спорт', icon: 'sport' },
    { id: 'korpus', label: 'Корпуса и комнаты', icon: 'layers', grp: 'Настройки' },
    { id: 'masters', label: 'Мастера', icon: 'user', grp: 'Настройки' },
    { id: 'log', label: 'Журнал действий', icon: 'history', grp: 'Настройки' },
  ],
  pages: {},
};

const P = PAGES.kom.pages;
const campSeg = (actName = 'setCamp', val = K.camp) =>
  `<div class="seg">${[
    ['all', 'Оба лагеря'],
    ['П', 'Пионерский · 1800'],
    ['Л', 'Лагерь 2700'],
  ]
    .map(
      ([v, l]) =>
        `<button class="${val === v ? 'on' : ''}" data-a="${esc(actName)}" data-v="${esc(v)}">${esc(l)}</button>`
    )
    .join('')}</div>`;

A.setCamp = d => {
  K.camp = d.v;
  const ks = korpuses().filter(
    k => K.camp === 'all' || room(rooms().find(r => r.k === k).id).camp === K.camp
  );
  if (!ks.includes(K.korpus)) K.korpus = ks[0];
  refresh();
};

async function doAct(name, args, local, okMsg) {
  const r = await act(name, args, local);
  if (r && r.ok === false) {
    toast(r.msg || 'Не удалось', true);
    refresh();
    return null;
  }
  if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
  if (DRAWER) renderOverlays();
  refresh();
  return r || { ok: true };
}

const notifBtn = () =>
  `<button class="ibtn hide-m" data-a="notifs">${ic('bell')}${unread() ? '<span class="dotn"></span>' : ''}</button>`;

function cleaningExportHref(params) {
  const qs = new URLSearchParams();
  if (params.date) qs.set('date', params.date);
  if (params.days && params.days > 1) qs.set('days', String(params.days));
  if (params.camp && params.camp !== 'all') qs.set('camp', params.camp);
  if (params.korpus) qs.set('korpus', params.korpus);
  if (params.scope && params.scope !== 'all') qs.set('scope', params.scope);
  if (params.windowStart) qs.set('window_start', params.windowStart);
  return '/api/cleaning/export.xlsx?' + qs.toString();
}

/* ---------- ОБЗОР ---------- */
P.overview = () => {
  const s = stats(campF());
  const nx = nextShiftDate();
  const L = allLists()[nx];
  const tn = openT();
  const urg = tn.filter(t => t.urgent).length;
  const plan = nx ? getPlan(nx) : null;
  const pc = plan ? planCounts(plan) : null;
  const sessToday = sessionsOn(ST.today, K.camp === 'all' ? '' : K.camp);
  const clNext = buildCleaningSchedule({
    date: nx || ST.today,
    camp: K.camp,
  });

  return (
    topbar(
      'Обзор',
      `${WD_FULL[wdIdx(ST.today)]}, ${longDate(ST.today)} ${ST.today.slice(0, 4)}${nx ? ` · до пересменки ${pn(daysBetween(ST.today, nx), 'день', 'дня', 'дней')}` : ''}`,
      `${campSeg()}<div class="search hide-m" style="width:240px">${ic('search', 's')}<input placeholder="ФИО, таб. № или комната" data-in="gsearch" id="gs"></div>${notifBtn()}<button class="btn p" data-a="go" data-h="#/kom/shift">${ic('upload')}<span class="hide-m">Загрузить список вахты</span></button>`
    ) +
    `<div class="page">
    <div id="gsr"></div>
    <div class="grid g5">
      <div class="card kpi dark"><span class="caps">Занято мест</span><div class="big">${s.busy} <small>из ${s.total}</small></div><div class="bar" style="margin-top:auto"><i style="width:${s.pct}%;background:var(--y)"></i></div><div class="sub">${s.pct}% загрузки · гостей ${s.guests}</div></div>
      <div class="card kpi"><span class="caps">Свободно сейчас</span><div class="big">${s.free}</div><div class="sub">кроватей, без учёта ремонта</div></div>
      <div class="card kpi yel"><span class="caps">Выезд ${ddmm(nx)}</span><div class="big">${s.out}</div><div class="sub">освободят кровати для сменщиков</div></div>
      <div class="card kpi" data-a="go" data-h="#/kom/tickets" style="cursor:pointer"><span class="caps">Открытые заявки</span><div class="big">${tn.length}</div><div class="sub">${urg ? `<span class="badge b-urg">${urg} срочн.</span>` : ''}новых ${tn.filter(t => t.st === 'new').length}</div></div>
      <div class="card kpi" data-a="go" data-h="#/kom/cleaning" style="cursor:pointer"><span class="caps">Ремонт · уборка</span><div class="big"><span class="bad-c">${s.rep}</span> <small>·</small> ${s.clean}</div><div class="sub">${
        rooms()
          .filter(r => roomStatus(r.id) === 'rep' && campF()(r))
          .map(r => esc(r.id))
          .join(', ') || 'нет комнат на ремонте'
      }</div></div>
    </div>
    <div class="grid split-main" style="grid-template-columns:minmax(0,1fr) 400px;align-items:start">
      <div class="card">${fundBlock(true)}</div>
      <div class="col g16">
        ${
          nx
            ? `<div class="card dark">
          <div class="card-h"><h3>Пересменка ${ddmm(nx)}</h3><span class="more" style="color:var(--ga)">${WD_FULL[wdIdx(nx)]}</span></div>
          <div class="row g16" style="margin-bottom:16px"><div><div class="num" style="font-size:30px;color:var(--y)">${L.arr.length}</div><div class="xs muted">заезд</div></div><div><div class="num" style="font-size:30px">${L.dep.length}</div><div class="xs muted">выезд</div></div><div><div class="num" style="font-size:30px;color:var(--o)">${pc.newc + pc.none}</div><div class="xs muted">требуют решения</div></div></div>
          <div class="col g8 small">
            <div class="row top"><span class="dot"></span><div>Список загружен<div class="xs muted">${esc(L.src)}</div></div></div>
            <div class="row top"><span class="dot"></span><div>${pc.own} на закреплённые кровати<div class="xs muted">сменщики меняются местами</div></div></div>
            ${
              pc.newc
                ? `<div class="row top"><span class="dot o"></span><div>${pc.newc} новым подобрано место по правилам<div class="xs muted">${plan.arr
                    .filter(a => a.type === 'new' || a.type === 'moved' || a.type === 'pair')
                    .slice(0, 3)
                    .map(a => `${esc(a.r.name)} → ${esc(a.bed)}`)
                    .join(', ')}</div></div></div>`
                : ''
            }
            ${pc.none ? `<div class="row top"><span class="dot o" style="background:var(--av)"></span><div>${pc.none} без места<div class="xs muted">комендант решает вручную</div></div></div>` : ''}
          </div>
          <div class="row g8" style="margin-top:16px">
            <button class="btn p grow" data-a="go" data-h="#/kom/shift">Открыть пересменку</button>
            <button class="btn w" style="background:#262626;color:#fff" data-a="go" data-h="#/kom/cleaning" title="Список комнат на уборку">${ic('broom', 's')}Уборка</button>
          </div>
        </div>`
            : '<div class="card dark"><h3 style="font-weight:500">Пересменок не запланировано</h3><p class="muted small" style="margin-top:6px">Загрузите новый список от отдела кадров.</p></div>'
        }
        <div class="card">
          <div class="card-h"><h3>Уборка · ${ddmm(clNext.summary.date)}</h3><span class="more" data-a="go" data-h="#/kom/cleaning">Раздел ${ic('arrow', 's')}</span></div>
          <div class="row g16" style="margin-bottom:12px">
            <div><div class="num" style="font-size:26px">${clNext.summary.totalRooms}</div><div class="xs muted">комнат</div></div>
            <div><div class="num" style="font-size:26px;color:var(--o)">${clNext.summary.urgentRooms}</div><div class="xs muted">окно 1 час</div></div>
            <div><div class="num" style="font-size:26px">${clNext.summary.totalLinenSets}</div><div class="xs muted">белья</div></div>
          </div>
          ${SERVER ? `<a class="btn p sm block" href="${esc(cleaningExportHref(clNext.params))}">${ic('download', 's')}Скачать Excel для уборщиц (.xlsx)</a>` : `<button class="btn p sm block" data-a="go" data-h="#/kom/cleaning">${ic('broom', 's')}Открыть список уборки</button>`}
        </div>
        <div class="card"><div class="card-h"><h3>Заявки</h3><span class="more" data-a="go" data-h="#/kom/tickets">Все ${ic('arrow', 's')}</span></div>
          ${tn.slice(0, 5).map(ticketRow).join('') || '<div class="empty">Открытых заявок нет</div>'}</div>
        <div class="card" style="background:var(--pend)"><div class="card-h" style="margin-bottom:8px"><span class="ai" style="background:#fff">ИИ</span><h4>Сводка на сегодня</h4></div><div class="small" style="line-height:1.6">${aiSummary(s, tn, nx, pc, sessToday)}</div></div>
      </div>
    </div></div>`
  );
};

function aiSummary(s, tn, nx, pc, sess) {
  const parts = [];
  const urg = tn.filter(t => t.urgent && t.st === 'new');
  if (urg.length) {
    parts.push(
      `Срочно: ${urg.map(t => `${esc(t.room)} (${esc(t.cat.toLowerCase())})`).join(', ')}. Нужно назначить мастера.`
    );
  }
  const noM = tn.filter(t => t.st === 'new').length;
  if (noM) parts.push(`${pn(noM, 'заявка ждёт', 'заявки ждут', 'заявок ждут')} мастера.`);
  if (nx) {
    parts.push(
      `${ddmm(nx)} заезжает ${pc.total}, на свои кровати встанут ${pc.own}${pc.none ? `, ${pc.none} без места: нужно решение` : ', мест хватает'}.`
    );
  }
  if (s.clean)
    parts.push(
      `${pn(s.clean, 'комната ждёт', 'комнаты ждут', 'комнат ждут')} уборки после выезда.`
    );
  const full = sess.filter(x => regsOf(x.key).length >= x.cap);
  if (full.length) {
    parts.push(
      `Спорт: заполнены ${full.map(x => esc(x.name.toLowerCase()) + ' ' + x.start).join(', ')}.`
    );
  }
  return parts.join(' ');
}

function ticketRow(t) {
  return `<div class="li click" data-a="openTicket" data-id="${esc(t.id)}"><span class="rm">${esc(t.room)}</span><div class="grow small">${esc(t.text)}<div class="xs muted row g6" style="margin-top:3px"><span class="ai">ИИ</span>${esc(t.cat)} · ${esc(dt(t.created))}${repeatsFor(t.room, t.cat, t.id) ? ' · повтор' : ''}</div></div>${tBadge(t)}</div>`;
}

CH.gsearch = v => {
  const box = document.getElementById('gsr');
  if (!box) return;
  const q = v.trim().toLowerCase();
  if (q.length < 2) {
    box.innerHTML = '';
    return;
  }
  const res = searchAll(q).slice(0, 8);
  box.innerHTML = `<div class="card p16">${res.length ? res.map(x => `<div class="li click" data-a="${esc(x.a)}" ${x.data}>${x.html}</div>`).join('') : '<div class="empty">Ничего не найдено</div>'}</div>`;
};

function searchAll(q) {
  const out = [];
  rooms()
    .filter(r => r.id.toLowerCase().includes(q))
    .slice(0, 4)
    .forEach(r =>
      out.push({
        a: 'openRoom',
        data: `data-r="${esc(r.id)}"`,
        html: `<span class="rm">${esc(r.id)}</span><div class="grow small">${CAMPS[r.camp]}, ${r.floor} этаж<div class="xs muted">${bedsOf(r.id).filter(b => ST.occ[b.id]).length} из ${r.places} занято</div></div>`,
      })
    );
  const seen = new Set();
  Object.entries(ST.occ).forEach(([b, o]) => {
    if (o.name.toLowerCase().includes(q) || o.id.toLowerCase().includes(q)) {
      seen.add(o.id);
      const rid = bedById(b)?.room || '';
      out.push({
        a: 'openRoom',
        data: `data-r="${esc(rid)}"`,
        html: `<span class="ava sm">${esc(ini(o.name))}</span><div class="grow small">${esc(o.name)}<div class="xs muted">${o.kind === 'G' ? 'Гость ' + esc(o.id) : 'Таб. № ' + esc(o.id)} · ${esc(b)} · до ${ddmm(o.out)}</div></div><span class="badge b-done">в лагере</span>`,
      });
    }
  });
  Object.values(BASE.emp)
    .concat(Object.values(ST.empAdd))
    .forEach(e => {
      if (seen.has(e.tab)) return;
      if (e.name.toLowerCase().includes(q) || e.tab.includes(q)) {
        out.push({
          a: 'openPerson',
          data: `data-t="${esc(e.tab)}"`,
          html: `<span class="ava sm h">${esc(ini(e.name))}</span><div class="grow small">${esc(e.name)}<div class="xs muted">Таб. № ${esc(e.tab)} · ${esc(e.pos)}</div></div><span class="badge b-n">дома</span>`,
        });
      }
    });
  return out;
}

/* ---------- НОМЕРНОЙ ФОНД ---------- */
function fundBlock(compact) {
  const ks = korpuses().filter(k => {
    const r = rooms().find(x => x.k === k);
    return K.camp === 'all' || r.camp === K.camp;
  });
  if (!ks.includes(K.korpus)) K.korpus = ks[0];
  const rs = rooms().filter(r => r.k === K.korpus);
  const floors = [...new Set(rs.map(r => r.f ?? r.floor))].sort((a, b) => b - a);
  const nx = nextShiftDate();
  const q = K.q.trim().toLowerCase();
  const match = r => {
    const st = roomStatus(r.id);
    const bl = bedsOf(r.id);
    if (K.filter === 'free' && !(st !== 'rep' && bl.some(b => !ST.occ[b.id]))) return false;
    if (K.filter === 'clean' && st !== 'clean') return false;
    if (K.filter === 'rep' && st !== 'rep') return false;
    if (K.filter === 'out' && !bl.some(b => ST.occ[b.id]?.out === nx)) return false;
    if (K.filter === 'guest' && !bl.some(b => ST.occ[b.id]?.kind === 'G')) return false;
    return true;
  };
  const hit = r =>
    q &&
    (r.id.toLowerCase().includes(q) ||
      bedsOf(r.id).some(b => {
        const o = ST.occ[b.id];
        return o && (o.name.toLowerCase().includes(q) || o.id.includes(q));
      }));
  return `<div class="card-h"><h3>Номерной фонд</h3><div class="chips">${ks
    .map(k => {
      const st = stats(r => r.k === k);
      return `<button class="chip ${k === K.korpus ? 'on' : ''}" data-a="setKorpus" data-k="${esc(k)}">${esc(k)}<small>${st.free} св.</small></button>`;
    })
    .join('')}</div>
    ${compact ? `<span class="more" data-a="go" data-h="#/kom/fund">Открыть раздел ${ic('arrow', 's')}</span>` : ''}</div>
    <div class="row wrap" style="margin-bottom:14px">${
      compact
        ? ''
        : `<div class="chips">${[
            ['all', 'Все'],
            ['free', 'Есть места'],
            ['out', 'Выезд ' + ddmm(nx)],
            ['clean', 'Уборка'],
            ['rep', 'Ремонт'],
            ['guest', 'Гости'],
          ]
            .map(
              ([v, l]) =>
                `<button class="chip ${K.filter === v ? 'on' : ''}" data-a="setFilter" data-v="${esc(v)}">${esc(l)}</button>`
            )
            .join('')}</div>`
    }
    <span class="xs muted">${esc(korpusInfo(K.korpus))}</span></div>
    <div style="margin-bottom:12px">${LEGEND}</div>
    <div ${compact ? 'style="max-height:520px;overflow:auto;padding-right:4px"' : ''}>
    ${floors
      .map(f => {
        const fr = rs.filter(r => r.floor === f);
        const st = stats(r => r.k === K.korpus && r.floor === f);
        return `<div class="floor"><div class="floor-h"><b>${f} этаж</b>${fr.some(r => r.women) ? '<span class="ftag">Женский этаж</span>' : ''}<span>${st.busy} занято · ${st.free} свободно${st.clean ? ' · уборка ' + st.clean : ''}</span></div>
      <div class="rooms">${fr.map(r => roomTile(r, { sel: K.selRoom === r.id, hl: hit(r), dim: !match(r) || (q && !hit(r)) })).join('')}</div></div>`;
      })
      .join('')}</div>`;
}

A.setKorpus = d => {
  K.korpus = d.k;
  refresh();
};
A.setFilter = d => {
  K.filter = d.v;
  refresh();
};
CH.fundQ = v => {
  K.q = v;
  clearTimeout(CH._fq);
  CH._fq = setTimeout(() => {
    refresh();
    const i = document.getElementById('fq');
    if (i) {
      i.focus();
      i.setSelectionRange(v.length, v.length);
    }
  }, 250);
};

P.fund = () => {
  const s = stats(campF());
  return (
    topbar(
      'Номерной фонд',
      `${s.total} мест · занято ${s.busy} · свободно ${s.free} · на ремонте ${pn(s.rep, 'комната', 'комнаты', 'комнат')}`,
      `${campSeg()}<div class="search" style="width:240px">${ic('search', 's')}<input id="fq" placeholder="Найти комнату или жильца" value="${esc(K.q)}" data-in="fundQ"></div><button class="btn w" data-a="go" data-h="#/kom/cleaning">${ic('broom', 's')}Уборка · Excel</button>`
    ) +
    `<div class="page"><div class="grid g5">${korpuses()
      .filter(k => K.camp === 'all' || rooms().find(r => r.k === k).camp === K.camp)
      .map(k => {
        const st = stats(r => r.k === k);
        return `<button class="card kpi" style="min-height:0;text-align:left;${k === K.korpus ? 'box-shadow:inset 0 0 0 2px var(--k)' : ''}" data-a="setKorpus" data-k="${esc(k)}"><div class="row"><span class="caps">Корпус ${esc(k)}</span><span class="right xs muted">${st.pct}%</span></div><div class="big" style="font-size:34px">${st.free}<small> свободно из ${st.total}</small></div><div class="bar"><i style="width:${st.pct}%;background:var(--y)"></i></div><div class="xs muted">${esc(korpusInfo(k))}</div></button>`;
      })
      .join('')}</div>
    <div class="card">${fundBlock(false)}</div></div>`
  );
};

/* ---------- КАРТОЧКА КОМНАТЫ ---------- */
A.openRoom = d => {
  K.selRoom = d.r;
  openDrawer(() => roomDrawer(d.r));
  refresh();
};

function roomDrawer(id) {
  const r = room(id);
  if (!r) return '<div class="empty">Комната не найдена</div>';
  const st = roomStatus(id);
  const nx = nextShiftDate();
  const inv = inventory(id);
  const tk = ST.tickets.filter(t => t.room === id);
  const hist = ST.hist[id] || [];
  const sh = [...roomShifts(id, ST)][0];
  const idEsc = esc(id);
  return `<div class="modal-h"><div class="grow"><span class="caps acc">${CAMPS[r.camp]} · корпус ${esc(r.k)}</span><h3 style="font-size:44px;margin-top:8px" class="num">${idEsc}</h3><p>${r.floor} этаж · ${pn(r.places, 'место', 'места', 'мест')}</p></div><button class="ibtn" style="background:var(--surface2)" data-a="closeDrawer">${ic('x')}</button></div>
  <div class="chips">${st === 'rep' ? '<span class="badge b-urg">На ремонте</span>' : st === 'clean' ? '<span class="badge b-y">Нужна уборка</span>' : '<span class="badge b-done">Работает</span>'}${sh ? `<span class="badge b-work">${SHIFT[sh]} смена</span>` : ''}${r.women ? '<span class="badge b-new">Женский этаж</span>' : ''}${r.k === 'П4' ? '<span class="badge b-n">Гостевой</span>' : ''}</div>
  <div class="row wrap g8"><div class="seg" style="align-self:flex-start">${[
    ['ok', 'Работает'],
    ['clean', 'Уборка'],
    ['rep', 'Ремонт'],
  ]
    .map(
      ([v, l]) =>
        `<button class="${st === v ? 'on' : ''}" data-a="roomSt" data-r="${idEsc}" data-v="${v}">${l}</button>`
    )
    .join('')}</div>
    <div class="stepper right" title="Сколько человек может жить в комнате"><button class="ibtn" data-a="roomPlaces" data-r="${idEsc}" data-v="-1" ${r.places <= 1 ? 'disabled' : ''}>−</button><span><b>${r.places}</b> ${plural(r.places, 'место', 'места', 'мест')}</span><button class="ibtn" data-a="roomPlaces" data-r="${idEsc}" data-v="1" ${r.places >= 12 ? 'disabled' : ''}>+</button></div></div>
  ${bedsOf(id)
    .map((b, i) => {
      const o = ST.occ[b.id];
      const as = bedAssign(b);
      const allHolders = [as.a, as.b].filter(Boolean);
      const holders = allHolders.filter(t => !o || t !== o.id);
      const bidEsc = esc(b.id);
      return `<div class="bedcard"><div class="row small"><span class="muted">Кровать ${i + 1} · ${bidEsc}</span><span class="right">${o ? (o.out === nx ? `<span class="badge b-new">Выезд ${ddmm(nx)}</span>` : `<span class="xs muted">${ddmm(o.in)} – ${ddmm(o.out)}</span>`) : '<span class="badge b-out">Свободна</span>'}</span></div>
    ${o ? `<div class="person"><span class="ava">${esc(ini(o.name))}</span><div class="grow">${esc(o.name)}<small>${o.kind === 'G' ? 'Гость · ' + esc(guestBy(o.id)?.org || '') : `Таб. № ${esc(o.id)} · ${esc(emp(o.id)?.pos || '')}`}</small></div>${o.kind === 'E' ? `<button class="btn ghost sm" data-a="openPerson" data-t="${esc(o.id)}">Карточка</button>` : ''}</div>` : ''}
    ${holders
      .map(t => {
        const e = emp(t);
        return e
          ? `<div class="person"><span class="ava h sm">${esc(ini(e.name))}</span><div class="grow">${esc(e.name)}<small>${o ? 'Сменщик · дома' : 'Закреплена · сейчас дома'} · ${SHIFT[e.shift].toLowerCase()}</small></div><button class="btn ghost xs" data-a="unassignP" data-b="${bidEsc}" data-t="${esc(t)}" title="Открепить от кровати">Открепить</button></div>`
          : '';
      })
      .join('')}
    <div class="row g6 wrap">${o ? `<button class="btn w sm" data-a="moveP" data-b="${bidEsc}">${ic('swap', 's')}Переселить</button><button class="btn danger sm" data-a="evictP" data-b="${bidEsc}">Выселить</button>` : st !== 'rep' ? `<button class="btn dk sm" data-a="settleTo" data-b="${bidEsc}">${ic('plus', 's')}Заселить</button>` : ''}</div></div>`;
    })
    .join('')}
  <div><div class="caps muted" style="margin-bottom:6px">Инвентарь</div>${inv
    .map(
      it =>
        `<div class="kv"><span style="color:var(--fg)">${esc(it.name)}${it.qty > 1 ? ' × ' + it.qty : ''}</span><span><select class="sel" style="height:32px;font-size:13px;width:auto;padding:0 32px 0 10px;border-radius:10px;${it.st !== 'ok' ? 'color:var(--av)' : ''}" data-ch="invSt" data-r="${idEsc}" data-i="${esc(it.id)}">${[
          ['ok', 'В норме'],
          ['broken', 'Сломано'],
          ['repair', 'В ремонте'],
        ]
          .map(([v, l]) => `<option value="${v}" ${it.st === v ? 'selected' : ''}>${l}</option>`)
          .join('')}</select></span></div>`
    )
    .join('')}</div>
  <div><div class="row" style="margin-bottom:6px"><span class="caps muted">Заявки по комнате</span><button class="btn ghost right small" data-a="newTicketKom" data-r="${idEsc}">+ Создать</button></div>${tk.length ? tk.map(ticketRow).join('') : '<div class="small muted">Заявок не было</div>'}</div>
  <div><div class="caps muted" style="margin-bottom:6px">История проживания</div>${
    hist.length
      ? hist
          .slice(0, 8)
          .map(
            h =>
              `<div class="kv"><span style="color:var(--fg)">${esc(h.name)}</span><span class="muted">${ddmm(h.in)} – ${ddmm(h.out)}</span></div>`
          )
          .join('')
      : '<div class="small muted">Записи появятся после первых выездов</div>'
  }</div>`;
}

A.roomSt = d =>
  doAct(
    'setRoomStatus',
    { room: d.r, st: d.v },
    () => setRoomStatus(d.r, d.v, WHO),
    `${d.r}: ${{ ok: 'работает', clean: 'нужна уборка', rep: 'на ремонте' }[d.v]}`
  );
CH.invSt = (v, el) =>
  doAct(
    'setInv',
    { room: el.dataset.r, item: el.dataset.i, st: v, note: '' },
    () => setInv(el.dataset.r, el.dataset.i, v, '', WHO),
    'Инвентарь обновлён'
  );
A.evictP = d => {
  const o = ST.occ[d.b];
  if (!o || !confirm(`Выселить ${o.name} с места ${d.b}?`)) return;
  doAct('evict', { bed: d.b }, () => evict(d.b, WHO), 'Место освобождено');
};
A.unassignP = d => {
  const e = emp(d.t);
  if (!confirm(`Открепить ${e ? e.name : d.t} от кровати ${d.b}?`)) return;
  doAct(
    'unassignBed',
    { bed: d.b, tab: d.t },
    () => unassignBed(d.b, d.t, WHO),
    'Кровать откреплена'
  );
};
A.roomPlaces = d => {
  const r = room(d.r);
  const n = r.places + +d.v;
  doAct(
    'setRoomPlaces',
    { room: d.r, n },
    () => setRoomPlaces(d.r, n, WHO),
    `${d.r}: ${pn(n, 'место', 'места', 'мест')}`
  );
};
A.moveP = d => {
  const o = ST.occ[d.b];
  if (!o) return;
  const p = o.kind === 'G' ? personFromGuest(guestBy(o.id)) : personFromEmp(emp(o.id));
  openModal(() =>
    bedPicker(
      p,
      `Переселить: ${esc(o.name)}`,
      `Сейчас ${esc(d.b)}. Система показывает места по правилам, нарушения отмечены.`
    )
  );
};

function bedPicker(p, title, sub) {
  const ctx = ST;
  const pref = prefKorpus(p);
  const list = beds()
    .filter(b => room(b.room).camp === p.camp && !ST.occ[b.id])
    .map(b => ({ b, v: checkBed(p, b, ctx) }))
    .sort(
      (a, b) =>
        a.v.some(x => x.hard) - b.v.some(x => x.hard) ||
        a.v.length - b.v.length ||
        ((pref.indexOf(room(a.b.room).k) + 10) % 10) -
          ((pref.indexOf(room(b.b.room).k) + 10) % 10) ||
        a.b.id.localeCompare(b.b.id, 'ru')
    );
  const okList = list.filter(x => !x.v.some(y => y.hard));
  const badList = list.filter(x => x.v.some(y => y.hard)).slice(0, 6);
  return `${modalHead(title, sub)}
    <div class="row wrap g8 small"><span class="badge b-n">${CAMPS[p.camp]}</span>${p.shift ? `<span class="badge b-n">${SHIFT[p.shift]} смена</span>` : ''}<span class="badge b-n">${p.sex === 'Ж' ? 'Женщина' : 'Мужчина'}</span><span class="badge b-n">Предпочтительно: ${pref.join(', ')}</span></div>
    <div class="col g6" style="max-height:420px;overflow:auto">${
      okList
        .slice(0, 40)
        .map(
          x =>
            `<button class="li click" data-a="placeTo" data-p="${esc(p.kind)}:${esc(p.id)}" data-b="${esc(x.b.id)}"><span class="rm">${esc(x.b.id.split('-').slice(0, 2).join('-'))}</span><div class="grow small">Кровать ${esc(x.b.id.split('-')[2])} · ${room(x.b.room).floor} этаж${x.v.length ? `<div class="xs" style="color:var(--o)">${x.v.map(v => esc(v.text)).join('; ')}</div>` : '<div class="xs ok-c">Все правила соблюдены</div>'}</div>${ic('right', 's')}</button>`
        )
        .join('') || '<div class="empty">Свободных мест по правилам нет</div>'
    }
    ${badList.length ? `<div class="caps muted" style="margin-top:10px">Нельзя</div>${badList.map(x => `<div class="li" style="opacity:.55"><span class="rm">${esc(x.b.id.split('-').slice(0, 2).join('-'))}</span><div class="grow small">Кровать ${esc(x.b.id.split('-')[2])}<div class="xs bad-c">${esc(x.v.find(v => v.hard).text)}</div></div></div>`).join('')}` : ''}</div>`;
}

A.placeTo = async d => {
  const [kind, id] = d.p.split(':');
  const r = await act('placeManual', { kind, id, bed: d.b }, () => placeManual(kind, id, d.b, WHO));
  if (!r.ok) return toast(r.msg, true);
  closeModal();
  toast(`${r.name || ''} → ${d.b}`);
  K.selRoom = bedById(d.b).room;
  if (DRAWER) openDrawer(() => roomDrawer(K.selRoom));
  refresh();
  if (SERVER && kind === 'G') A.issuePin({ k: 'gst', id });
};

A.settleTo = d => {
  const b = bedById(d.b);
  const r = room(b.room);
  K.pq = '';
  openModal(() => settleModal(b, r));
};

function settleModal(b, r) {
  const q = K.pq.trim().toLowerCase();
  const cands = [];
  ST.noBed.forEach(x => cands.push({ kind: 'E', p: personFromRow(x), tag: 'Без места' }));
  Object.values(BASE.guests)
    .filter(g => ST.gst[g.id].st === 'booked')
    .forEach(g => cands.push({ kind: 'G', p: personFromGuest(g), tag: `Гость · ${ddmm(g.in)}` }));
  if (q.length >= 2) {
    Object.values(BASE.emp)
      .concat(Object.values(ST.empAdd))
      .filter(e => !whereIs(e.tab) && (e.name.toLowerCase().includes(q) || e.tab.includes(q)))
      .slice(0, 20)
      .forEach(e => cands.push({ kind: 'E', p: personFromEmp(e), tag: 'Дома' }));
  }
  const list = cands
    .filter(c => !q || c.p.name.toLowerCase().includes(q) || c.p.id.toLowerCase().includes(q))
    .map(c => ({ ...c, v: checkBed(c.p, b, ST) }));
  return `${modalHead(`Заселить на ${esc(b.id)}`, `${CAMPS[r.camp]}, корпус ${esc(r.k)}, ${r.floor} этаж${r.women ? ', женский' : ''}`)}
    <div class="search" style="background:var(--surface2)">${ic('search', 's')}<input placeholder="ФИО или таб. № сотрудника" data-in="settleQ" data-b="${esc(b.id)}" value="${esc(K.pq)}" id="pq"></div>
    <div class="col g6" style="max-height:420px;overflow:auto">${
      list
        .map(c => {
          const hard = c.v.find(v => v.hard);
          return `<button class="li ${hard ? '' : 'click'}" ${hard ? 'disabled style="opacity:.55;text-align:left"' : `data-a="placeTo" data-p="${esc(c.kind)}:${esc(c.p.id)}" data-b="${esc(b.id)}"`}><span class="ava sm ${c.kind === 'G' ? '' : 'h'}">${esc(ini(c.p.name))}</span><div class="grow small" style="text-align:left">${esc(c.p.name)} <span class="badge b-n">${esc(c.tag)}</span><div class="xs ${hard ? 'bad-c' : c.v.length ? 'acc' : 'ok-c'}">${hard ? esc(hard.text) : c.v.length ? esc(c.v[0].text) : 'Подходит по всем правилам'}</div></div></button>`;
        })
        .join('') || '<div class="empty">Введите ФИО или табельный номер</div>'
    }</div>`;
}

CH.settleQ = (v, el) => {
  K.pq = v;
  const b = bedById(el.dataset.b);
  MODAL.fn = () => settleModal(b, room(b.room));
  renderOverlays();
  const i = document.getElementById('pq');
  i.focus();
  i.setSelectionRange(v.length, v.length);
};

/* ---------- ПЕРЕСМЕНКА ---------- */
function getPlan(date) {
  const L = allLists()[date];
  if (!L) return null;
  const ver = SERVER ? SRV.version : getRev();
  const key = `${ver}|${date}|${JSON.stringify(K.ov[date] || {})}`;
  if (K.plan && K.plan._key === key) return K.plan;
  K.plan = buildPlan(L, ST, K.ov[date] || {});
  K.plan._key = key;
  return K.plan;
}

function planCounts(pl) {
  const c = {
    total: pl.arr.length,
    own: 0,
    newc: 0,
    none: 0,
    skip: 0,
    manual: 0,
    dep: pl.dep.filter(d => d.ok).length,
    depMiss: pl.dep.filter(d => !d.ok).length,
  };
  pl.arr.forEach(a => {
    if (a.type === 'own') c.own++;
    else if (a.type === 'new' || a.type === 'moved' || a.type === 'pair') c.newc++;
    else if (a.type === 'none') c.none++;
    else if (a.type === 'skip') c.skip++;
    else if (a.type === 'manual') c.manual++;
  });
  return c;
}

P.shift = pr => {
  const L = allLists();
  const dates = Object.keys(L).sort();
  if (!K.planDate || !L[K.planDate]) K.planDate = nextShiftDate() || dates[0];
  const date = K.planDate;
  const list = L[date];
  const applied = ST.applied[date];
  const pl = applied ? null : getPlan(date);
  const c = pl ? planCounts(pl) : null;
  const tab = pr.t || 'att';
  const cleanHref = cleaningExportHref({ date, camp: 'all' });

  return (
    topbar(
      'Пересменка',
      'Загрузка списка от отдела кадров и расселение по правилам',
      `<select class="sel" style="width:auto;height:44px" data-ch="planDate">${dates.map(d => `<option value="${esc(d)}" ${d === date ? 'selected' : ''}>${isoToRu(d)}${ST.applied[d] ? ' · проведена' : d < ST.today ? ' · прошла' : ''}${ST.uploaded[d] ? ' · загружена' : ''}</option>`).join('')}</select>
     ${SERVER ? `<a class="btn w" href="${esc(cleanHref)}">${ic('broom', 's')}Уборка ${ddmm(date)} (.xlsx)</a>` : `<button class="btn w" data-a="goCleaningDate" data-d="${esc(date)}">${ic('broom', 's')}Уборка ${ddmm(date)}</button>`}
     <label class="btn p" style="cursor:pointer">${ic('upload')}Загрузить Excel<input type="file" accept=".xlsx" hidden data-ch="xlsx"></label>`
    ) +
    `<div class="page">
    <div class="drop" id="drop" data-a="pickXlsx">${ic('file', 'l')}<div><b style="color:var(--fg)">Перетащите сюда файл Вахта_ГГГГ-ММ-ДД.xlsx</b><div class="small">Листы «Заезд» и «Выезд» читаются автоматически. Файл обрабатывается на сервере лагеря, интернет не нужен.</div></div></div>
    <div class="grid split-main" style="grid-template-columns:minmax(0,1fr) 340px;align-items:start">
    <div class="col g16">
    ${
      applied
        ? `<div class="card"><div class="row"><span class="badge b-done">Проведена</span><span class="small muted">${esc(dt(applied.at))} · ${esc(applied.src)}</span></div><div class="grid g3" style="margin-top:16px"><div><div class="num" style="font-size:36px">${applied.dep}</div><div class="small muted">выехали</div></div><div><div class="num" style="font-size:36px">${applied.arr}</div><div class="small muted">заселены</div></div><div><div class="num" style="font-size:36px;${applied.none ? 'color:var(--av)' : ''}">${applied.none}</div><div class="small muted">без места</div></div></div><div class="row wrap g8" style="margin-top:16px">${applied.none ? '<button class="btn w" data-a="go" data-h="#/kom/people?f=nobed">Разместить людей без места</button>' : ''}${SERVER ? `<a class="btn p" href="${esc(cleaningExportHref({ date, scope: 'now' }))}">${ic('download', 's')}Скачать Excel уборки (.xlsx)</a>` : `<button class="btn p" data-a="go" data-h="#/kom/cleaning">Список комнат на уборку</button>`}</div></div>`
        : `
    <div class="grid g5">
      <div class="card kpi"><span class="caps">Выезд</span><div class="big">${c.dep}</div><div class="sub">${c.depMiss ? `<span class="acc">${c.depMiss} не найдены</span>` : 'все найдены'}</div></div>
      <div class="card kpi"><span class="caps">Заезд</span><div class="big">${c.total}</div><div class="sub">${esc(list.src)}</div></div>
      <div class="card kpi dark"><span class="caps">На свои кровати</span><div class="big">${c.own}</div><div class="sub">сменщики</div></div>
      <div class="card kpi yel"><span class="caps">Подобрано</span><div class="big">${c.newc + c.manual}</div><div class="sub">по правилам${c.manual ? `, вручную ${c.manual}` : ''}</div></div>
      <div class="card kpi" style="${c.none ? 'box-shadow:inset 0 0 0 2px var(--av)' : ''}"><span class="caps">Без места</span><div class="big ${c.none ? 'bad-c' : ''}">${c.none}</div><div class="sub">${c.none ? 'никого не селим наугад' : 'мест хватает'}</div></div>
    </div>
    <div class="card">
      <div class="tabs-u" style="margin-bottom:8px">${[
        ['att', 'Требуют решения', c.newc + c.none + c.manual + c.depMiss],
        ['arr', 'Заезд', c.total],
        ['dep', 'Выезд', c.dep + c.depMiss],
      ]
        .map(
          ([v, l, n]) =>
            `<button class="${tab === v ? 'on' : ''}" data-a="go" data-h="#/kom/shift?t=${v}">${l}<small>${n}</small></button>`
        )
        .join('')}</div>
      ${planTable(pl, tab)}
    </div>
    <div class="row wrap"><button class="btn p lg" data-a="applyPlan">${ic('check')}Провести пересменку ${ddmm(date)}</button><button class="btn w lg" data-a="resetOv">Сбросить ручные правки</button><button class="btn w lg" data-a="goCleaningDate" data-d="${esc(date)}">${ic('broom', 's')}Список уборки</button><span class="small muted">Комендант проверяет и подтверждает. До подтверждения ничего не меняется.</span></div>`
    }
    </div>
    <div class="col g16">
      <div class="card"><div class="card-h"><h4>Как система выбирает место</h4></div><div class="col g8 small">
        ${[
          'Выезд освобождает кровати по списку «Выезд»',
          'Сменщик встаёт на свою закреплённую кровать',
          'Новичок может стать сменщиком того, кто сейчас дома и не вернётся до его выезда',
          'Человек живёт в лагере, где работает',
          'Корпус по подразделению: ИТР в П1, фабрика, энергетика и ремонт в П2, остальные в П3; рудник 2700: Л1 день, Л2 ночь',
          'Дневная и ночная смены в разных комнатах',
          'Женщины только на женском этаже П3',
          'Комнаты на ремонте и гостевой П4 не используются',
          'Нет места — человек попадает в список «Без места» с причиной',
        ]
          .map(
            (t, i) =>
              `<div class="row top"><span class="badge ${i === 8 ? 'b-urg' : 'b-n'}" style="min-width:24px;justify-content:center">${i + 1}</span><div>${t}</div></div>`
          )
          .join('')}
      </div></div>
      <div class="card"><div class="card-h"><h4>Прогноз мест</h4><span class="more">по спискам</span></div>${forecastMini()}</div>
    </div></div></div>`
  );
};

A.goCleaningDate = d => {
  K.cl.mode = 'date';
  K.cl.date = d.d;
  go('#/kom/cleaning');
};

function planTable(pl, tab) {
  const typeB = a =>
    ({
      own: '<span class="badge b-done">Своя кровать</span>',
      new: '<span class="badge b-y">Новый · подобрано</span>',
      moved: '<span class="badge b-work">Подобрано другое</span>',
      pair: '<span class="badge b-y">Новый сменщик</span>',
      manual: '<span class="badge b-dk">Вручную</span>',
      none: '<span class="badge b-urg">Без места</span>',
      skip: '<span class="badge b-n">Уже живёт</span>',
    })[a.type];
  if (tab === 'dep') {
    return `<div class="tbl-wrap"><table class="tbl resp"><thead><tr><th>Таб. №</th><th>ФИО</th><th>Подразделение</th><th>Место</th><th></th></tr></thead><tbody>${pl.dep
      .map(
        d =>
          `<tr><td data-l="Таб. №">${esc(d.r.tab)}</td><td data-l="ФИО">${esc(d.r.name)}</td><td data-l="Подразделение" class="muted">${esc(d.r.dept)}</td><td data-l="Место"><b>${esc(d.bed || '—')}</b></td><td data-l="">${d.ok ? '<span class="badge b-done">Освободит</span>' : `<span class="badge b-work">${esc(d.reason)}</span>`}</td></tr>`
      )
      .join('')}</tbody></table></div>`;
  }
  const rows =
    tab === 'att'
      ? pl.arr.filter(a => ['new', 'moved', 'pair', 'none', 'manual'].includes(a.type))
      : pl.arr;
  const depMiss = tab === 'att' ? pl.dep.filter(d => !d.ok) : [];
  if (!rows.length && !depMiss.length) {
    return '<div class="empty">Все встают на свои кровати. Ручных решений не требуется.</div>';
  }
  return `<div class="tbl-wrap"><table class="tbl resp"><thead><tr><th>Сотрудник</th><th>Смена · лагерь</th><th>Решение</th><th>Место</th><th>Почему</th></tr></thead><tbody>
    ${rows
      .map(
        a => `<tr><td data-l="Сотрудник"><div>${esc(a.r.name)}</div><div class="xs muted">${esc(a.r.tab)} · ${esc(a.r.pos)}${a.p.known ? '' : ' · новый'}</div></td>
      <td data-l="Смена" class="small">${SHIFT[a.p.shift] || '—'}${a.p.sex === 'Ж' ? ' · Ж' : ''}<div class="xs muted">${CAMPS[a.p.camp] || ''}</div></td>
      <td data-l="Решение">${typeB(a)}</td>
      <td data-l="Место">${a.type === 'skip' || a.type === 'own' ? `<b>${esc(a.bed)}</b>` : bedSelect(a, pl)}</td>
      <td data-l="Почему" class="xs muted" style="max-width:260px">${esc(a.reason || '')}</td></tr>`
      )
      .join('')}
    ${depMiss
      .map(
        d =>
          `<tr><td data-l="Сотрудник">${esc(d.r.name)}<div class="xs muted">${esc(d.r.tab)} · в списке «Выезд»</div></td><td data-l="Смена" class="small">${SHIFT[d.r.shift] || '—'}</td><td data-l="Решение"><span class="badge b-work">Проверить</span></td><td data-l="Место">—</td><td data-l="Почему" class="xs muted">${esc(d.reason)}</td></tr>`
      )
      .join('')}
  </tbody></table></div>`;
}

function bedSelect(a, pl) {
  const ctx = { ...pl.ctx, occ: { ...pl.ctx.occ } };
  if (a.bed) delete ctx.occ[a.bed];
  const opts = findBeds(a.p, ctx, false).slice(0, 25);
  return `<select class="sel" style="height:36px;font-size:13px;min-width:150px;border-radius:10px" data-ch="ov" data-t="${esc(a.r.tab)}">
    ${a.bed ? `<option value="${esc(a.bed)}" selected>${esc(a.bed)}</option>` : '<option value="none" selected>Без места</option>'}
    ${opts
      .filter(o => o.b.id !== a.bed)
      .map(
        o =>
          `<option value="${esc(o.b.id)}">${esc(o.b.id)}${o.v.length ? ' · ' + esc(o.v[0].text.toLowerCase()) : ''}</option>`
      )
      .join('')}
    ${a.bed ? '<option value="none">Оставить без места</option>' : ''}</select>`;
}

CH.ov = (v, el) => {
  const d = K.planDate;
  K.ov[d] = { ...(K.ov[d] || {}), [el.dataset.t]: v };
  refresh();
};
A.resetOv = () => {
  K.ov[K.planDate] = {};
  refresh();
};
CH.planDate = v => {
  K.planDate = v;
  refresh();
};
A.applyPlan = () => {
  const pl = getPlan(K.planDate);
  const c = planCounts(pl);
  if (
    !confirm(
      `Провести пересменку ${isoToRu(K.planDate)}?\nВыезд: ${c.dep}\nЗаселение: ${c.own + c.newc + c.manual}\nБез места: ${c.none}`
    )
  ) {
    return;
  }
  const date = K.planDate;
  doAct(
    'applyShift',
    { date, overrides: K.ov[date] || {} },
    () => applyShift(date, K.ov[date] || {}, WHO),
    s => `Пересменка проведена: заселено ${s.arr}, без места ${s.none}`
  ).then(() => {
    K.plan = null;
  });
};

A.pickXlsx = () => document.querySelector('input[data-ch=xlsx]').click();
CH.xlsx = async (v, el) => {
  const f = el.files[0];
  if (f) await handleXlsx(f);
};

async function handleXlsx(f) {
  try {
    const r = await parseXlsx(f);
    if (!r.arr.length && !r.dep.length) return toast('В файле не найдены листы со списком', true);
    const L = { date: r.date, arr: r.arr, dep: r.dep, src: r.src, bad: r.bad.length };
    openModal(
      () => `${modalHead('Файл прочитан', esc(r.src))}
      <div class="grid g3"><div class="card" style="background:var(--surface2)"><div class="caps muted">Дата</div><div class="num" style="font-size:28px">${isoToRu(r.date)}</div></div><div class="card" style="background:var(--surface2)"><div class="caps muted">Заезд</div><div class="num" style="font-size:28px">${r.arr.length}</div></div><div class="card" style="background:var(--surface2)"><div class="caps muted">Выезд</div><div class="num" style="font-size:28px">${r.dep.length}</div></div></div>
      <div class="small muted">Листы: ${r.sheets.map(esc).join(', ')}. Новых сотрудников (нет в базе): ${r.arr.filter(x => !emp(x.tab)).length}.</div>
      <div class="tbl-wrap" style="max-height:240px"><table class="tbl"><thead><tr><th>Таб. №</th><th>ФИО</th><th>Смена</th><th>Лагерь</th><th>Примечание</th></tr></thead><tbody>${r.arr
        .slice(0, 8)
        .map(
          x =>
            `<tr><td>${esc(x.tab)}</td><td>${esc(x.name)}</td><td>${SHIFT[x.shift] || '—'}</td><td>${CAMPS[x.camp] || '—'}</td><td class="xs muted">${esc(x.note)}</td></tr>`
        )
        .join('')}</tbody></table></div>
      ${
        r.bad.length
          ? `<div class="card" style="background:rgba(226,45,0,.08);padding:14px 16px"><div class="small" style="color:var(--av);font-weight:500;margin-bottom:6px">Строк с ошибками: ${r.bad.length}. Они не попадут в расселение, исправьте файл или заселите вручную.</div>${r.bad
              .slice(0, 6)
              .map(
                b =>
                  `<div class="xs">Лист «${esc(b.sheet)}», строка ${b.row}: ${esc(b.name || b.tab || 'без данных')} — ${esc(b.why)}</div>`
              )
              .join(
                ''
              )}${r.bad.length > 6 ? `<div class="xs muted">и ещё ${r.bad.length - 6}</div>` : ''}</div>`
          : ''
      }
      ${ST.applied[r.date] ? '<div class="card small" style="background:var(--pend);padding:14px">Пересменка на эту дату уже проведена. Загрузка заменит список только для просмотра.</div>' : ''}
      <div class="modal-f"><button class="btn w" data-a="closeModal">Отмена</button><button class="btn p" data-a="useUpload">Рассчитать расселение</button></div>`
    );
    K.upl = L;
    K.uplFile = f;
  } catch (e) {
    console.error(e);
    toast('Не удалось прочитать файл: ' + e.message, true);
  }
}

A.useUpload = async () => {
  const L = K.upl;
  let args = {};
  if (SERVER) {
    const buf = new Uint8Array(await K.uplFile.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    }
    args = { name: K.uplFile.name, b64: btoa(bin) };
  }
  const r = await act('useUpload', args, () => useUpload(L, WHO));
  if (!r.ok) return toast(r.msg, true);
  K.planDate = r.date || L.date;
  K.plan = null;
  closeModal();
  toast('Список загружен и сохранён на сервере, расселение рассчитано');
  go('#/kom/shift?t=att');
};

function forecastMini() {
  const fc = forecast().slice(0, 8);
  if (!fc.length) return '<div class="small muted">Нет будущих списков</div>';
  const mx = Math.max(...fc.map(f => f.freeП + f.freeЛ), 1);
  return `<div class="col g8">${fc
    .map(
      f =>
        `<div><div class="row xs"><span>${ddmm(f.date)}</span><span class="muted">+${f.arr} / −${f.dep}</span><span class="right ${f.none ? 'bad-c' : 'muted'}">${f.none ? 'без места ' + f.none : 'св. ' + (f.freeП + f.freeЛ)}</span></div><div class="bar" style="margin-top:4px"><i style="width:${(f.freeП / mx) * 100}%;background:var(--y)"></i><i style="width:${(f.freeЛ / mx) * 100}%;background:var(--g3)"></i></div></div>`
    )
    .join('')}
  <div class="legend"><span><i class="lgd" style="background:var(--y)"></i>Пионерский</span><span><i class="lgd" style="background:var(--g3)"></i>2700</span></div></div>`;
}

/* ---------- УБОРКА КОМНАТ И ЭКСПОРТ EXCEL ---------- */
function currentCleaningParams() {
  const nx = nextShiftDate() || ST.today;
  let date = ST.today;
  let days = 1;
  if (K.cl.mode === 'shift') {
    date = nx;
  } else if (K.cl.mode === 'date') {
    date = K.cl.date && isValidIsoDate(K.cl.date) ? K.cl.date : nx;
  } else if (K.cl.mode === 'range15') {
    date = ST.today;
    days = 15;
  }
  return {
    date,
    days,
    camp: K.cl.camp,
    korpus: K.cl.korpus,
    scope: K.cl.scope,
    windowStart: K.cl.windowStart,
  };
}

function cleaningPage(readOnly = false) {
  const nx = nextShiftDate();
  const params = currentCleaningParams();
  const sched = buildCleaningSchedule(params);
  const { summary, items, excludedRepair } = sched;
  const ks = korpuses().filter(
    k => K.cl.camp === 'all' || rooms().find(r => r.k === k)?.camp === K.cl.camp
  );
  if (K.cl.korpus && !ks.includes(K.cl.korpus)) K.cl.korpus = '';

  const cleanableIds = [
    ...new Set(items.filter(it => it.roomStatus === 'clean').map(it => it.room)),
  ];
  const selectedIds = cleanableIds.filter(id => K.cl.selected[id]);
  const exportUrl = cleaningExportHref(sched.params);

  return (
    topbar(
      'Уборка комнат',
      `Автоматический список комнат на уборку с учётом цикла вахты 15 дней и 1-часового окна пересменки · окно ${esc(summary.windowLabel)}`,
      SERVER
        ? `<a class="btn p lg" href="${esc(exportUrl)}">${ic('download')}Скачать Excel для уборщиц (.xlsx)</a>`
        : `<button class="btn p lg" data-a="clExportCsv">${ic('download')}Скачать список уборки (CSV)</button>`
    ) +
    `<div class="page">
    <div class="card">
      <div class="row wrap g12" style="gap:12px">
        <div class="seg">
          <button class="${K.cl.mode === 'today' ? 'on' : ''}" data-a="clMode" data-v="today">Сегодня (${ddmm(ST.today)})</button>
          ${nx ? `<button class="${K.cl.mode === 'shift' ? 'on' : ''}" data-a="clMode" data-v="shift">Пересменка ${ddmm(nx)}</button>` : ''}
          <button class="${K.cl.mode === 'date' ? 'on' : ''}" data-a="clMode" data-v="date">Выбор даты</button>
          <button class="${K.cl.mode === 'range15' ? 'on' : ''}" data-a="clMode" data-v="range15">15 дней вперёд</button>
        </div>
        ${K.cl.mode === 'date' ? `<input class="inp s" type="date" style="width:auto" value="${esc(params.date)}" data-ch="clDate">` : ''}
        ${campSeg('clCamp', K.cl.camp)}
        <select class="sel" style="width:auto;height:40px" data-ch="clKorpus">
          <option value="">Все корпуса</option>
          ${ks.map(k => `<option value="${esc(k)}" ${K.cl.korpus === k ? 'selected' : ''}>Корпус ${esc(k)}</option>`).join('')}
        </select>
        <div class="row g6" style="margin-left:auto">
          <span class="xs muted nowrap">Окно 1 час с:</span>
          <input class="inp s" type="time" style="width:118px" value="${esc(K.cl.windowStart || sched.params.windowStart)}" data-ch="clWin" title="Время начала 1-часового окна уборки">
          ${K.cl.windowStart ? '<button class="btn ghost xs" data-a="clWinReset">Сброс</button>' : ''}
        </div>
      </div>
      <div class="row wrap g8" style="margin-top:12px">
        <div class="chips">
          ${[
            ['all', 'Все источники'],
            ['now', 'Сейчас на уборке'],
            ['scheduled', 'По графику пересменок'],
          ]
            .map(
              ([v, l]) =>
                `<button class="chip ${K.cl.scope === v ? 'on' : ''}" data-a="clScope" data-v="${v}">${l}</button>`
            )
            .join('')}
        </div>
        ${
          !readOnly && cleanableIds.length
            ? `<div class="row g8 right wrap">
              <button class="btn w sm" data-a="clSelAll">${selectedIds.length === cleanableIds.length ? 'Снять выделение' : `Выбрать текущие (${cleanableIds.length})`}</button>
              <button class="btn dk sm" data-a="clMarkDone" ${selectedIds.length ? '' : 'disabled'}>${ic('check', 's')}Отметить убранными${selectedIds.length ? ` (${selectedIds.length})` : ''}</button>
            </div>`
            : ''
        }
      </div>
    </div>

    <div class="grid g4">
      <div class="card kpi dark"><span class="caps">Всего на уборку</span><div class="big">${summary.totalRooms}</div><div class="sub">${summary.days > 1 ? `${ddmm(summary.date)} – ${ddmm(summary.dateTo)}` : isoToRu(summary.date)} · ${esc(summary.campName)}</div></div>
      <div class="card kpi" style="${summary.urgentRooms ? 'box-shadow:inset 0 0 0 2px var(--o)' : ''}"><span class="caps">Срочно (окно 1 час)</span><div class="big" style="${summary.urgentRooms ? 'color:var(--o)' : ''}">${summary.urgentRooms}</div><div class="sub">заезд новой смены в тот же день</div></div>
      <div class="card kpi yel"><span class="caps">Комплектов белья</span><div class="big">${summary.totalLinenSets}</div><div class="sub">коек к смене постельного белья</div></div>
      <div class="card kpi"><span class="caps">Текущие · плановые</span><div class="big">${summary.nowRooms} <small>·</small> ${summary.plannedRooms}</div><div class="sub">текущий статус «Уборка» vs выезды без заезда</div></div>
    </div>

    ${
      excludedRepair.length
        ? `<div class="card small" style="background:var(--pend);padding:12px 16px">Исключены из рабочего задания уборщицам (комнаты на ремонте): <b>${[...new Set(excludedRepair.map(x => esc(x.room)))].join(', ')}</b></div>`
        : ''
    }

    <div class="card pad0">
      <div class="tbl-wrap" style="max-height:640px">
        <table class="tbl resp">
          <thead>
            <tr>
              ${!readOnly ? '<th style="width:36px"></th>' : ''}
              <th>Комната</th>
              <th>Корпус · этаж</th>
              <th>Смена</th>
              <th>Приоритет</th>
              <th>Окно уборки</th>
              <th>Источник</th>
              <th>Бельё</th>
              <th>Объём</th>
              <th>Заезд</th>
              <th>Примечания</th>
            </tr>
          </thead>
          <tbody>
            ${
              items
                .map(it => {
                  const isCleanNow = it.roomStatus === 'clean';
                  const checked = !!K.cl.selected[it.room];
                  const prioBadge =
                    it.priority === 'urgent'
                      ? '<span class="badge b-urg">Срочно · 1 час</span>'
                      : it.priority === 'now'
                        ? '<span class="badge b-y">Сейчас на уборке</span>'
                        : '<span class="badge b-n">Плановая</span>';
                  return `<tr style="${it.priority === 'urgent' ? 'background:rgba(255,118,13,.07)' : ''}">
                    ${!readOnly ? `<td data-l="">${isCleanNow ? `<label class="check"><input type="checkbox" data-ch="clPick" data-r="${esc(it.room)}" ${checked ? 'checked' : ''}></label>` : ''}</td>` : ''}
                    <td data-l="Комната"><button class="rm" style="cursor:pointer" data-a="openRoom" data-r="${esc(it.room)}">${esc(it.room)}</button></td>
                    <td data-l="Корпус · этаж" class="small">${esc(it.korpus)} · ${it.floor} эт.<div class="xs muted">${it.camp === 'П' ? 'Пионерский' : '2700'}</div></td>
                    <td data-l="Смена">${it.shift === 'Н' ? '<span class="sh n">Н</span>' : it.shift === 'Д' ? '<span class="sh" style="background:var(--surface2)">Д</span>' : '<span class="muted">—</span>'}</td>
                    <td data-l="Приоритет">${prioBadge}</td>
                    <td data-l="Окно" class="num small"><b>${esc(it.windowLabel)}</b></td>
                    <td data-l="Источник" class="small">${esc(it.sourceLabel)}${summary.days > 1 ? `<div class="xs muted">${isoToRu(it.date)}</div>` : ''}</td>
                    <td data-l="Бельё" class="num"><b>${it.bedsToClean}</b></td>
                    <td data-l="Объём" class="small">${it.isPartial ? `<span style="color:var(--o)">${esc(it.volumeLabel)}</span>` : esc(it.volumeLabel)}</td>
                    <td data-l="Заезд" class="small">${it.arrivingCount ? `<b>${esc(it.arrivalLabel)}</b>` : '<span class="muted">Нет</span>'}</td>
                    <td data-l="Примечания" class="xs muted">${esc(it.notes || '—')}</td>
                  </tr>`;
                })
                .join('') ||
              `<tr><td colspan="${readOnly ? 10 : 11}" class="empty">На выбранную дату и фильтры комнат на уборку нет</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
    </div>`
  );
}

P.cleaning = () => cleaningPage(false);
A.clMode = d => {
  K.cl.mode = d.v;
  if (d.v === 'date' && !K.cl.date) K.cl.date = nextShiftDate() || ST.today;
  refresh();
};
CH.clDate = v => {
  K.cl.date = v;
  refresh();
};
A.clCamp = d => {
  K.cl.camp = d.v;
  K.cl.korpus = '';
  refresh();
};
CH.clKorpus = v => {
  K.cl.korpus = v;
  refresh();
};
A.clScope = d => {
  K.cl.scope = d.v;
  refresh();
};
CH.clWin = v => {
  K.cl.windowStart = v;
  refresh();
};
A.clWinReset = () => {
  K.cl.windowStart = '';
  refresh();
};
CH.clPick = (checked, el) => {
  if (checked) K.cl.selected[el.dataset.r] = true;
  else delete K.cl.selected[el.dataset.r];
  refresh();
};
A.clSelAll = () => {
  const sched = buildCleaningSchedule(currentCleaningParams());
  const ids = [...new Set(sched.items.filter(it => it.roomStatus === 'clean').map(it => it.room))];
  const allOn = ids.length > 0 && ids.every(id => K.cl.selected[id]);
  K.cl.selected = {};
  if (!allOn) ids.forEach(id => (K.cl.selected[id] = true));
  refresh();
};
A.clMarkDone = async () => {
  const ids = Object.keys(K.cl.selected).filter(
    id => K.cl.selected[id] && roomStatus(id) === 'clean'
  );
  if (!ids.length) return toast('Выберите комнаты со статусом «Уборка»', true);
  if (!confirm(`Отметить убранными ${pn(ids.length, 'комнату', 'комнаты', 'комнат')}?`)) return;
  const r = await doAct(
    'markRoomsCleaned',
    { rooms: ids },
    () => markRoomsCleaned(ids, WHO),
    res => `Отмечено убранными: ${res.count}`
  );
  if (r) K.cl.selected = {};
};
A.clExportCsv = () => {
  const sched = buildCleaningSchedule(currentCleaningParams());
  const head = [
    '№',
    'Лагерь',
    'Корпус',
    'Этаж',
    'Комната',
    'Смена',
    'Приоритет',
    'Окно уборки (1 час)',
    'Источник',
    'Коек к уборке (бельё)',
    'Объём',
    'Заезд новой смены',
    'Примечания',
  ];
  const cell = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv =
    '\uFEFF' +
    [
      head.map(cell).join(';'),
      ...sched.items.map((it, i) =>
        [
          i + 1,
          it.campName,
          it.korpus,
          it.floor,
          it.room,
          it.shiftLabel,
          it.priorityLabel,
          it.windowLabel,
          it.sourceLabel,
          it.bedsToClean,
          it.volumeLabel,
          it.arrivalLabel,
          it.notes,
        ]
          .map(cell)
          .join(';')
      ),
    ].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Уборка_${sched.summary.date}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

/* ---------- ЗАЯВКИ ---------- */
P.tickets = () => {
  const f = t =>
    (K.tf === 'all' || t.cat === K.tf) && (K.tcamp === 'all' || room(t.room)?.camp === K.tcamp);
  const all = ST.tickets.filter(f);
  const col = (st, title) => {
    const l = all.filter(t => (st === 'done' ? !tOpen(t) : t.st === st));
    return `<div class="card" style="background:var(--surface);padding:16px"><div class="card-h"><h4>${title}</h4><span class="badge b-n">${l.length}</span></div><div class="col g8">${
      l
        .slice(0, st === 'done' ? 12 : 99)
        .map(
          t =>
            `<button class="card p16" style="background:var(--surface2);text-align:left;${t.urgent && st !== 'done' ? 'box-shadow:inset 3px 0 0 var(--av)' : ''}" data-a="openTicket" data-id="${esc(t.id)}"><div class="row"><b class="num">${esc(t.room)}</b><span class="xs muted">№ ${t.no}</span><span class="right">${tBadge(t)}</span></div><div class="small" style="margin:8px 0">${esc(t.text)}</div><div class="row xs muted g6"><span class="ai">ИИ</span>${esc(t.cat)}${t.photos.length ? ' · ' + ic('camera', 's') : ''}<span class="right">${t.master ? esc(masterBy(t.master).name.split(' ')[0]) : esc(dt(t.created))}</span></div></button>`
        )
        .join('') || '<div class="empty">Пусто</div>'
    }</div></div>`;
  };
  const cats = TICKET_CATS.filter(c => ST.tickets.some(t => t.cat === c));
  const done = ST.tickets.filter(t => t.st === 'done');
  return (
    topbar(
      'Заявки',
      `Открыто ${openT().length} · выполнено ${done.length}`,
      `${campSeg('setTCamp', K.tcamp)}<button class="btn p" data-a="newTicketKom">${ic('plus')}Новая заявка</button>`
    ) +
    `<div class="page"><div class="chips"><button class="chip ${K.tf === 'all' ? 'on' : ''}" data-a="setTf" data-v="all">Все</button>${cats.map(c => `<button class="chip ${K.tf === c ? 'on' : ''}" data-a="setTf" data-v="${esc(c)}">${esc(c)}<small>${ST.tickets.filter(t => t.cat === c && tOpen(t)).length}</small></button>`).join('')}</div>
    <div class="grid g3" style="align-items:start">${col('new', 'Новые')}${col('work', 'В работе')}${col('done', 'Закрыто')}</div></div>`
  );
};

A.setTf = d => {
  K.tf = d.v;
  refresh();
};
A.setTCamp = d => {
  K.tcamp = d.v;
  refresh();
};
A.openTicket = d => {
  openDrawer(
    () => {
      const t = ST.tickets.find(x => x.id === d.id);
      if (!t) return '<div class="empty">Заявка не найдена</div>';
      const sug = suggestMaster(t.cat);
      const idEsc = esc(t.id);
      return `<div class="modal-h"><div class="grow"><span class="caps acc">Заявка № ${t.no}</span><h3 style="font-size:40px;margin-top:6px" class="num">${esc(t.room)}</h3></div><button class="ibtn" style="background:var(--surface2)" data-a="closeDrawer">${ic('x')}</button></div>
    ${ticketView(t, 'kom')}
    ${
      tOpen(t)
        ? `<div class="card" style="background:var(--surface2);padding:16px"><div class="caps muted" style="margin-bottom:8px">Назначить мастера</div>
      <div class="col g6">${ST.masters
        .map(
          m =>
            `<button class="li click" data-a="assignM" data-id="${idEsc}" data-m="${esc(m.id)}"><span class="ava sm ${m.id === t.master ? '' : 'h'}">${esc(ini(m.name))}</span><div class="grow small">${esc(m.name)}<div class="xs muted">${esc(m.spec)} · в работе ${ST.tickets.filter(x => x.master === m.id && x.st === 'work').length}</div></div>${m.id === sug.id ? '<span class="ai">ИИ советует</span>' : ''}${m.id === t.master ? ic('check', 's') : ''}</button>`
        )
        .join('')}</div></div>
      <div class="row g8"><button class="btn p grow" data-a="tDone" data-id="${idEsc}">${ic('check')}Выполнено</button><button class="btn w" data-a="tReject" data-id="${idEsc}">Отклонить</button>${t.urgent ? `<button class="btn w" data-a="tUrg" data-id="${idEsc}" data-v="0">Не срочно</button>` : `<button class="btn w" data-a="tUrg" data-id="${idEsc}" data-v="1">Срочно</button>`}</div>`
        : `<button class="btn w" data-a="tReopen" data-id="${idEsc}">Вернуть в работу</button>`
    }
    <form data-f="tComment" class="row g8"><input type="hidden" name="id" value="${idEsc}"><input class="inp" name="c" placeholder="Комментарий для истории" required><button class="btn dk">${ic('right')}</button></form>`;
    },
    () => {
      K.lastTicketParam = '';
      if (location.hash.startsWith('#/kom/tickets?')) {
        history.replaceState(null, '', '#/kom/tickets');
      }
    }
  );
};

const tUpd = (id, patch, note, msg) =>
  doAct('ticketUpdate', { id, patch, note }, () => ticketUpdate(id, patch, WHO, note), msg);

A.assignM = d => {
  const m = masterBy(d.m);
  tUpd(d.id, { master: d.m, st: 'work' }, `Назначен мастер: ${m.name}`, `Назначен ${m.name}`);
};
A.tDone = d => tUpd(d.id, { st: 'done' }, 'Выполнено', 'Заявка закрыта');
A.tReject = d =>
  openModal(
    () =>
      `${modalHead('Отклонить заявку', 'Автор получит уведомление с причиной. Заявку можно вернуть в работу.')}<form data-f="tReject" class="col"><input type="hidden" name="id" value="${esc(d.id)}"><textarea class="ta" name="c" required placeholder="Например: дубль заявки № 1042"></textarea><div class="chips">${['Дубль заявки', 'Не относится к комнате', 'Исправлено жильцом'].map(c => `<button type="button" class="chip" data-a="rjQuick" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div><button class="btn p lg">Отклонить</button></form>`
  );
A.rjQuick = (d, el) => {
  const ta = el.closest('form').querySelector('textarea');
  ta.value = d.c;
};
F.tReject = async d => {
  const r = await tUpd(d.id, { st: 'rej' }, 'Отклонена: ' + d.c, 'Заявка отклонена');
  if (r) closeModal();
};
A.tReopen = d => tUpd(d.id, { st: 'work' }, 'Возвращена в работу');
A.tUrg = d =>
  tUpd(d.id, { urgent: d.v === '1' }, d.v === '1' ? 'Отмечена срочной' : 'Снята срочность');
F.tComment = d => tUpd(d.id, {}, d.c);

A.newTicketKom = d => {
  openModal(
    () => `${modalHead('Новая заявка', 'От имени коменданта: обход, звонок, устное обращение')}
    <form data-f="newTicketKom" class="col"><label class="fld"><span>Комната</span><input class="inp" name="room" value="${esc(d.r || '')}" placeholder="Например, П2-214" required list="roomsList"></label>
    <datalist id="roomsList">${rooms()
      .map(r => `<option value="${esc(r.id)}">`)
      .join('')}</datalist>
    <label class="fld"><span>Что случилось</span><textarea class="ta" name="text" required placeholder="Течёт кран в душе"></textarea></label>
    <div class="modal-f"><button type="button" class="btn w" data-a="closeModal">Отмена</button><button class="btn p">Создать</button></div></form>`
  );
};
F.newTicketKom = async d => {
  const rId = d.room.trim().toUpperCase();
  if (!room(rId)) return toast('Нет такой комнаты', true);
  const c = classify(d.text);
  const res = await doAct(
    'createTicketKom',
    { room: rId, text: d.text },
    () =>
      createTicket({
        room: rId,
        by: 'kom',
        byName: WHO,
        cat: c.cat,
        text: d.text,
        urgent: c.urgent,
      }),
    `Заявка создана: ${c.cat}${c.urgent ? ', срочно' : ''}`
  );
  if (res) closeModal();
};

PAGES.kom.after = (page, params) => {
  if (page === 'shift') {
    const dz = document.getElementById('drop');
    if (dz) {
      dz.addEventListener('dragover', e => {
        e.preventDefault();
        dz.classList.add('over');
      });
      dz.addEventListener('dragleave', () => dz.classList.remove('over'));
      dz.addEventListener('drop', e => {
        e.preventDefault();
        dz.classList.remove('over');
        const f = e.dataTransfer.files[0];
        if (f) handleXlsx(f);
      });
    }
  }
  if (page === 'tickets' && params.id && params.id !== K.lastTicketParam && !MODAL && !DRAWER) {
    K.lastTicketParam = params.id;
    A.openTicket({ id: params.id });
  }
};

/* ---------- ЖИЛЬЦЫ ---------- */
P.people = pr => {
  if (pr.f === 'nobed' && K.lastPeopleParam !== 'nobed') {
    K.pst = 'nobed';
    K.lastPeopleParam = 'nobed';
  } else if (!pr.f) {
    K.lastPeopleParam = '';
  }
  const q = K.pq.trim().toLowerCase();
  const noBedTabs = new Set(ST.noBed.map(x => x.tab));
  const empList = Object.values(BASE.emp).concat(Object.values(ST.empAdd));
  const knownTabs = new Set(empList.map(e => e.tab));
  ST.noBed.forEach(nb => {
    if (!knownTabs.has(nb.tab)) {
      const p = personFromRow(nb);
      empList.push({
        tab: nb.tab,
        name: p.name,
        sex: p.sex,
        dept: p.dept,
        pos: p.pos,
        cat: p.cat,
        camp: p.camp,
        shift: p.shift,
        grp: '',
        mate: '',
      });
    }
  });
  const people = empList.map(e => ({ e, bed: whereIs(e.tab), noBed: noBedTabs.has(e.tab) }));
  const list = people.filter(
    x =>
      (K.pcamp === 'all' || x.e.camp === K.pcamp) &&
      (K.pst === 'all' ||
        (K.pst === 'in' && x.bed) ||
        (K.pst === 'home' && !x.bed) ||
        (K.pst === 'nobed' && x.noBed)) &&
      (!q ||
        x.e.name.toLowerCase().includes(q) ||
        x.e.tab.includes(q) ||
        (x.bed || '').toLowerCase().includes(q))
  );
  const inN = people.filter(x => x.bed).length;
  const chips = [
    ['all', 'Все'],
    ['in', 'На вахте'],
    ['home', 'Дома'],
    ...(ST.noBed.length ? [['nobed', `Без места (${ST.noBed.length})`]] : []),
  ];
  return (
    topbar(
      'Жильцы и сотрудники',
      `${people.length} сотрудников · на вахте ${inN} · дома ${people.length - inN}`,
      `<div class="search" style="width:280px">${ic('search', 's')}<input id="pqi" placeholder="ФИО, таб. № или кровать" value="${esc(K.pq)}" data-in="peopleQ"></div>`
    ) +
    `<div class="page">
    ${ST.noBed.length ? `<div class="card" style="box-shadow:inset 0 0 0 2px var(--av)"><div class="card-h"><h3>Без места</h3><span class="badge b-urg">${ST.noBed.length}</span><span class="xs muted">Система не селит наугад. Подберите место вручную или освободите кровать.</span></div>${ST.noBed.map(x => `<div class="li"><span class="ava sm h">${esc(ini(x.name))}</span><div class="grow small">${esc(x.name)} · ${esc(x.tab)}<div class="xs bad-c">${esc(x.reason)}</div></div><button class="btn dk sm" data-a="placeNoBed" data-t="${esc(x.tab)}">Подобрать место</button></div>`).join('')}</div>` : ''}
    <div class="row wrap">${campSeg('setPCamp', K.pcamp)}<div class="chips">${chips.map(([v, l]) => `<button class="chip ${K.pst === v ? 'on' : ''}" data-a="setPSt" data-v="${v}">${l}</button>`).join('')}</div><span class="right small muted">Показано ${Math.min(list.length, 200)} из ${list.length}</span></div>
    <div class="card pad0"><div class="tbl-wrap" style="max-height:640px"><table class="tbl resp"><thead><tr><th>Таб. №</th><th>ФИО</th><th>Подразделение, должность</th><th>Лагерь</th><th>Смена</th><th>Где сейчас</th><th>Сменщик</th></tr></thead><tbody>
    ${
      list
        .slice(0, 200)
        .map(x => {
          const m = emp(x.e.mate);
          return `<tr class="click" data-a="openPerson" data-t="${esc(x.e.tab)}"><td data-l="Таб. №" class="num">${esc(x.e.tab)}</td><td data-l="ФИО">${esc(x.e.name)}${x.e.sex === 'Ж' ? ' <span class="badge b-n">Ж</span>' : ''}</td><td data-l="Должность" class="small muted">${esc(x.e.dept)} · ${esc(x.e.pos)}</td><td data-l="Лагерь" class="small">${x.e.camp === 'П' ? 'Пионерский' : '2700'}</td><td data-l="Смена">${x.e.shift === 'Н' ? '<span class="sh n">Н</span>' : '<span class="sh" style="background:var(--surface2)">Д</span>'}</td><td data-l="Где">${x.bed ? `<b>${esc(x.bed)}</b> <span class="xs muted">до ${ddmm(ST.occ[x.bed].out)}</span>` : x.noBed ? '<span class="badge b-urg">Без места</span>' : '<span class="muted small">дома</span>'}</td><td data-l="Сменщик" class="small muted">${m ? esc(m.name) : '—'}</td></tr>`;
        })
        .join('') ||
      '<tr><td colspan="7" class="empty">Нет сотрудников по выбранным фильтрам</td></tr>'
    }
    </tbody></table></div></div></div>`
  );
};

CH.peopleQ = v => {
  K.pq = v;
  clearTimeout(CH._pq);
  CH._pq = setTimeout(() => {
    refresh();
    const i = document.getElementById('pqi');
    if (i) {
      i.focus();
      i.setSelectionRange(v.length, v.length);
    }
  }, 250);
};
A.setPCamp = d => {
  K.pcamp = d.v;
  refresh();
};
A.setPSt = d => {
  K.pst = d.v;
  if (d.v !== 'nobed' && location.hash.includes('?f=nobed')) {
    K.lastPeopleParam = '';
    history.replaceState(null, '', '#/kom/people');
  }
  refresh();
};
A.placeNoBed = d => {
  const x = ST.noBed.find(y => y.tab === d.t);
  if (!x) return;
  openModal(() => bedPicker(personFromRow(x), `Место для: ${esc(x.name)}`, esc(x.reason)));
};
A.openPerson = d => {
  const e = emp(d.t);
  if (!e) return;
  if (typeof ensureDocsLoaded === 'function') ensureDocsLoaded(e.tab);
  openDrawer(() => {
    const bed = whereIs(e.tab);
    const o = bed && ST.occ[bed];
    const m = emp(e.mate);
    const own = beds().filter(b => {
      const a = bedAssign(b);
      return a.a === e.tab || a.b === e.tab;
    });
    const L = allLists();
    const sched = Object.keys(L)
      .sort()
      .map(dd => ({
        d: dd,
        arr: L[dd].arr.some(x => x.tab === e.tab),
        dep: L[dd].dep.some(x => x.tab === e.tab),
      }))
      .filter(x => x.arr || x.dep);
    const tk = ST.tickets.filter(t => t.by === e.tab);
    return `<div class="modal-h"><div class="grow"><span class="caps acc">Таб. № ${esc(e.tab)}</span><h3 style="font-size:28px;font-weight:400;margin-top:6px">${esc(e.name)}</h3><p>${esc(e.dept)} · ${esc(e.pos)}</p></div><button class="ibtn" style="background:var(--surface2)" data-a="closeDrawer">${ic('x')}</button></div>
    <div class="chips"><span class="badge b-n">${CAMPS[e.camp]}</span><span class="badge ${e.shift === 'Н' ? 'b-dk' : 'b-n'}">${SHIFT[e.shift]} смена</span>${e.grp ? `<span class="badge b-n">Группа ${esc(e.grp)}</span>` : ''}${bed ? '<span class="badge b-done">На вахте</span>' : '<span class="badge b-out">Дома</span>'}</div>
    <div class="card" style="background:var(--surface2);padding:4px 16px">
      <div class="kv"><span>Сейчас</span><span>${bed ? `<b>${esc(bed)}</b>, ${ddmm(o.in)}–${ddmm(o.out)}` : 'дома'}</span></div>
      <div class="kv"><span>Закреплённая кровать</span><span>${own.map(b => esc(b.id)).join(', ') || '—'}</span></div>
      <div class="kv"><span>Сменщик</span><span>${m ? esc(m.name) + (whereIs(m.tab) ? ' · на вахте' : ' · дома') : '—'}</span></div>
      <div class="kv"><span>Пол</span><span>${e.sex === 'Ж' ? 'Женский' : 'Мужской'}</span></div>
    </div>
    <div class="row g8 wrap">${bed ? `<button class="btn w" data-a="openRoom" data-r="${esc(bedById(bed).room)}">Открыть комнату</button><button class="btn dk" data-a="moveP" data-b="${esc(bed)}">${ic('swap', 's')}Переселить</button>` : `<button class="btn dk" data-a="placeEmp" data-t="${esc(e.tab)}">${ic('plus', 's')}Заселить</button>`}</div>
    ${docsBlock(e.tab, true)}
    ${SERVER ? `<div class="row g8 wrap"><button class="btn w sm" data-a="issuePin" data-k="vah" data-id="${esc(e.tab)}">${ic('key', 's')}Выдать ПИН для входа</button><span class="xs muted">Новый ПИН заменит старый</span></div>` : ''}
    <div><div class="caps muted" style="margin-bottom:6px">График по спискам отдела кадров</div>${sched.length ? sched.map(x => `<div class="kv"><span style="color:var(--fg)">${isoToRu(x.d)}</span><span>${x.arr ? '<span class="badge b-y">Заезд</span>' : ''} ${x.dep ? '<span class="badge b-n">Выезд</span>' : ''}</span></div>`).join('') : '<div class="small muted">Нет в ближайших списках</div>'}</div>
    <div><div class="caps muted" style="margin-bottom:6px">Заявки</div>${tk.length ? tk.map(ticketRow).join('') : '<div class="small muted">Нет</div>'}</div>`;
  });
};
A.placeEmp = d => {
  const e = emp(d.t);
  openModal(() =>
    bedPicker(personFromEmp(e), `Заселить: ${esc(e.name)}`, 'Ранний заезд, командировка или замена')
  );
};

/* ---------- ГОСТИ ---------- */
P.guests = () => {
  const G = Object.values(BASE.guests).map(g => ({ g, s: ST.gst[g.id] }));
  const tabs = {
    in: G.filter(x => x.s.st === 'in'),
    booked: G.filter(x => x.s.st === 'booked').sort((a, b) => a.g.in.localeCompare(b.g.in)),
    out: G.filter(x => x.s.st === 'out'),
  };
  const list = tabs[K.gtab];
  const today = G.filter(x => x.s.st === 'booked' && x.g.in <= ST.today);
  const freeP4 = stats(r => r.k === 'П4').free;
  const freeW = beds().filter(
    b => room(b.room).women && !ST.occ[b.id] && roomStatus(b.room) !== 'rep'
  ).length;
  return (
    topbar(
      'Гости и подрядчики',
      `Корпус П4 · женщины на женском этаже П3 · свободно в П4: ${freeP4}, на женском этаже: ${freeW}`,
      ''
    ) +
    `<div class="page">
    ${today.length ? `<div class="card yel"><div class="card-h"><h3>Заезд сегодня и просроченные</h3></div>${today.map(x => guestRow(x)).join('')}</div>` : ''}
    <div class="card"><div class="tabs-u" style="margin-bottom:8px">${[
      ['in', 'Проживают'],
      ['booked', 'Ожидаются'],
      ['out', 'Выехали'],
    ]
      .map(
        ([v, l]) =>
          `<button class="${K.gtab === v ? 'on' : ''}" data-a="setGTab" data-v="${v}">${l}<small>${tabs[v].length}</small></button>`
      )
      .join('')}</div>
    ${list.map(x => guestRow(x)).join('') || '<div class="empty">Нет гостей</div>'}</div></div>`
  );
};

function guestRow({ g, s }) {
  return `<div class="li"><span class="ava sm ${g.sex === 'Ж' ? '' : 'h'}">${esc(ini(g.name))}</span><div class="grow small"><b style="font-weight:500">${esc(g.name)}</b> · ${esc(g.id)}<div class="xs muted">${esc(g.org)} · ${esc(g.purpose)} · ${ddmm(g.in)}–${ddmm(g.out)}${g.sex === 'Ж' ? ' · женский этаж П3' : ''}</div></div>
  ${s.st === 'in' ? `<b class="num">${esc(s.bed)}</b><button class="btn w sm" data-a="gOut" data-g="${esc(g.id)}">Выезд</button>` : s.st === 'booked' ? `<button class="btn dk sm" data-a="gIn" data-g="${esc(g.id)}">Заселить</button>` : '<span class="badge b-out">Выехал</span>'}</div>`;
}

A.setGTab = d => {
  K.gtab = d.v;
  refresh();
};
A.gIn = d => {
  const g = guestBy(d.g);
  const p = personFromGuest(g);
  const c = findBeds(p, ST, true)[0] || findBeds(p, ST, false)[0];
  if (!c) return toast('Свободных мест для гостя нет', true);
  openModal(
    () =>
      `${modalHead('Заселить гостя', esc(g.name) + ' · ' + esc(g.org))}<div class="card" style="background:var(--surface2)"><div class="caps muted">Система предлагает</div><div class="num" style="font-size:40px">${esc(c.b.id)}</div><div class="small muted">${g.sex === 'Ж' ? 'Женский этаж П3' : 'Корпус П4'} · до ${isoToRu(g.out)}</div></div><div class="modal-f"><button class="btn w" data-a="gInPick" data-g="${esc(g.id)}">Выбрать другое</button><button class="btn p" data-a="placeTo" data-p="G:${esc(g.id)}" data-b="${esc(c.b.id)}">Заселить на ${esc(c.b.id)}</button></div>`
  );
};
A.gInPick = d => {
  const g = guestBy(d.g);
  openModal(() => bedPicker(personFromGuest(g), 'Место для гостя', esc(g.name)));
};
A.gOut = d => {
  const b = ST.gst[d.g].bed;
  doAct(
    'evict',
    { bed: b, reason: 'Выезд гостя' },
    () => evict(b, WHO, 'Выезд гостя'),
    'Гость выехал, комната отправлена на уборку'
  );
};

/* ---------- ИНВЕНТАРЬ ---------- */
P.inventory = () => {
  const broken = [];
  Object.entries(ST.inv).forEach(([rid, items]) =>
    items.forEach(it => {
      if (it.st !== 'ok') broken.push({ rid, it });
    })
  );
  const q = K.invQ.trim().toUpperCase();
  const r = q && room(q);
  return (
    topbar(
      'Инвентарь',
      'Имущество по номерам, поломки и история',
      `<div class="search" style="width:260px">${ic('search', 's')}<input id="iq" placeholder="Номер комнаты, например П3-207" value="${esc(K.invQ)}" data-in="invQ"></div>`
    ) +
    `<div class="page"><div class="grid g2" style="align-items:start">
    <div class="card"><div class="card-h"><h3>Сломано и в ремонте</h3><span class="badge b-urg">${broken.length}</span></div>${broken.map(({ rid, it }) => `<div class="li click" data-a="invRoom" data-r="${esc(rid)}"><span class="rm">${esc(rid)}</span><div class="grow small">${esc(it.name)}<div class="xs muted">${esc(it.log[0]?.text || '')} · ${esc(dt(it.log[0]?.t))}</div></div><span class="badge ${it.st === 'broken' ? 'b-urg' : 'b-work'}">${it.st === 'broken' ? 'Сломано' : 'В ремонте'}</span></div>`).join('') || '<div class="empty">Всё в порядке</div>'}</div>
    <div class="card">${r ? invRoomCard(r) : `<div class="empty">${ic('box', 'l')}<div style="margin-top:8px">Введите номер комнаты, чтобы увидеть имущество, историю поломок и кто жил в номере</div></div>`}</div>
    </div></div>`
  );
};

function invRoomCard(r) {
  const inv = inventory(r.id);
  const hist = ST.hist[r.id] || [];
  const cur = bedsOf(r.id)
    .map(b => ST.occ[b.id])
    .filter(Boolean);
  const ridEsc = esc(r.id);
  return `<div class="card-h"><h3 class="num">${ridEsc}</h3><span class="xs muted">${CAMPS[r.camp]}, ${r.floor} этаж</span><button class="btn ghost right small" data-a="openRoom" data-r="${ridEsc}">Карточка комнаты</button></div>
  ${inv
    .map(
      it =>
        `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="row"><span class="grow">${esc(it.name)}${it.qty > 1 ? ' × ' + it.qty : ''}</span><select class="sel" style="height:32px;font-size:13px;width:auto;padding:0 32px 0 10px;border-radius:10px" data-ch="invSt" data-r="${ridEsc}" data-i="${esc(it.id)}">${[
          ['ok', 'В норме'],
          ['broken', 'Сломано'],
          ['repair', 'В ремонте'],
        ]
          .map(([v, l]) => `<option value="${v}" ${it.st === v ? 'selected' : ''}>${l}</option>`)
          .join('')}</select></div>${
          (it.log || []).length
            ? `<div class="xs muted" style="margin-top:4px">${it.log
                .slice(0, 3)
                .map(l => `${esc(dt(l.t))}: ${esc(l.text)}`)
                .join(' · ')}</div>`
            : ''
        }</div>`
    )
    .join('')}
  <div class="caps muted" style="margin:16px 0 6px">Кто жил в номере</div>
  ${cur.map(o => `<div class="kv"><span style="color:var(--fg)">${esc(o.name)}</span><span class="badge b-done">сейчас</span></div>`).join('')}
  ${hist.map(h => `<div class="kv"><span style="color:var(--fg)">${esc(h.name)}</span><span class="muted">${ddmm(h.in)} – ${ddmm(h.out)}</span></div>`).join('') || (cur.length ? '' : '<div class="small muted">Нет записей</div>')}`;
}

CH.invQ = v => {
  K.invQ = v;
  clearTimeout(CH._iq);
  CH._iq = setTimeout(() => {
    refresh();
    const i = document.getElementById('iq');
    if (i) {
      i.focus();
      i.setSelectionRange(v.length, v.length);
    }
  }, 300);
};
A.invRoom = d => {
  K.invQ = d.r;
  refresh();
};

/* ---------- СПОРТ (обзор коменданта и руководителя, раздельный день по ролям) ---------- */
P.sport = () => sportOverview('kom');
function sportOverview(role) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(ST.today, i));
  const sel = K.sdayByRole[role] || ST.today;
  const sess = sessionsOn(sel);
  return (
    topbar('Спорт', 'Фитнес-залы обоих лагерей, футбол и волейбол в Пионерском', '') +
    `<div class="page"><div class="days">${days.map(d => `<button class="day ${d === sel ? 'on' : ''}" data-a="setSDay" data-role="${esc(role)}" data-d="${esc(d)}">${WD[wdIdx(d)]}<b>${d.slice(8)}</b></button>`).join('')}</div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><div class="card-h"><h3>Занятия</h3><span class="more">${longDate(sel)}</span></div>
      <div class="tbl-wrap"><table class="tbl resp"><thead><tr><th>Время</th><th>Объект</th><th>Лагерь</th><th>Записано</th><th>Пришли</th></tr></thead><tbody>${sess
        .map(s => {
          const n = regsOf(s.key).length;
          const a = (ST.att[s.key] || []).length;
          return `<tr><td data-l="Время" class="num">${s.start}–${s.end}</td><td data-l="Объект">${esc(s.name)}<div class="xs muted">${esc(s.type)} · ${esc(s.instr)}</div></td><td data-l="Лагерь" class="small">${s.camp === 'П' ? 'Пионерский' : '2700'}</td><td data-l="Записано"><b class="${n >= s.cap ? 'bad-c' : ''}">${n}</b><span class="muted"> / ${s.cap}</span>${(ST.wait[s.key] || []).length ? `<div class="xs acc">ожидают ${(ST.wait[s.key] || []).length}</div>` : ''}</td><td data-l="Пришли">${sessionPast(s) || a ? a : '<span class="muted">—</span>'}</td></tr>`;
        })
        .join('')}</tbody></table></div></div>
      <div class="card"><div class="card-h"><h3>Брони площадок</h3></div>${FIELDS.map(
        f =>
          `<div style="margin-bottom:16px"><div class="row small"><b style="font-weight:500">${esc(f.name)}</b><span class="xs muted right">07:00–23:00</span></div>${timeline(f.id, sel)}${fieldBusy(
            f.id,
            sel
          )
            .map(
              x =>
                `<div class="slot ${x.kind === 'sec' ? '' : 'busy'}"><span class="tm">${x.start}–${x.end}</span><div class="info">${x.kind === 'sec' ? esc(x.title) : esc(x.byName)}<small>${x.kind === 'sec' ? esc(x.people) : `${x.people} чел. · «${esc(x.comment)}»`}</small></div>${x.kind === 'book' && role === 'kom' ? `<button class="btn danger sm" data-a="cancelBook" data-id="${esc(x.id)}">Отменить</button>` : ''}</div>`
            )
            .join('')}</div>`
      ).join('')}</div>
    </div></div>`
  );
}

function timeline(field, date, mine) {
  const busy = fieldBusy(field, date);
  const S0 = 7 * 60;
  const S1 = 23 * 60;
  return `<div class="tline">${busy.map(x => `<i class="${x.kind === 'sec' ? 'sec' : x.by === mine ? 'mine' : ''}" style="left:${((toMin(x.start) - S0) / (S1 - S0)) * 100}%;width:${((toMin(x.end) - toMin(x.start)) / (S1 - S0)) * 100}%" title="${esc(x.start)}–${esc(x.end)}"></i>`).join('')}</div><div class="tline-l"><span>07:00</span><span>11:00</span><span>15:00</span><span>19:00</span><span>23:00</span></div>`;
}

A.setSDay = d => {
  K.sdayByRole[d.role || SES.role || 'kom'] = d.d;
  refresh();
};
A.cancelBook = d =>
  doAct('cancelBooking', { id: d.id }, () => cancelBooking(d.id, WHO, true), 'Бронь отменена');

/* ---------- КОРПУСА ---------- */
P.korpus = () =>
  `${topbar('Корпуса и комнаты', 'Каждый год строятся новые блоки. Добавьте корпус, и его комнаты сразу появятся в номерном фонде и расселении.', `<button class="btn p" data-a="addKorpus">${ic('plus')}Добавить корпус</button>`)}
  <div class="page"><div class="card pad0"><div class="tbl-wrap"><table class="tbl resp"><thead><tr><th>Корпус</th><th>Лагерь</th><th>Назначение</th><th>Комнат</th><th>Мест</th><th>Занято</th><th>Ремонт</th></tr></thead><tbody>
  ${korpuses()
    .map(k => {
      const rs = rooms().filter(r => r.k === k);
      const st = stats(r => r.k === k);
      return `<tr class="click" data-a="goKorpus" data-k="${esc(k)}"><td data-l="Корпус"><b>${esc(k)}</b></td><td data-l="Лагерь">${CAMPS[rs[0].camp]}</td><td data-l="Назначение" class="small muted">${esc(korpusInfo(k))}</td><td data-l="Комнат">${rs.length}</td><td data-l="Мест">${rs.reduce((s, r) => s + r.places, 0)}</td><td data-l="Занято">${st.busy} <span class="xs muted">${st.pct}%</span></td><td data-l="Ремонт">${st.rep || '—'}</td></tr>`;
    })
    .join('')}
  </tbody></table></div></div></div>`;

A.goKorpus = d => {
  K.korpus = d.k;
  K.camp = rooms().find(r => r.k === d.k).camp;
  go('#/kom/fund');
};
A.addKorpus = () =>
  openModal(
    () => `${modalHead('Новый корпус', 'Например, трёхэтажный блок на 100 номеров в Пионерском')}
  <form data-f="addKorpus" class="col"><div class="grid g2"><label class="fld"><span>Название</span><input class="inp" name="k" value="П5" required></label><label class="fld"><span>Лагерь</span><select class="sel" name="camp"><option value="П">Пионерский лагерь</option><option value="Л">Лагерь 2700</option></select></label></div>
  <label class="fld"><span>Кто живёт</span><input class="inp" name="info" value="Новый блок: фабрика и энергетика"></label>
  <div class="grid g3"><label class="fld"><span>Этажей</span><input class="inp" type="number" name="floors" value="3" min="1" max="9"></label><label class="fld"><span>Комнат на этаже</span><input class="inp" type="number" name="per" value="34" min="1" max="60"></label><label class="fld"><span>Мест в комнате</span><input class="inp" name="places" value="2" pattern="\\d{1,2}(\\s*,\\s*\\d{1,2})*" title="Число или ряд чисел через запятую"></label></div>
  <div class="xs muted">Если комнаты разные, перечислите через запятую, например «2, 2, 3, 4»: ряд повторяется по этажу. Потом вместимость любой комнаты меняется в её карточке.</div>
  <label class="fld"><span>Женские этажи (через запятую)</span><input class="inp" name="women" placeholder="например, 2"></label>
  <div class="modal-f"><button type="button" class="btn w" data-a="closeModal">Отмена</button><button class="btn p">Создать корпус</button></div></form>`
  );

F.addKorpus = async d => {
  const k = d.k.trim().toUpperCase();
  if (!k) return;
  const places = String(d.places)
    .split(',')
    .map(x => +x.trim())
    .filter(Boolean);
  if (!places.length || places.some(x => x < 1 || x > 12)) {
    return toast('Мест в комнате: от 1 до 12', true);
  }
  const a = {
    k,
    camp: d.camp,
    info: d.info,
    floors: +d.floors,
    perFloor: +d.per,
    places,
    womenFloors: (d.women || '')
      .split(',')
      .map(x => +x.trim())
      .filter(Boolean),
  };
  const r = await act('addKorpus', a, () => {
    const n = addKorpus(a, WHO);
    return n ? { ok: true, n } : { ok: false, msg: 'Комнаты с такими номерами уже есть' };
  });
  if (!r.ok) return toast(r.msg, true);
  closeModal();
  K.korpus = k;
  K.camp = d.camp;
  toast(`Корпус ${k}: добавлено ${pn(r.n, 'комната', 'комнаты', 'комнат')}`);
  go('#/kom/fund');
};

/* ---------- МАСТЕРА ---------- */
P.masters = () =>
  `${topbar('Мастера', 'Сантехники, электрики и другие. Своих компьютеров у них нет, заявки назначает комендант, мастер может открыть их с телефона.', `<button class="btn p" data-a="addMaster">${ic('plus')}Добавить мастера</button>`)}
  <div class="page"><div class="grid g3">${ST.masters
    .map(m => {
      const w = ST.tickets.filter(t => t.master === m.id && t.st === 'work');
      const d = ST.tickets.filter(t => t.master === m.id && t.st === 'done');
      return `<div class="card"><div class="row"><span class="ava dk">${esc(ini(m.name))}</span><div class="grow"><b style="font-weight:500">${esc(m.name)}</b><div class="small muted">${esc(m.spec)}</div></div></div><div class="chips" style="margin:14px 0">${m.cats.map(c => `<span class="badge b-n">${esc(c)}</span>`).join('')}</div><div class="row g16"><div><div class="num" style="font-size:28px">${w.length}</div><div class="xs muted">в работе</div></div><div><div class="num" style="font-size:28px">${d.length}</div><div class="xs muted">выполнено</div></div></div>${w.map(t => `<div class="li click" data-a="openTicket" data-id="${esc(t.id)}"><span class="rm">${esc(t.room)}</span><div class="grow xs">${esc(t.text)}</div></div>`).join('')}</div>`;
    })
    .join('')}</div></div>`;

A.addMaster = () =>
  openModal(
    () =>
      `${modalHead('Новый мастер')}<form data-f="addMaster" class="col"><label class="fld"><span>ФИО</span><input class="inp" name="name" required></label><label class="fld"><span>Специальность</span><input class="inp" name="spec" value="Сантехник"></label><label class="fld"><span>Категории заявок</span><select class="sel" name="cat">${TICKET_CATS.map(c => `<option>${esc(c)}</option>`).join('')}</select></label><div class="modal-f"><button class="btn p">Добавить</button></div></form>`
  );

F.addMaster = async d => {
  const res = await doAct(
    'addMaster',
    { name: d.name.trim(), spec: d.spec.trim(), cat: d.cat },
    () => addMaster({ name: d.name.trim(), spec: d.spec.trim(), cat: d.cat }, WHO),
    SERVER ? 'Мастер добавлен. Учётную запись для входа создаёт руководитель' : 'Мастер добавлен'
  );
  if (res) closeModal();
};

/* ---------- ЖУРНАЛ ---------- */
P.log = () =>
  `${topbar('Журнал действий', 'Кто, когда и что изменил. Записи хранятся на сервере лагеря.')}
  <div class="page"><div class="card">${ST.log.map(l => `<div class="li"><span class="xs muted nowrap" style="width:110px">${esc(dt(l.t))}</span><span class="badge b-n">${esc(l.who)}</span><div class="grow small">${esc(l.text)}</div></div>`).join('') || '<div class="empty">Пусто</div>'}</div></div>`;
