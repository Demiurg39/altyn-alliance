'use strict';
/* =====================================================================
   ВАХТОВИК и ГОСТЬ — сайт с мобильной версией.
   ===================================================================== */
const V = {
  tab: 'sess',
  day: '',
  cat: '',
  text: '',
  photos: [],
  urgent: null,
  otherRoom: '',
  field: 'П:Футбол',
};

function me() {
  if (SES.role === 'gst') {
    const g = guestBy(SES.id);
    const s = ST.gst[g.id];
    return {
      kind: 'G',
      id: g.id,
      name: g.name,
      first: g.name.split(' ')[1] || g.name,
      camp: 'П',
      shift: '',
      bed: s.bed,
      occ: s.bed ? ST.occ[s.bed] : null,
      g,
      notif: 'g:' + g.id,
    };
  }
  const e = emp(SES.id);
  const bed = whereIs(e.tab);
  return {
    kind: 'E',
    id: e.tab,
    name: e.name,
    first: e.name.split(' ')[1] || e.name,
    camp: e.camp,
    shift: e.shift,
    bed,
    occ: bed ? ST.occ[bed] : null,
    e,
    notif: 'tab:' + e.tab,
  };
}

function nextArrival(tab) {
  const L = allLists();
  return Object.keys(L)
    .sort()
    .find(d => d >= ST.today && L[d].arr.some(x => x.tab === tab));
}

function greet() {
  const h = Math.floor(toMin(nowTime()) / 60);
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
}

function shiftHint(shift) {
  if (!shift) return '';
  const now = toMin(nowTime());
  const st = shift === 'Д' ? 480 : 1200;
  const onShift = overlapsShift(shift, nowTime(), fromMin(toMin(nowTime()) + 1));
  if (onShift) return 'сейчас на смене';
  let d = st - now;
  if (d < 0) d += 1440;
  return d < 120 ? `смена через ${pn(d, 'минуту', 'минуты', 'минут')}` : `смена в ${fromMin(st)}`;
}

PAGES.vah = {
  role: 'vah',
  layout: 'site',
  title: 'Вахтовик',
  user: () => {
    const e = emp(SES.id);
    return { name: e.name, short: e.name.split(' ')[1], role: `Таб. № ${e.tab} · ${e.pos}` };
  },
  nav: [
    { id: 'home', label: 'Главная', icon: 'home' },
    {
      id: 'tickets',
      label: 'Заявки',
      icon: 'wrench',
      count: () => ST.tickets.filter(t => t.by === SES.id && tOpen(t)).length || '',
    },
    { id: 'sport', label: 'Спорт', icon: 'sport' },
    { id: 'profile', label: 'Профиль', icon: 'user' },
  ],
  pages: {},
  after: page => {
    if (page === 'profile' && typeof ensureDocsLoaded === 'function') {
      ensureDocsLoaded(SES.id);
    }
  },
};

PAGES.gst = {
  role: 'gst',
  layout: 'site',
  title: 'Гость',
  user: () => {
    const g = guestBy(SES.id);
    return { name: g.name, short: g.name.split(' ')[1], role: `Гость · бронь ${g.id}` };
  },
  nav: [
    { id: 'home', label: 'Главная', icon: 'home' },
    {
      id: 'tickets',
      label: 'Заявки',
      icon: 'wrench',
      count: () => ST.tickets.filter(t => t.by === SES.id && tOpen(t)).length || '',
    },
    { id: 'sport', label: 'Спортзал', icon: 'sport' },
    { id: 'info', label: 'Памятка', icon: 'info' },
  ],
  pages: {},
};

const PV = PAGES.vah.pages;
const PG = PAGES.gst.pages;

/* ---------- ГЛАВНАЯ вахтовика ---------- */
PV.home = () => {
  const u = me();
  const e = u.e;
  const r = u.bed && room(bedById(u.bed).room);
  const mate = emp(e.mate);
  const mateBed = mate && whereIs(mate.tab);
  const myT = ST.tickets.filter(t => t.by === u.id);
  const active = myT.find(t => tOpen(t));
  const today = sessionsOn(ST.today, u.camp);
  const na = nextArrival(u.id);
  const own = beds().find(b => {
    const a = bedAssign(b);
    return a.a === u.id || a.b === u.id;
  });
  const total = u.occ ? Math.max(1, daysBetween(u.occ.in, u.occ.out)) : 15;
  const day = u.occ ? Math.max(1, Math.min(total, daysBetween(u.occ.in, ST.today) + 1)) : 0;
  const books = ST.books.filter(b => b.by === u.id && b.date >= ST.today);
  const myRegs = upcomingRegs(u.id).slice(0, 3);
  return `<div class="row wrap"><div class="hero-t">${greet()}, ${esc(u.first)}<br><span>${u.bed ? shiftHint(u.shift) : 'вы сейчас дома'}</span></div></div>
  <div class="grid split-main" style="grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:start">
    <div class="col g16">
      ${
        u.bed
          ? `<div class="mybed"><div class="deco"><i class="plus"></i><i class="plus"></i></div><div class="caps">Моё место</div>
        <div class="rn">${esc(r.id)}</div><div class="loc">Кровать ${esc(u.bed.split('-')[2])} · ${CAMPS[r.camp]}, корпус ${esc(r.k)}, ${r.floor} этаж</div>
        <div class="cells"><div class="cell"><small>Смена</small>${SHIFT[u.shift]}<br>${SHIFT_T[u.shift]}</div><div class="cell"><small>Сменщик · ${mateBed ? 'на вахте' : 'дома'}</small>${mate ? mate.name.split(' ').map(esc).join('<br>') : '—'}</div></div>
        <div style="margin-top:16px"><div class="row xs" style="color:var(--ga);margin-bottom:6px"><span>Вахта ${ddmm(u.occ.in)} – ${ddmm(u.occ.out)}</span><span class="right">день ${day} из ${total}</span></div><div class="bar"><i style="width:${(day / total) * 100}%;background:var(--y)"></i></div></div>
      </div>`
          : `<div class="mybed"><div class="caps">Межвахта</div><div class="rn" style="font-size:44px">${na ? 'Заезд ' + ddmm(na) : 'Дома'}</div><div class="loc">${na ? `${WD_FULL[wdIdx(na)]}, ${longDate(na)}. Вахтовый автобус из Бишкека.` : 'Ближайшего заезда нет в загруженных списках.'}</div>
        <div class="cells"><div class="cell"><small>Закреплённая кровать</small>${own ? esc(own.id) : 'назначит комендант'}</div><div class="cell"><small>Сменщик</small>${mate ? esc(mate.name) + (mateBed ? '<br><span class="xs" style="color:var(--y)">сейчас на ' + esc(mateBed) + '</span>' : '') : '—'}</div></div></div>`
      }
      <div class="grid g2 keep2">
        <button class="act y" data-a="go" data-h="#/${SES.role}/tickets?new=1"><span class="ic">${ic('wrench')}</span><span>Сообщить о поломке<small>Фото и номер комнаты</small></span></button>
        <button class="act" data-a="go" data-h="#/${SES.role}/sport"><span class="ic">${ic('sport')}</span><span>Спорт и площадки<small>Сегодня ${pn(today.length, 'занятие', 'занятия', 'занятий')}</small></span></button>
      </div>
    </div>
    <div class="col g16">
      ${active ? ticketMini(active) : ''}
      <div class="card"><div class="card-h"><h3>Спорт сегодня</h3><span class="more" data-a="go" data-h="#/${SES.role}/sport">Расписание ${ic('arrow', 's')}</span></div>
        ${today.length ? today.map(s => sessRow(s, u)).join('') : '<div class="empty">Сегодня занятий нет</div>'}</div>
      ${myRegs.length || books.length ? `<div class="card"><div class="card-h"><h3>Мои записи</h3></div>${myRegs.map(s => `<div class="li"><span class="rm" style="width:auto;padding:6px 10px">${ddmm(s.date)} ${s.start}</span><div class="grow small">${esc(s.name)}<div class="xs muted">${esc(s.type)}</div></div></div>`).join('')}${books.map(b => `<div class="li"><span class="rm" style="width:auto;padding:6px 10px">${ddmm(b.date)} ${b.start}</span><div class="grow small">${esc(FIELDS.find(f => f.id === b.field).name)}<div class="xs muted">бронь · ${b.people} чел.</div></div></div>`).join('')}</div>` : ''}
      ${noticesCard(u)}
    </div>
  </div>`;
};

function upcomingRegs(id) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(ST.today, i);
    sessionsOn(d).forEach(s => {
      if (regsOf(s.key).some(x => x.id === id) && !sessionPast(s)) out.push(s);
    });
  }
  return out;
}

function noticesCard(u) {
  const n = myNotif(u.notif).slice(0, 3);
  return `<div class="card"><div class="card-h"><h3>Уведомления</h3>${n.length ? `<span class="more" data-a="notifs">Все ${ic('arrow', 's')}</span>` : ''}</div>${n.map(x => `<div class="li"><span class="dot ${x.read ? '' : 'o'}" style="${x.read ? 'background:var(--line);box-shadow:none' : ''}"></span><div class="grow small">${esc(x.text)}<div class="xs muted">${esc(dt(x.t))}</div></div></div>`).join('') || '<div class="small muted">Новых уведомлений нет</div>'}</div>`;
}

function ticketMini(t) {
  const steps = t.st === 'done' || t.st === 'rej' ? 3 : t.st === 'work' ? 2 : 1;
  const m = t.master && masterBy(t.master);
  return `<button class="card" style="text-align:left" data-a="myTicket" data-id="${esc(t.id)}"><div class="card-h" style="margin-bottom:8px"><h3>Заявка № ${t.no}</h3><span class="right">${tBadge(t)}</span></div>
    <div class="small">${esc(t.text)}</div><div class="xs muted" style="margin-top:4px">${m ? `Назначен ${esc(m.spec.toLowerCase())} · ${esc(m.name)}` : 'Комендант получил заявку'}</div>
    <div class="track" style="margin:14px 0 6px"><i class="${steps >= 1 ? 'on' : ''}"></i><i class="${steps >= 2 ? 'on' : ''}"></i><i class="${steps >= 3 ? 'on' : ''}"></i></div>
    <div class="row xs muted" style="justify-content:space-between"><span>Принята</span><span>Мастер назначен</span><span>${t.st === 'rej' ? 'Отклонена' : 'Выполнено'}</span></div></button>`;
}

function sessRow(s, u, full) {
  const regs = regsOf(s.key);
  const n = regs.length;
  const mine = regs.some(x => x.id === u.id);
  const wl = ST.wait[s.key] || [];
  const wpos = wl.findIndex(x => x.id === u.id) + 1;
  const past = sessionPast(s);
  const clash = u.shift && overlapsShift(u.shift, s.start, s.end);
  const away = u.kind === 'E' && !u.bed;
  const skEsc = esc(s.key);
  let btn;
  if (past) btn = '<span class="xs muted">Прошло</span>';
  else if (mine)
    btn = `<button class="btn w sm" data-a="unreg" data-k="${skEsc}">Отменить</button>`;
  else if (wpos)
    btn = `<button class="btn w sm" data-a="unwait" data-k="${skEsc}">Ожидание · ${wpos}</button>`;
  else if (away) btn = '<span class="xs muted">Вы не на вахте</span>';
  else if (clash) btn = '<span class="xs muted">Во время смены</span>';
  else if (n >= s.cap)
    btn = `<button class="btn ol sm" data-a="wait" data-k="${skEsc}">В лист ожидания</button>`;
  else btn = `<button class="btn dk sm" data-a="reg" data-k="${skEsc}">Записаться</button>`;
  return `<div class="sess ${past || (clash && !mine) ? 'off' : ''}"><div class="tm">${s.start}<small>${s.end}</small></div><div class="info">${esc(s.name)}${mine ? ' <span class="badge b-done">Вы идёте</span>' : ''}<small>${esc(s.type)}${full ? ' · ' + esc(s.instr) : ''} · ${n >= s.cap ? 'мест нет' : `свободно ${s.cap - n} из ${s.cap}`}</small><div style="margin-top:6px;max-width:220px">${capBar(n, s.cap)}</div></div>${btn}</div>`;
}

const findSess = key => sessByKey(key);
async function pAct(name, args, local, okMsg) {
  const r = await act(name, args, local);
  if (r && r.ok === false) toast(r.msg || 'Не удалось', true);
  else if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg);
  refresh();
  return r;
}

A.reg = d => {
  const u = me();
  const s = findSess(d.k);
  const clash = upcomingRegs(u.id).find(
    x =>
      x.date === s.date &&
      x.key !== s.key &&
      toMin(x.start) < toMin(s.end) &&
      toMin(x.end) > toMin(s.start)
  );
  if (clash) return toast(`Вы уже записаны на ${clash.name.toLowerCase()} в ${clash.start}`, true);
  pAct(
    'register',
    { key: d.k },
    () => register(s, u.id, u.name),
    `Вы записаны: ${s.name}, ${ddmm(s.date)} в ${s.start}`
  );
};
A.unreg = d => {
  const u = me();
  pAct('unregister', { key: d.k }, () => unregister(findSess(d.k), u.id), 'Запись отменена');
};
A.wait = d => {
  const u = me();
  pAct(
    'joinWait',
    { key: d.k },
    () => ({ ok: true, pos: joinWait(findSess(d.k), u.id, u.name) }),
    r => `Вы в листе ожидания, место ${r.pos}. Сообщим, если освободится`
  );
};
A.unwait = d =>
  pAct(
    'leaveWait',
    { key: d.k },
    () => leaveWait(findSess(d.k), me().id),
    'Вы вышли из листа ожидания'
  );

/* ---------- ЗАЯВКИ (вахтовик и гость) ---------- */
function ticketsPage(pr) {
  const u = me();
  if (pr.new) return newTicketForm(u);
  const mine = ST.tickets.filter(t => t.by === u.id);
  return `<div class="row wrap"><div class="hero-t">Мои заявки</div><button class="btn p lg right" data-a="go" data-h="#/${SES.role}/tickets?new=1">${ic('plus')}Новая заявка</button></div>
  <div class="card" style="background:var(--pend)"><div class="row top"><span class="ai" style="background:#fff">ИИ</span><div class="small">Опишите поломку своими словами. Система сама определит категорию и срочность, комендант сразу назначит мастера. Писать в WhatsApp больше не нужно.</div></div></div>
  <div class="grid g2">${mine.map(t => ticketMini(t)).join('') || '<div class="card empty">Заявок пока нет</div>'}</div>`;
}
PV.tickets = ticketsPage;
PG.tickets = ticketsPage;

A.myTicket = d =>
  openDrawer(() => {
    const t = ST.tickets.find(x => x.id === d.id);
    if (!t) return '<div class="empty">Заявка не найдена</div>';
    return `<div class="modal-h"><div class="grow"><span class="caps acc">Заявка № ${t.no}</span><h3 style="font-size:40px;margin-top:6px" class="num">${esc(t.room)}</h3></div><button class="ibtn" style="background:var(--surface2)" data-a="closeDrawer">${ic('x')}</button></div>${ticketView(t, 'author')}${t.st === 'done' ? `<button class="btn w" data-a="myReopen" data-id="${esc(t.id)}">Не исправлено, вернуть в работу</button>` : ''}`;
  });
A.myReopen = d => {
  closeDrawer();
  pAct(
    'tenantReopen',
    { id: d.id },
    () => tenantReopen(d.id, me().id, me().name),
    'Заявка возвращена в работу'
  );
};

function newTicketForm(u) {
  const myRoom = u.bed ? bedById(u.bed).room : '';
  const ai = V.text.length > 3 ? classify(V.text) : null;
  const cat = V.cat || (ai && ai.cat) || '';
  return `<div class="row"><button class="ibtn" data-a="go" data-h="#/${SES.role}/tickets">${ic('left')}</button><div class="hero-t" style="font-size:32px">Новая заявка</div></div>
  <form data-f="newTicket" class="grid split-main" style="grid-template-columns:minmax(0,1fr) 360px;align-items:start">
    <div class="col g16">
      <div class="card"><div class="row small muted" style="margin-bottom:10px">Где<span class="right">${myRoom ? `<button type="button" class="btn ghost small" data-a="tRoomOther">${V.otherRoom !== '' ? 'Моя комната' : 'Другое место'}</button>` : ''}</span></div>
        ${
          myRoom && V.otherRoom === ''
            ? `<div class="row"><span class="num" style="font-size:36px">${esc(myRoom)}</span><div class="small muted">${CAMPS[room(myRoom).camp]}<br>корпус ${esc(room(myRoom).k)}, ${room(myRoom).floor} этаж</div></div><input type="hidden" name="room" value="${esc(myRoom)}">`
            : `<input class="inp" name="room" list="rl" placeholder="Номер комнаты, например П2-214" value="${esc(V.otherRoom === ' ' ? '' : V.otherRoom)}" data-in="tRoom" required><datalist id="rl">${rooms()
                .filter(r => r.camp === u.camp)
                .map(r => `<option value="${esc(r.id)}">`)
                .join('')}</datalist>`
        }</div>
      <div class="card"><div class="small muted" style="margin-bottom:10px">Опишите, что случилось</div><textarea class="ta" name="text" data-in="tText" placeholder="Например: течёт кран в душе, вода на полу" required style="background:var(--surface2);border-color:transparent">${esc(V.text)}</textarea>
        <div id="aiBox" style="margin-top:12px">${aiBox(ai)}</div></div>
      <div class="card"><div class="small muted" style="margin-bottom:10px">Категория</div><div class="chips">${TICKET_CATS.map(c => `<button type="button" class="chip ${cat === c ? 'on' : ''}" data-a="tCat" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div></div>
      <div class="card"><div class="row small muted" style="margin-bottom:10px">Фото<span class="right">${V.photos.length} из 3</span></div><div class="row wrap g8">${V.photos
        .map((p, i) => {
          const sp = safePhotoUrl(p);
          return sp
            ? `<div style="position:relative"><img class="photo" src="${esc(sp)}" alt=""><button type="button" class="ibtn" style="position:absolute;top:4px;right:4px;width:28px;height:28px;border-radius:9px" data-a="tPhDel" data-i="${i}">${ic('x', 's')}</button></div>`
            : '';
        })
        .join(
          ''
        )}${V.photos.length < 3 ? `<label class="ph-add">${ic('camera', 'l')}<input type="file" accept="image/*" capture="environment" hidden data-ch="tPhoto" multiple></label>` : ''}</div></div>
    </div>
    <div class="col g16" style="position:sticky;top:90px">
      <div class="card dark"><div class="caps" style="color:var(--y)">Что увидит комендант</div><div class="num" style="font-size:32px;margin:10px 0 4px">${esc(V.otherRoom !== '' ? V.otherRoom.trim() || '—' : myRoom || '—')}</div><div class="small muted" id="aiPrev">${esc(cat || 'Категория не выбрана')}${ai && ai.urgent ? ' · срочно' : ''}</div><div class="small" style="margin-top:12px">${esc(u.name)}</div></div>
      <button class="btn p lg block">${ic('check')}Отправить коменданту</button>
      <div class="xs muted">Статус заявки придёт в уведомления. Комендант видит заявки в одном списке, они не теряются, как в чате.</div>
    </div>
  </form>`;
}

function aiBox(ai) {
  return ai
    ? `<div class="row g8 small"><span class="ai">ИИ</span>${esc(ai.cat)}${ai.urgent ? ' · <b class="bad-c" style="font-weight:500">срочно</b>' : ''}<span class="xs muted">определено по тексту</span></div>`
    : '<div class="xs muted">Категория и срочность определятся автоматически по описанию</div>';
}

CH.tText = v => {
  V.text = v;
  const ai = v.length > 3 ? classify(v) : null;
  document.getElementById('aiBox').innerHTML = aiBox(ai);
  const p = document.getElementById('aiPrev');
  if (p)
    p.textContent =
      (V.cat || (ai && ai.cat) || 'Категория не выбрана') + (ai && ai.urgent ? ' · срочно' : '');
  if (!V.cat && ai) {
    document
      .querySelectorAll('[data-a=tCat]')
      .forEach(b => b.classList.toggle('on', b.dataset.c === ai.cat));
  }
};
CH.tRoom = v => {
  V.otherRoom = v || ' ';
};
A.tCat = d => {
  V.cat = d.c;
  refresh();
};
A.tRoomOther = () => {
  V.otherRoom = V.otherRoom !== '' ? '' : ' ';
  refresh();
};
A.tPhDel = d => {
  V.photos.splice(+d.i, 1);
  refresh();
};
CH.tPhoto = async (v, el) => {
  for (const f of [...el.files].slice(0, 3 - V.photos.length)) {
    try {
      V.photos.push(await readPhoto(f));
    } catch {
      toast('Не удалось прочитать фото', true);
    }
  }
  refresh();
};
F.newTicket = async (d, form) => {
  const u = me();
  const rid = (d.room || '').trim().toUpperCase();
  if (!room(rid)) return toast('Нет такой комнаты', true);
  if (d.text.trim().length < 3) return toast('Опишите проблему', true);
  const ai = classify(d.text);
  const btn = form && form.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  const r = await act(
    'createTicket',
    { room: rid, text: d.text.trim(), cat: V.cat, photos: V.photos },
    () => ({
      ok: true,
      no: createTicket({
        room: rid,
        bed: u.bed && bedById(u.bed).room === rid ? u.bed : '',
        by: u.id,
        byName: u.name,
        cat: V.cat || ai.cat,
        text: d.text.trim(),
        urgent: ai.urgent,
        photos: V.photos,
      }).no,
    })
  );
  if (btn) btn.disabled = false;
  if (!r.ok) return toast(r.msg, true);
  Object.assign(V, { cat: '', text: '', photos: [], otherRoom: '' });
  toast(`Заявка № ${r.no} отправлена коменданту`);
  go(`#/${SES.role}/tickets`);
};

/* ---------- СПОРТ ---------- */
function sportPage() {
  const u = me();
  const days = Array.from({ length: 7 }, (_, i) => addDays(ST.today, i));
  if (!V.day || V.day < ST.today) V.day = ST.today;
  const sess = sessionsOn(V.day, u.camp).filter(s => u.kind === 'E' || s.name === 'Фитнес-зал');
  const objs = [...new Set(sess.map(s => s.obj))];
  const tabs =
    u.kind === 'G'
      ? [
          ['sess', 'Занятия'],
          ['mine', 'Мои записи'],
        ]
      : [
          ['sess', 'Занятия'],
          ['fields', 'Площадки'],
          ['mine', 'Мои записи'],
        ];
  const myR = upcomingRegs(u.id);
  const myB = ST.books.filter(b => b.by === u.id && b.date >= ST.today);
  return `<div class="row wrap"><div class="hero-t">Спорт<br><span>${CAMPS[u.camp]}</span></div>
    <div class="seg right">${tabs.map(([v, l]) => `<button class="${V.tab === v ? 'on' : ''}" data-a="vTab" data-v="${v}">${l}${v === 'mine' && myR.length + myB.length ? ` · ${myR.length + myB.length}` : ''}</button>`).join('')}</div></div>
  ${
    V.tab === 'sess'
      ? `<div class="days">${days.map(d => `<button class="day ${d === V.day ? 'on' : ''}" data-a="vDay" data-d="${esc(d)}">${WD[wdIdx(d)]}<b>${d.slice(8)}</b></button>`).join('')}</div>
    ${u.shift ? `<div class="small muted row g6">${ic('clock', 's')}Ваша смена ${SHIFT_T[u.shift]}: занятия в это время недоступны</div>` : ''}
    <div class="grid g2" style="align-items:start">${
      objs
        .map(o => {
          const ob = sobjBy(o);
          return `<div class="card"><div class="card-h"><h3>${esc(ob.name)}</h3><span class="more">${esc(ob.instr)} · до ${ob.cap} чел.</span></div>${sess
            .filter(s => s.obj === o)
            .map(s => sessRow(s, u))
            .join('')}</div>`;
        })
        .join('') || '<div class="card empty">Занятий нет</div>'
    }</div>`
      : ''
  }
  ${V.tab === 'fields' ? fieldsView(u) : ''}
  ${
    V.tab === 'mine'
      ? `<div class="grid g2" style="align-items:start"><div class="card"><div class="card-h"><h3>Записи на занятия</h3></div>${myR.map(s => `<div class="li"><span class="rm" style="width:auto;padding:6px 10px">${ddmm(s.date)}</span><div class="grow small">${esc(s.name)} · ${s.start}–${s.end}<div class="xs muted">${esc(s.instr)}</div></div><button class="btn w sm" data-a="unreg" data-k="${esc(s.key)}">Отменить</button></div>`).join('') || '<div class="empty">Нет записей</div>'}
    ${Object.entries(ST.wait)
      .filter(([, w]) => w.some(x => x.id === u.id))
      .map(([k, w]) => {
        const s = findSess(k);
        return s
          ? `<div class="li"><span class="badge b-work">Ожидание ${w.findIndex(x => x.id === u.id) + 1}</span><div class="grow small">${esc(s.name)} · ${ddmm(s.date)} ${s.start}</div><button class="btn w sm" data-a="unwait" data-k="${esc(k)}">Выйти</button></div>`
          : '';
      })
      .join('')}</div>
    ${u.kind === 'E' ? `<div class="card"><div class="card-h"><h3>Брони площадок</h3></div>${myB.map(b => `<div class="li"><span class="rm" style="width:auto;padding:6px 10px">${ddmm(b.date)}</span><div class="grow small">${esc(FIELDS.find(f => f.id === b.field).name)} · ${b.start}–${b.end}<div class="xs muted">${b.people} чел. · «${esc(b.comment)}»</div></div><button class="btn w sm" data-a="unbook" data-id="${esc(b.id)}">Отменить</button></div>`).join('') || '<div class="empty">Нет броней</div>'}</div>` : ''}</div>`
      : ''
  }`;
}

PV.sport = sportPage;
PG.sport = sportPage;
A.vTab = d => {
  V.tab = d.v;
  refresh();
};
A.vDay = d => {
  V.day = d.d;
  refresh();
};
A.unbook = d =>
  pAct('unbook', { id: d.id }, () => cancelBooking(d.id, me().name, false), 'Бронь отменена');

function fieldsView(u) {
  if (u.camp !== 'П') {
    return '<div class="card empty">В Лагере 2700 открытых площадок нет. Фитнес-зал во вкладке «Занятия».</div>';
  }
  const days = Array.from({ length: 7 }, (_, i) => addDays(ST.today, i));
  if (!V.day || V.day < ST.today) V.day = ST.today;
  const f = FIELDS.find(x => x.id === V.field);
  const busy = fieldBusy(f.id, V.day);
  const times = [];
  for (let m = 7 * 60; m <= 22 * 60; m += 30) times.push(fromMin(m));
  return `<div class="chips">${FIELDS.map(x => `<button class="chip ${x.id === V.field ? 'on' : ''}" data-a="vField" data-f="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>
  <div class="days">${days.map(d => `<button class="day ${d === V.day ? 'on' : ''}" data-a="vDay" data-d="${esc(d)}">${WD[wdIdx(d)]}<b>${d.slice(8)}</b></button>`).join('')}</div>
  <div class="grid split-main" style="grid-template-columns:minmax(0,1fr) 380px;align-items:start">
    <div class="card"><div class="card-h"><h3>${esc(f.name)}</h3><span class="more">${longDate(V.day)} · до ${f.max} человек</span></div>
      ${timeline(f.id, V.day, u.id)}
      <div class="legend" style="margin-top:10px"><span><i class="lgd" style="background:var(--o)"></i>Секция</span><span><i class="lgd" style="background:var(--d)"></i>Занято</span><span><i class="lgd" style="background:var(--y)"></i>Ваша бронь</span></div>
      <div style="margin-top:10px">${busy.map(x => `<div class="slot ${x.by === u.id ? 'mine' : 'busy'}"><span class="tm">${x.start}–${x.end}</span><div class="info">${x.kind === 'sec' ? esc(x.title) : esc(x.byName)}<small>${x.kind === 'sec' ? 'секция · ' + esc(x.people) : `${x.people} чел. · «${esc(x.comment)}»`}</small></div>${x.by === u.id ? `<button class="btn w sm" data-a="unbook" data-id="${esc(x.id)}">Отменить</button>` : ''}</div>`).join('') || '<div class="empty">Площадка свободна весь день</div>'}</div>
    </div>
    <form class="card col" data-f="book"><h3 style="font-weight:500;font-size:20px">Забронировать</h3>
      <div class="grid g2"><label class="fld"><span>Начало</span><select class="sel" name="start">${times.map(t => `<option ${t === '19:00' ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="fld"><span>Длительность</span><select class="sel" name="dur"><option value="60">1 час</option><option value="90" selected>1,5 часа</option><option value="120">2 часа</option></select></label></div>
      <label class="fld"><span>Сколько человек</span><input class="inp" type="number" name="people" min="2" max="${f.max}" value="10"></label>
      <label class="fld"><span>Комментарий для остальных</span><input class="inp" name="comment" placeholder="Например: ЗИФ против энергетиков" maxlength="80"></label>
      ${u.shift ? `<div class="xs muted">Смена ${SHIFT_T[u.shift]}: бронь во время смены система не примет</div>` : ''}
      <button class="btn p lg">Забронировать</button></form>
  </div>`;
}

A.vField = d => {
  V.field = d.f;
  refresh();
};
F.book = d => {
  const u = me();
  if (u.kind === 'E' && !u.bed) return toast('Вы сейчас не на вахте', true);
  const end = fromMin(toMin(d.start) + +d.dur);
  if (u.shift && overlapsShift(u.shift, d.start, end)) return toast('Это время вашей смены', true);
  const args = {
    field: V.field,
    date: V.day,
    start: d.start,
    dur: +d.dur,
    people: +d.people,
    comment: d.comment || 'Без комментария',
  };
  pAct(
    'bookField',
    args,
    () => bookField({ ...args, by: u.id, byName: u.name }),
    `Площадка ваша: ${ddmm(V.day)}, ${d.start}–${end}`
  );
};

/* ---------- ПРОФИЛЬ вахтовика ---------- */
PV.profile = () => {
  const u = me();
  const e = u.e;
  const mate = emp(e.mate);
  const L = allLists();
  const sched = Object.keys(L)
    .sort()
    .filter(d => d >= addDays(ST.today, -20))
    .map(d => ({
      d,
      arr: L[d].arr.find(x => x.tab === e.tab),
      dep: L[d].dep.find(x => x.tab === e.tab),
    }))
    .filter(x => x.arr || x.dep);
  const own = beds().filter(b => {
    const a = bedAssign(b);
    return a.a === e.tab || a.b === e.tab;
  });
  return `<div class="hero-t">${esc(e.name)}<br><span>${esc(e.pos)}</span></div>
  <div class="grid g2" style="align-items:start">
    <div class="card"><div class="kv"><span>Табельный номер</span><span class="num">${esc(e.tab)}</span></div><div class="kv"><span>Подразделение</span><span>${esc(e.dept)}</span></div><div class="kv"><span>Лагерь</span><span>${CAMPS[e.camp]} · ${CAMP_H[e.camp]}</span></div><div class="kv"><span>Смена</span><span>${SHIFT[e.shift]} · ${SHIFT_T[e.shift]}</span></div><div class="kv"><span>Вахтовая группа</span><span>${esc(e.grp || '—')}</span></div><div class="kv"><span>Закреплённая кровать</span><span><b>${own.map(b => esc(b.id)).join(', ') || '—'}</b></span></div><div class="kv"><span>Сменщик</span><span>${mate ? esc(mate.name) : '—'}</span></div></div>
    <div class="card"><div class="card-h"><h3>График заездов</h3><span class="more">по спискам отдела кадров</span></div>${sched.map(x => `<div class="li"><span class="rm" style="width:auto;padding:6px 10px">${ddmm(x.d)}</span><div class="grow small">${x.arr ? 'Заезд на вахту' : 'Выезд домой'}<div class="xs muted">${WD_FULL[wdIdx(x.d)]}</div></div>${x.arr ? '<span class="badge b-y">Заезд</span>' : '<span class="badge b-n">Выезд</span>'}</div>`).join('') || '<div class="empty">Нет данных</div>'}</div>
    <div class="card" style="grid-column:1/-1">${docsBlock(e.tab, false)}</div>
    <div class="card soft"><div class="card-h"><h4>Правила проживания</h4></div><div class="small col g6"><div>Дневная и ночная смены живут в разных комнатах, чтобы не мешать отдыху.</div><div>Кровать делится со сменщиком: пока вы дома, на ней живёт он. Личные вещи в закрытой тумбочке.</div><div>О поломках сообщайте через заявку с фото, мастер придёт по назначению коменданта.</div></div></div>
    ${noticesCard(u)}
  </div>`;
};

/* ---------- ГОСТЬ ---------- */
PG.home = () => {
  const u = me();
  const g = u.g;
  const s = ST.gst[g.id];
  const r = s.bed && room(bedById(s.bed).room);
  const nights = daysBetween(g.in, g.out);
  const active = ST.tickets.find(t => t.by === u.id && tOpen(t));
  const today = sessionsOn(ST.today, 'П').filter(x => x.name === 'Фитнес-зал');
  return `<div class="hero-t">${greet()}, ${esc(u.first)}<br><span>${s.st === 'in' ? 'добро пожаловать в Пионерский лагерь' : s.st === 'booked' ? 'ждём вас ' + longDate(g.in) : 'спасибо, что были у нас'}</span></div>
  <div class="grid split-main" style="grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:start">
    <div class="col g16">
      <div class="card yel p24"><div class="row"><span class="caps">${s.st === 'in' ? 'Ваш номер' : 'Бронь'}</span><span class="right badge b-dk">${esc(g.id)}</span></div>
        <div class="num" style="font-size:60px;line-height:1;margin:12px 0 8px">${s.st === 'in' ? esc(r.id) : ddmm(g.in) + ' – ' + ddmm(g.out)}</div>
        <div class="small">${s.st === 'in' ? `Кровать ${esc(s.bed.split('-')[2])} · корпус ${esc(r.k)}${r.women ? ', женский этаж' : ''} · ${r.floor} этаж` : s.st === 'booked' ? 'Номер назначит комендант при заезде: корпус П4, для женщин женский этаж П3' : 'Проживание завершено'}</div>
        <div class="grid g2" style="margin-top:18px"><div class="card p16" style="background:rgba(255,255,255,.5)"><div class="xs muted">Заезд</div>${isoToRu(g.in)}</div><div class="card p16" style="background:rgba(255,255,255,.5)"><div class="xs muted">Выезд · ${pn(nights, 'ночь', 'ночи', 'ночей')}</div>${isoToRu(g.out)}</div></div></div>
      <div class="grid g2 keep2">
        <button class="act y" data-a="go" data-h="#/gst/tickets?new=1" ${s.st !== 'in' ? 'disabled style="opacity:.5"' : ''}><span class="ic">${ic('wrench')}</span><span>Сообщить о поломке<small>Фото и номер</small></span></button>
        <button class="act" data-a="go" data-h="#/gst/sport"><span class="ic">${ic('sport')}</span><span>Спортзал<small>Запись наравне с сотрудниками</small></span></button>
      </div>
    </div>
    <div class="col g16">
      <div class="card"><div class="kv"><span>Организация</span><span>${esc(g.org)}</span></div><div class="kv"><span>Цель</span><span>${esc(g.purpose)}</span></div><div class="kv"><span>Комендант</span><span>Жумабекова Тамара</span></div></div>
      ${active ? ticketMini(active) : ''}
      <div class="card"><div class="card-h"><h3>Фитнес-зал сегодня</h3></div>${today.map(x => sessRow(x, u)).join('')}</div>
      ${noticesCard(u)}
    </div>
  </div>`;
};

PG.info = () => `<div class="hero-t">Памятка гостя</div>
  <div class="grid g3" style="align-items:start">
    <div class="card soft"><div class="caps acc">Связь</div><h3 style="font-weight:500;margin:10px 0 8px">Wi-Fi лагеря</h3><div class="small">Это приложение работает в сети лагеря даже без интернета. Откройте адрес, указанный на табличке в номере.</div></div>
    <div class="card"><div class="caps acc">Выезд</div><h3 style="font-weight:500;margin:10px 0 8px">С вахтовым автобусом</h3><div class="small">Перед выездом сдайте ключ коменданту. Комната будет отправлена на уборку.</div></div>
    <div class="card"><div class="caps acc">Безопасность</div><h3 style="font-weight:500;margin:10px 0 8px">Территория рудника</h3><div class="small">Выход на производственные участки только с сопровождающим и в СИЗ. Проход фиксирует СКУД.</div></div>
  </div>`;
