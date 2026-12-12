'use strict';
/* =====================================================================
   Действия пользователей: проверка прав, валидация входных данных
   и прямой вызов чистого движка (без vm и без общих глобальных переменных).
   Имя автора и табельный номер всегда берутся из сессии.
   ===================================================================== */
const { parseXlsxBuffer } = require('./excel');

class Denied extends Error {
  constructor(msg) {
    super(msg);
    this.denied = true;
  }
}

const deny = msg => {
  throw new Denied(msg);
};

const str = (v, max = 500) => {
  if (typeof v !== 'string') deny('Неверные данные');
  const s = v.trim();
  if (s.length > max) deny('Слишком длинный текст');
  return s;
};

const oneOf = (v, list) => {
  if (!list.includes(v)) deny('Неверное значение');
  return v;
};

const notifKey = u =>
  ({
    kom: 'kom',
    ruk: 'ruk',
    vah: 'tab:' + u.person_id,
    gst: 'g:' + u.person_id,
    ins: 'ins:' + u.person_id,
    mas: 'mas:' + u.person_id,
  })[u.role];

const KOM_WHO = 'Комендант';

/* Данные о текущем жильце для проверок */
function resident(E, u) {
  if (u.role === 'vah') {
    const e = E.emp(u.person_id);
    if (!e) return null;
    const bed = E.whereIs(e.tab);
    return { kind: 'E', id: e.tab, name: e.name, camp: e.camp, shift: e.shift, bed };
  }
  if (u.role === 'gst') {
    const g = E.guestBy(u.person_id);
    if (!g) return null;
    const s = E.ST.gst[g.id] || { st: 'out', bed: '' };
    return { kind: 'G', id: g.id, name: g.name, camp: 'П', shift: '', bed: s.bed, st: s.st };
  }
  return null;
}

function sessionFor(E, key) {
  const s = E.sessByKey(String(key || ''));
  return s ? { ...s } : null;
}

function checkSportAccess(E, u, key) {
  const me = resident(E, u);
  if (!me) deny('Нет доступа');
  const s = sessionFor(E, key);
  if (!s) deny('Занятие не найдено');
  if (s.camp !== me.camp) deny('Занятие в другом лагере');
  if (me.kind === 'G' && s.name !== 'Фитнес-зал') deny('Гостям доступен фитнес-зал');
  if (E.sessionPast(s)) deny('Занятие уже прошло');
  return { me, s };
}

function checkSportEligibility(E, me, s) {
  if (me.kind === 'E' && !me.bed) deny('Вы сейчас не на вахте');
  if (me.kind === 'G' && me.st !== 'in') deny('Запись доступна только во время проживания');
  if (me.shift && E.overlapsShift(me.shift, s.start, s.end)) {
    deny('Занятие во время вашей смены');
  }
  const sStart = E.toMin(s.start);
  const sEnd = E.toMin(s.end);
  for (let i = 0; i < 7; i++) {
    const d = E.addDays(E.ST.today, i);
    if (d !== s.date) continue;
    const clash = E.sessionsOn(d).find(
      x =>
        x.key !== s.key &&
        E.regsOf(x.key).some(r => r.id === me.id) &&
        !E.sessionPast(x) &&
        E.toMin(x.start) < sEnd &&
        E.toMin(x.end) > sStart
    );
    if (clash) deny(`Вы уже записаны на ${clash.name.toLowerCase()} в ${clash.start}`);
  }
}

function insSession(E, u, key) {
  const s = sessionFor(E, key);
  if (!s) deny('Занятие не найдено');
  const mine = E.BASE.sobj.filter(o => o.instr === u.person_id).map(o => o.id);
  if (!mine.includes(s.obj)) deny('Это занятие ведёт другой инструктор');
  return s;
}

const A = {
  /* ---------- комендант ---------- */
  applyShift: {
    roles: ['kom'],
    run: (E, u, a) => {
      const date = str(a.date, 10);
      if (!E.isValidIsoDate(date)) deny('Неверная дата');
      const ov = a.overrides && typeof a.overrides === 'object' ? a.overrides : {};
      for (const [k, v] of Object.entries(ov)) {
        if (!/^\d{1,8}$/.test(k) || typeof v !== 'string' || v.length > 20) {
          deny('Неверные ручные правки');
        }
      }
      return E.applyShift(date, ov, KOM_WHO);
    },
    target: a => 'shift:' + a.date,
  },

  placeManual: {
    roles: ['kom'],
    run: (E, u, a) =>
      E.placeManual(oneOf(a.kind, ['E', 'G']), str(a.id, 20), str(a.bed, 20), KOM_WHO),
    target: a => a.bed,
  },

  unassignBed: {
    roles: ['kom'],
    run: (E, u, a) => E.unassignBed(str(a.bed, 20), str(a.tab, 20), KOM_WHO),
    target: a => a.bed,
  },

  evict: {
    roles: ['kom'],
    run: (E, u, a) => {
      const bed = str(a.bed, 20);
      if (!E.ST.occ[bed]) deny('Место уже свободно');
      E.evict(bed, KOM_WHO, a.reason === 'Выезд гостя' ? 'Выезд гостя' : 'Выезд');
      return { ok: true };
    },
    target: a => a.bed,
  },

  setRoomStatus: {
    roles: ['kom'],
    run: (E, u, a) => {
      const r = str(a.room, 12);
      if (!E.room(r)) deny('Нет такой комнаты');
      E.setRoomStatus(r, oneOf(a.st, ['ok', 'clean', 'rep']), KOM_WHO);
      return { ok: true };
    },
    target: a => a.room,
  },

  markRoomsCleaned: {
    roles: ['kom'],
    run: (E, u, a) => {
      if (!Array.isArray(a.rooms) || !a.rooms.length || a.rooms.length > 500) {
        deny('Укажите список комнат (от 1 до 500)');
      }
      const list = a.rooms.map(x => str(x, 12));
      return E.markRoomsCleaned(list, KOM_WHO);
    },
    target: a => (Array.isArray(a.rooms) ? `${a.rooms.length} комн.` : ''),
  },

  setRoomPlaces: {
    roles: ['kom'],
    run: (E, u, a) => E.setRoomPlaces(str(a.room, 12), +a.n, KOM_WHO),
    target: a => a.room,
  },

  addKorpus: {
    roles: ['kom'],
    run: (E, u, a) => {
      const k = str(a.k, 4).toUpperCase();
      if (!/^[ПЛ]\d{1,2}$/.test(k)) {
        deny('Название корпуса: буква лагеря и номер, например П5');
      }
      if (k[0] !== oneOf(a.camp, ['П', 'Л'])) deny('Буква корпуса должна совпадать с лагерем');
      const floors = +a.floors;
      const per = +a.perFloor;
      if (!(floors >= 1 && floors <= 9 && per >= 1 && per <= 60)) {
        deny('Этажей 1–9, комнат на этаже 1–60');
      }
      const places = (Array.isArray(a.places) ? a.places : [a.places]).map(Number);
      if (!places.length || places.length > 60 || places.some(x => !(x >= 1 && x <= 12))) {
        deny('Мест в комнате: от 1 до 12');
      }
      const women = (Array.isArray(a.womenFloors) ? a.womenFloors : [])
        .map(Number)
        .filter(x => x >= 1 && x <= floors);
      const n = E.addKorpus(
        {
          k,
          camp: a.camp,
          info: str(a.info || '', 120),
          floors,
          perFloor: per,
          places,
          womenFloors: women,
        },
        KOM_WHO
      );
      return n ? { ok: true, n } : { ok: false, msg: 'Комнаты с такими номерами уже есть' };
    },
    target: a => 'korpus:' + a.k,
  },

  setInv: {
    roles: ['kom'],
    run: (E, u, a) => {
      const r = str(a.room, 12);
      if (!E.room(r)) deny('Нет такой комнаты');
      E.setInv(
        r,
        str(a.item, 20),
        oneOf(a.st, ['ok', 'broken', 'repair']),
        str(a.note || '', 200),
        KOM_WHO
      );
      return { ok: true };
    },
    target: a => a.room,
  },

  ticketUpdate: {
    roles: ['kom'],
    run: (E, u, a) => {
      const id = str(a.id, 12);
      if (!E.ST.tickets.find(t => t.id === id)) deny('Заявка не найдена');
      const p = a.patch || {};
      const patch = {};
      if (p.st !== undefined) patch.st = oneOf(p.st, ['new', 'work', 'done', 'rej']);
      if (p.master !== undefined) {
        patch.master = str(p.master, 10);
        if (!E.masterBy(patch.master)) deny('Мастер не найден');
      }
      if (p.urgent !== undefined) patch.urgent = !!p.urgent;
      const note = str(a.note, 300);
      if (!note) deny('Пустой комментарий');
      E.ticketUpdate(id, patch, KOM_WHO, note);
      return { ok: true };
    },
    target: a => a.id,
  },

  createTicketKom: {
    roles: ['kom'],
    run: (E, u, a) => {
      const r = str(a.room, 12).toUpperCase();
      if (!E.room(r)) deny('Нет такой комнаты');
      const text = str(a.text, 2000);
      if (text.length < 3) deny('Опишите проблему');
      const c = E.classify(text);
      const t = E.createTicket({
        room: r,
        by: 'kom',
        byName: KOM_WHO,
        cat: c.cat,
        text,
        urgent: c.urgent,
      });
      return { ok: true, no: t.no, cat: c.cat, urgent: c.urgent };
    },
    target: a => a.room,
  },

  useUpload: {
    roles: ['kom'],
    async: true,
    run: async (E, u, a) => {
      const name = str(a.name, 120);
      const b64 = str(a.b64, 14e6);
      if (!/\.xlsx$/i.test(name)) deny('Нужен файл .xlsx');
      const buf = Buffer.from(b64, 'base64');
      if (buf.length > 10e6) deny('Файл больше 10 МБ');
      let r;
      try {
        r = await parseXlsxBuffer(buf, name, tab => E.emp(tab), E.ST.today);
      } catch (e) {
        deny(e.message || 'Не удалось прочитать файл Excel');
      }
      if (!r.arr.length && !r.dep.length) {
        deny('В файле не найдены листы со списком («Заезд» / «Выезд»)');
      }
      E.useUpload({ date: r.date, arr: r.arr, dep: r.dep, src: r.src, bad: r.bad.length }, KOM_WHO);
      return {
        ok: true,
        date: r.date,
        arr: r.arr.length,
        dep: r.dep.length,
        bad: r.bad.length,
        badList: r.bad.slice(0, 20),
      };
    },
    target: a => a.name,
  },

  cancelBooking: {
    roles: ['kom'],
    run: (E, u, a) => E.cancelBooking(str(a.id, 60), KOM_WHO, true),
    target: a => a.id,
  },

  addMaster: {
    roles: ['kom'],
    run: (E, u, a) => {
      const name = str(a.name, 80);
      if (name.split(/\s+/).length < 2) deny('Укажите фамилию и имя');
      const cat = oneOf(a.cat, E.TICKET_CATS);
      return E.addMaster({ name, spec: str(a.spec || 'Мастер', 60), cat }, KOM_WHO);
    },
    target: a => a.name,
  },

  /* ---------- вахтовик и гость ---------- */
  createTicket: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const me = resident(E, u);
      if (!me) deny('Нет доступа');
      if (me.kind === 'G' && me.st !== 'in') deny('Заявку можно отправить во время проживания');
      const r = str(a.room, 12).toUpperCase();
      const rm = E.room(r);
      if (!rm) deny('Нет такой комнаты');
      if (rm.camp !== me.camp) deny('Комната в другом лагере');
      const text = str(a.text, 2000);
      if (text.length < 3) deny('Опишите проблему');
      const photos = Array.isArray(a.photos) ? a.photos.slice(0, 3) : [];
      if (
        photos.some(
          p =>
            typeof p !== 'string' ||
            !/^data:image\/(jpeg|png|webp);base64,/.test(p) ||
            p.length > 1.5e6
        )
      ) {
        deny('Фото: JPEG или PNG до 1 МБ');
      }
      const ai = E.classify(text);
      const cat = a.cat && E.TICKET_CATS.includes(a.cat) ? a.cat : ai.cat;
      const bed = me.bed && me.bed.startsWith(r + '-') ? me.bed : '';
      const t = E.createTicket({
        room: r,
        bed,
        by: me.id,
        byName: me.name,
        cat,
        text,
        urgent: ai.urgent,
        photos,
      });
      return { ok: true, no: t.no };
    },
    target: a => a.room,
  },

  tenantReopen: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const me = resident(E, u);
      if (!me) deny('Нет доступа');
      return E.tenantReopen(str(a.id, 12), me.id, me.name);
    },
    target: a => a.id,
  },

  register: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const { me, s } = checkSportAccess(E, u, a.key);
      checkSportEligibility(E, me, s);
      return E.register(s, me.id, me.name);
    },
    target: a => a.key,
  },

  unregister: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const { me, s } = checkSportAccess(E, u, a.key);
      E.unregister(s, me.id);
      return { ok: true };
    },
    target: a => a.key,
  },

  joinWait: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const { me, s } = checkSportAccess(E, u, a.key);
      checkSportEligibility(E, me, s);
      const regs = E.regsOf(s.key);
      if (regs.some(r => r.id === me.id)) deny('Вы уже записаны на это занятие');
      if (regs.length < s.cap) deny('На занятии есть свободные места, запишитесь напрямую');
      return { ok: true, pos: E.joinWait(s, me.id, me.name) };
    },
    target: a => a.key,
  },

  leaveWait: {
    roles: ['vah', 'gst'],
    run: (E, u, a) => {
      const { me, s } = checkSportAccess(E, u, a.key);
      E.leaveWait(s, me.id);
      return { ok: true };
    },
    target: a => a.key,
  },

  bookField: {
    roles: ['vah'],
    run: (E, u, a) => {
      const me = resident(E, u);
      if (!me || !me.bed) deny('Вы сейчас не на вахте');
      if (me.camp !== 'П') deny('Площадки есть только в Пионерском лагере');
      const field = oneOf(a.field, ['П:Футбол', 'П:Волейбол']);
      const date = str(a.date, 10);
      const today = E.ST.today;
      if (!E.isValidIsoDate(date) || date < today || date > E.addDays(today, 7)) {
        deny('Бронь на ближайшие 7 дней');
      }
      const start = str(a.start, 5);
      if (!/^(0[7-9]|1\d|2[0-2]):(00|30)$/.test(start)) deny('Время с 07:00 до 22:30');
      const dur = oneOf(+a.dur, [60, 90, 120]);
      const end = E.fromMin(E.toMin(start) + dur);
      if (E.overlapsShift(me.shift, start, end)) deny('Это время вашей смены');
      const people = Math.round(+a.people);
      if (!(people >= 2 && people <= 22)) deny('От 2 до 22 человек');
      return E.bookField({
        field,
        date,
        start,
        dur,
        people,
        comment: str(a.comment || '', 80) || 'Без комментария',
        by: me.id,
        byName: me.name,
      });
    },
    target: a => a.field + ' ' + a.date,
  },

  unbook: {
    roles: ['vah'],
    run: (E, u, a) => {
      const id = str(a.id, 60);
      if (!E.ST.books.find(b => b.id === id && b.by === u.person_id)) {
        deny('Это не ваша бронь');
      }
      return E.cancelBooking(id, u.display_name, false);
    },
    target: a => a.id,
  },

  /* ---------- инструктор ---------- */
  markAtt: {
    roles: ['ins'],
    run: (E, u, a) => {
      const s = insSession(E, u, a.key);
      const id = str(a.id, 20);
      const on = !!a.on;
      const regs = E.regsOf(s.key);
      const curAtt = E.ST.att[s.key] || [];
      const isRegistered = regs.some(r => r.id === id);
      const isAttending = curAtt.includes(id);
      if (on) {
        if (!isRegistered)
          deny('Человек не записан на это занятие (используйте «Пришёл без записи»)');
        if (!isAttending && curAtt.length >= s.cap) deny('Достигнут лимит мест занятия');
      } else if (!isRegistered && !isAttending) {
        deny('Участник не найден на занятии');
      }
      E.markAtt(s.key, id, on);
      return { ok: true };
    },
    target: a => a.key,
  },

  markAttAll: {
    roles: ['ins'],
    run: (E, u, a) => {
      const s = insSession(E, u, a.key);
      return E.markAttAll(s.key);
    },
    target: a => a.key,
  },

  clearAtt: {
    roles: ['ins'],
    run: (E, u, a) => {
      const s = insSession(E, u, a.key);
      return E.clearAtt(s.key);
    },
    target: a => a.key,
  },

  walkIn: {
    roles: ['ins'],
    run: (E, u, a) => {
      const s = insSession(E, u, a.key);
      const id = str(a.id, 20);
      const bed = E.whereIs(id);
      const o = bed ? E.ST.occ[bed] : null;
      if (!o) deny('Человек не найден среди проживающих');
      const b = E.bedById(bed);
      const rm = b && E.room(b.room);
      if (!rm || rm.camp !== s.camp) deny('Жилец относится к другому лагерю');
      if (o.kind === 'G' && s.name !== 'Фитнес-зал') deny('Гостям доступен только фитнес-зал');
      const regs = E.regsOf(s.key);
      if (!regs.some(r => r.id === o.id) && regs.length >= s.cap) deny('Мест нет');
      return E.walkIn(s.key, o.id, o.name);
    },
    target: a => a.key,
  },

  /* ---------- мастер ---------- */
  masterTake: {
    roles: ['mas'],
    run: (E, u, a) => {
      const id = str(a.id, 12);
      const t = E.ST.tickets.find(x => x.id === id);
      const m = E.masterBy(u.person_id);
      if (!t || !m || !m.cats.includes(t.cat)) deny('Заявка не по вашей специальности');
      return E.masterTake(id, u.person_id);
    },
    target: a => a.id,
  },

  masterDone: {
    roles: ['mas'],
    run: (E, u, a) => E.masterDone(str(a.id, 12), u.person_id, str(a.c || '', 300)),
    target: a => a.id,
  },

  masterNote: {
    roles: ['mas'],
    run: (E, u, a) => E.masterNote(str(a.id, 12), u.person_id),
    target: a => a.id,
  },

  /* ---------- все ---------- */
  readNotifs: {
    roles: ['kom', 'ruk', 'vah', 'gst', 'ins', 'mas'],
    run: (E, u) => E.readNotifs(notifKey(u)),
    target: () => '',
    quiet: true,
  },
};

/* ---------- что видит каждая роль (минимизация данных) ---------- */
function viewFor(u, SRC, ST) {
  const key = notifKey(u);
  const st = { ...ST, notif: ST.notif.filter(n => n.to === key).slice(0, 200) };
  if (u.role === 'kom' || u.role === 'ruk') {
    return { src: SRC, st: { ...st, notif: st.notif } };
  }

  Object.assign(st, { log: [], noBed: [], uploaded: {}, hist: {}, inv: {} });
  const src = { ...SRC, lists: {}, occ: [] };
  const roomOf = bed => (bed ? bed.split('-').slice(0, 2).join('-') : '');
  const pickOcc = keep => Object.fromEntries(Object.entries(ST.occ).filter(([b, o]) => keep(b, o)));

  if (u.role === 'ins') {
    const myObjs = SRC.sobj.filter(o => o[3] === u.person_id);
    const myCamps = new Set(myObjs.map(o => o[1]));
    const myObjIds = new Set(myObjs.map(o => o[1] + ':' + o[0]));
    const campRooms = new Set(
      SRC.rooms
        .concat((ST.roomsAdd || []).map(r => [r.id, r.k, r.camp]))
        .filter(r => myCamps.has(r[2]))
        .map(r => r[0])
    );

    const filterSessMap = map =>
      Object.fromEntries(
        Object.entries(map || {}).filter(([sk]) => myObjIds.has(sk.split('|')[1]))
      );

    st.tickets = [];
    st.assign = {};
    st.regs = filterSessMap(ST.regs);
    st.att = filterSessMap(ST.att);
    st.wait = filterSessMap(ST.wait);
    st.books = (ST.books || []).filter(b => myCamps.has(String(b.field || '').split(':')[0]));

    /* только проживающие в лагере(ях) инструктора + записанные на его занятия */
    st.occ = pickOcc(b => campRooms.has(roomOf(b)));
    const visibleIds = new Set(Object.values(st.occ).map(o => o.id));
    Object.values(st.regs).forEach(list => list.forEach(x => visibleIds.add(x.id)));
    Object.values(st.wait).forEach(list => list.forEach(x => visibleIds.add(x.id)));
    Object.values(st.att).forEach(list => list.forEach(id => visibleIds.add(id)));

    src.rooms = SRC.rooms.filter(r => myCamps.has(r[2]));
    st.roomsAdd = (ST.roomsAdd || []).filter(r => myCamps.has(r.camp));
    src.beds = SRC.beds.filter(b => campRooms.has(b[1])).map(b => [b[0], b[1], '', '']);
    st.bedsAdd = (ST.bedsAdd || [])
      .filter(b => campRooms.has(b.room))
      .map(b => ({ ...b, a: '', b: '' }));
    src.emp = SRC.emp.filter(e => visibleIds.has(e[0]));
    st.empAdd = Object.fromEntries(
      Object.entries(ST.empAdd || {}).filter(([t]) => visibleIds.has(t))
    );
    src.guests = SRC.guests.filter(g => visibleIds.has(g[0]));
    st.gst = Object.fromEntries(Object.entries(ST.gst || {}).filter(([id]) => visibleIds.has(id)));
    return { src, st };
  }

  if (u.role === 'mas') {
    const m = ST.masters.find(x => x.id === u.person_id) || { cats: [] };
    st.tickets = ST.tickets.filter(
      t => t.master === u.person_id || (t.st === 'new' && m.cats.includes(t.cat))
    );
    const authors = new Set(st.tickets.map(t => t.by));
    st.occ = pickOcc((b, o) => authors.has(o.id));
    src.emp = SRC.emp.filter(e => authors.has(e[0]));
    st.empAdd = Object.fromEntries(Object.entries(ST.empAdd || {}).filter(([t]) => authors.has(t)));
    st.regs = {};
    st.att = {};
    st.wait = {};
    st.gst = {};
    src.guests = SRC.guests.filter(g => authors.has(g[0]));
    return { src, st };
  }

  /* вахтовик и гость */
  const me = u.person_id;
  const myBed = Object.keys(ST.occ).find(b => ST.occ[b].id === me) || '';
  const myRoom = roomOf(myBed);
  const empRow = SRC.emp.find(e => e[0] === me) || (ST.empAdd[me] ? [me] : null);
  const mate = empRow ? empRow[9] : '';
  const ownBeds = SRC.beds.filter(b => b[2] === me || b[3] === me).map(b => b[0]);
  const roomsSet = new Set([myRoom, ...ownBeds.map(roomOf)].filter(Boolean));
  st.occ = pickOcc((b, o) => roomsSet.has(roomOf(b)) || o.id === mate || o.id === me);
  const people = new Set([me, mate, ...Object.values(st.occ).map(o => o.id)]);
  SRC.beds.forEach(b => {
    if (roomsSet.has(b[1])) {
      people.add(b[2]);
      people.add(b[3]);
    }
  });
  src.beds = SRC.beds.map(b => (roomsSet.has(b[1]) ? b : [b[0], b[1], '', '']));
  st.assign = Object.fromEntries(
    Object.entries(ST.assign).filter(([b]) => roomsSet.has(roomOf(b)))
  );
  src.emp = SRC.emp.filter(e => people.has(e[0]));
  st.empAdd = Object.fromEntries(Object.entries(ST.empAdd).filter(([t]) => people.has(t)));
  st.tickets = ST.tickets.filter(t => t.by === me);
  const mask = list => (list || []).map(x => (x.id === me ? x : { id: '', name: '' }));
  st.regs = Object.fromEntries(Object.entries(ST.regs).map(([k, v]) => [k, mask(v)]));
  st.wait = Object.fromEntries(Object.entries(ST.wait).map(([k, v]) => [k, mask(v)]));
  st.att = {};
  st.gst = u.role === 'gst' ? { [me]: ST.gst[me] } : {};
  src.guests = u.role === 'gst' ? SRC.guests.filter(g => g[0] === me) : [];
  if (u.role === 'vah') {
    src.lists = Object.fromEntries(
      Object.entries(SRC.lists).map(([d, L]) => [
        d,
        {
          src: L.src,
          arr: L.arr.filter(x => x[0] === me),
          dep: L.dep.filter(x => x[0] === me),
        },
      ])
    );
    st.uploaded = Object.fromEntries(
      Object.entries(ST.uploaded || {}).map(([d, L]) => [
        d,
        {
          ...L,
          arr: (L.arr || []).filter(x => x.tab === me),
          dep: (L.dep || []).filter(x => x.tab === me),
        },
      ])
    );
  }
  return { src, st };
}

module.exports = { ACTIONS: A, Denied, notifKey, viewFor, resident };
