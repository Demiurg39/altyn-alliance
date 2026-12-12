'use strict';
/* =====================================================================
   Ядро платформы вахтовых лагерей рудника Джеруй.
   Справочники, состояние, правила расселения, заявки, спорт,
   расчёт графика уборки комнат и разбор Excel.
   Единый модуль для браузера и Node.js (без vm и eval).
   ===================================================================== */
(function initCoreModule(root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    const api = factory();
    root.createCore = api.createCore;
    if (root.SRC) {
      const clock = () => {
        if (root.SRV_CLOCK && root.SRV_CLOCK.time) {
          if (root.SRV_CLOCK.fixed) return root.SRV_CLOCK.time;
          const elapsedMin = Math.floor((Date.now() - root.SRV_CLOCK.syncedAt) / 60000);
          const baseMin = api.toMin(root.SRV_CLOCK.time);
          return api.fromMin((((baseMin + elapsedMin) % 1440) + 1440) % 1440);
        }
        const d = new Date();
        return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      };
      const core = api.createCore({
        SRC: root.SRC,
        ST0: root.ST0 || null,
        clock,
        storage: typeof localStorage !== 'undefined' ? localStorage : null,
      });
      root.CORE = core;
      for (const [k, v] of Object.entries(core)) {
        if (k === 'ST') continue;
        root[k] = v;
      }
      Object.defineProperty(root, 'ST', {
        get: () => core.ST,
        set: v => {
          core.ST = v;
        },
        configurable: true,
        enumerable: true,
      });
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function coreFactory() {
  const CAMPS = { П: 'Пионерский лагерь', Л: 'Лагерь 2700' };
  const CAMP_H = { П: '1800 м', Л: '2700 м' };
  const KORPUS_INFO = {
    П1: 'Инженеры и руководители',
    П2: 'Фабрика, энергетика, ремонт',
    П3: 'Транспорт, хозслужба, медслужба; 2-й этаж женский',
    П4: 'Гости и подрядчики',
    Л1: 'Рудник, дневная смена',
    Л2: 'Рудник, ночная смена',
  };
  const SHIFT = { Д: 'Дневная', Н: 'Ночная' };
  const SHIFT_T = { Д: '08:00–20:00', Н: '20:00–08:00' };
  const WD = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
  const WD_FULL = [
    'Понедельник',
    'Вторник',
    'Среда',
    'Четверг',
    'Пятница',
    'Суббота',
    'Воскресенье',
  ];
  const MONTHS = [
    'января',
    'февраля',
    'марта',
    'апреля',
    'мая',
    'июня',
    'июля',
    'августа',
    'сентября',
    'октября',
    'ноября',
    'декабря',
  ];
  const MASTERS_SEED = [
    { id: 'm1', name: 'Сыдыков Талант', spec: 'Сантехник', cats: ['Сантехника'] },
    { id: 'm2', name: 'Бекболотов Нурбек', spec: 'Электрик', cats: ['Электрика', 'ТВ и связь'] },
    { id: 'm3', name: 'Омуров Бакыт', spec: 'Плотник', cats: ['Мебель', 'Двери и окна'] },
    { id: 'm4', name: 'Жээнбеков Улан', spec: 'Слесарь по отоплению', cats: ['Отопление'] },
    { id: 'm5', name: 'Абдыкалыкова Гулнара', spec: 'Хозслужба', cats: ['Уборка', 'Другое'] },
  ];
  const TICKET_CATS = [
    'Сантехника',
    'Электрика',
    'Отопление',
    'Мебель',
    'Двери и окна',
    'ТВ и связь',
    'Уборка',
    'Другое',
  ];
  const T_ST = { new: 'Новая', work: 'В работе', done: 'Выполнено', rej: 'Отклонена' };
  const FIELDS = [
    { id: 'П:Футбол', name: 'Футбольное поле', camp: 'П', max: 22 },
    { id: 'П:Волейбол', name: 'Волейбольная площадка', camp: 'П', max: 14 },
  ];
  const CLEANING_DEFAULTS = {
    dayStart: '09:00',
    nightStart: '10:00',
    defaultStart: '10:00',
    windowMins: 60,
  };
  const ITR_RE =
    /инженер|начальник|главн|мастер|геолог|маркшейдер|технолог|эколог|врач|специалист|руковод|директор|диспетчер/i;
  const CAT_RULES = [
    [
      'Сантехника',
      /теч|кран|смесител|душ|унитаз|труб|слив|засор|бойлер|раковин|канализ|вод[аыу]|напор/i,
    ],
    ['Электрика', /розет|свет|ламп|провод|выключат|электр|искр|замыка|автомат|щиток/i],
    ['Отопление', /батаре|холодн|отоплен|радиатор|мёрз|мерз|обогрев/i],
    ['ТВ и связь', /телевиз|\bтв\b|wi-?fi|вайфай|интернет|пульт|антенн|связ/i],
    ['Двери и окна', /двер|замок|окн|стекл|ручк|ключ/i],
    ['Мебель', /кроват|шкаф|стул|стол|ножк|матрас|тумб|полк|мебел/i],
    ['Уборка', /убор|грязн|мусор|запах|пыл|постел/i],
  ];
  const URGENT_RE =
    /теч[её]|затоп|на полу|искр|дым|гар[ьи]|газ|нет света|без света|не закрыва|прорыв|кипят|замыка|холодно|ледян/i;

  /* ---------- даты и время ---------- */
  function ruToIso(s) {
    return s && s.includes('.') ? s.split('.').reverse().join('-') : s || '';
  }
  function isoToRu(s) {
    return s ? s.split('-').reverse().join('.') : '';
  }
  function ddmm(s) {
    return s ? isoToRu(s).slice(0, 5) : '';
  }
  function isValidIsoDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }
  function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  function wdIdx(iso) {
    return (new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7;
  }
  function daysBetween(a, b) {
    return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5);
  }
  function longDate(iso) {
    const d = new Date(iso + 'T00:00:00Z');
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  }
  function toMin(t) {
    const [h, m] = String(t || '00:00')
      .split(':')
      .map(Number);
    return h * 60 + m;
  }
  function fromMin(m) {
    const norm = ((m % 1440) + 1440) % 1440;
    return `${String(Math.floor(norm / 60)).padStart(2, '0')}:${String(norm % 60).padStart(2, '0')}`;
  }
  function classify(text) {
    for (const [cat, re] of CAT_RULES) {
      if (re.test(text)) return { cat, urgent: URGENT_RE.test(text) };
    }
    return { cat: 'Другое', urgent: URGENT_RE.test(text) };
  }
  function overlapsShift(shift, start, end) {
    if (!shift) return false;
    const s = toMin(start);
    let e = toMin(end);
    if (e <= s) e += 1440;
    const windows =
      shift === 'Д'
        ? [[480, 1200]]
        : [
            [0, 480],
            [1200, 1920],
          ];
    return windows.some(([a, b]) => s < b && e > a);
  }
  function rowObj(x) {
    return {
      tab: x[0],
      name: x[1],
      sex: x[2],
      dept: x[3],
      pos: x[4],
      shift: x[5],
      camp: x[6],
      in: ruToIso(x[7]),
      out: ruToIso(x[8]),
      note: x[9] || '',
    };
  }
  function tOpen(t) {
    return t.st === 'new' || t.st === 'work';
  }
  function rng(seedVal) {
    let seed = seedVal;
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let _bookSeq = 0;
  function genBookingId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return 'b-' + crypto.randomUUID();
    }
    _bookSeq += 1;
    return `b-${Date.now()}-${_bookSeq}-${Math.random().toString(36).slice(2, 8)}`;
  }

  /* ---------- разбор строк Excel (общая валидация для браузера и сервера) ---------- */
  function excelDate(v) {
    if (v === null || v === undefined || v === '') return '';
    if (v instanceof Date && !Number.isNaN(v.getTime())) {
      const iso = v.toISOString().slice(0, 10);
      return isValidIsoDate(iso) ? iso : '';
    }
    const str = String(v).trim();
    if (!str) return '';
    if (/^\d{5}(\.\d+)?$/.test(str)) {
      const num = Math.floor(Number(str));
      if (num < 1 || num > 2958465) return '';
      const d = new Date(Date.UTC(1899, 11, 30) + num * 864e5);
      const iso = d.toISOString().slice(0, 10);
      return isValidIsoDate(iso) ? iso : '';
    }
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(str)) {
      const iso = ruToIso(str);
      return isValidIsoDate(iso) ? iso : '';
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      return isValidIsoDate(str) ? str : '';
    }
    return '';
  }

  function classifySheetKind(name) {
    const n = String(name || '').trim();
    if (/выезд|убыв/i.test(n)) return 'dep';
    if (/заезд|приб|вахт/i.test(n)) return 'arr';
    return 'other';
  }

  function parseSexCell(raw) {
    const s = String(raw || '').trim();
    if (!s) return { empty: true, val: '' };
    if (/^[жf]/i.test(s)) return { empty: false, val: 'Ж' };
    if (/^[мm]/i.test(s)) return { empty: false, val: 'М' };
    return { empty: false, val: '', invalid: true };
  }

  function parseShiftCell(raw) {
    const s = String(raw || '').trim();
    if (!s) return { empty: true, val: '' };
    if (/ноч|^н$/i.test(s)) return { empty: false, val: 'Н' };
    if (/дн|^д$/i.test(s)) return { empty: false, val: 'Д' };
    return { empty: false, val: '', invalid: true };
  }

  function parseCampCell(raw) {
    const s = String(raw || '').trim();
    if (!s) return { empty: true, val: '' };
    if (/2700|^л$/i.test(s)) return { empty: false, val: 'Л' };
    if (/пионер|1800|^п$/i.test(s)) return { empty: false, val: 'П' };
    return { empty: false, val: '', invalid: true };
  }

  function parseSheetRows(sheetName, rowEntries, empLookup) {
    const hi = rowEntries.findIndex(
      entry =>
        entry.cells.some(c => /таб/i.test(String(c || ''))) &&
        entry.cells.some(c => /фио|фамил|сотрудн/i.test(String(c || '')))
    );
    if (hi < 0) return { data: [], bad: [], title: '' };

    const title = (rowEntries[0]?.cells || []).filter(Boolean).join(' ');
    const headers = rowEntries[hi].cells.map(h => String(h || '').toLowerCase());
    const col = re => headers.findIndex(h => re.test(h));
    const c = {
      tab: col(/таб/),
      name: col(/фио|фамил|сотрудн/),
      sex: col(/пол/),
      dept: col(/подраздел/),
      pos: col(/должн/),
      shift: col(/смен/),
      camp: col(/лагер/),
      in: col(/заезд/),
      out: col(/выезд/),
      note: col(/примеч/),
    };

    const data = [];
    const bad = [];
    const seen = new Set();

    for (let i = hi + 1; i < rowEntries.length; i++) {
      const { rowNum, cells: r } = rowEntries[i];
      if (!r.some(x => String(x ?? '').trim())) continue;

      const tab = String(r[c.tab] ?? '')
        .trim()
        .replace(/\.0$/, '');
      const name = String(r[c.name] ?? '').trim();
      const known = tab ? empLookup(tab) : null;
      const cellVal = k => (c[k] >= 0 ? String(r[c[k]] ?? '').trim() : '');
      const rawCell = k => (c[k] >= 0 ? r[c[k]] : '');

      const why = [];
      if (!/^\d{1,8}$/.test(tab)) why.push('нет табельного номера');
      else if (seen.has(tab)) why.push('повтор в списке');
      if (!name) why.push('нет ФИО');

      const sexP = parseSexCell(cellVal('sex'));
      const shiftP = parseShiftCell(cellVal('shift'));
      const campP = parseCampCell(cellVal('camp'));

      if (sexP.invalid) why.push('некорректный пол');
      else if (sexP.empty && !known) why.push('не указан пол');

      if (shiftP.invalid) why.push('некорректная смена');
      else if (shiftP.empty && !known) why.push('не указана смена');

      if (campP.invalid) why.push('некорректный лагерь');
      else if (campP.empty && !known) why.push('не указан лагерь');

      const rawIn = rawCell('in');
      const rawOut = rawCell('out');
      const hasIn = rawIn !== null && rawIn !== undefined && String(rawIn).trim() !== '';
      const hasOut = rawOut !== null && rawOut !== undefined && String(rawOut).trim() !== '';
      const parsedIn = hasIn ? excelDate(rawIn) : '';
      const parsedOut = hasOut ? excelDate(rawOut) : '';

      if (hasIn && !parsedIn) why.push('некорректная дата заезда');
      if (hasOut && !parsedOut) why.push('некорректная дата выезда');
      if (parsedIn && parsedOut && parsedOut <= parsedIn) {
        why.push('дата выезда должна быть позже даты заезда');
      }

      if (why.length) {
        bad.push({ sheet: sheetName, row: rowNum, tab, name, why: why.join(', ') });
        continue;
      }

      seen.add(tab);
      data.push({
        tab,
        name,
        sex: sexP.val || (known ? known.sex : ''),
        dept: cellVal('dept') || (known ? known.dept : ''),
        pos: cellVal('pos') || (known ? known.pos : ''),
        shift: shiftP.val || (known ? known.shift : ''),
        camp: campP.val || (known ? known.camp : ''),
        in: parsedIn,
        out: parsedOut,
        note: cellVal('note'),
      });
    }

    return { data, bad, title };
  }

  /* ---------- создание изолированного экземпляра движка ---------- */
  function createCore({ SRC, ST0 = null, clock = null, storage = null }) {
    const BASE = (() => {
      const empMap = {};
      (SRC.emp || []).forEach(e => {
        empMap[e[0]] = {
          tab: e[0],
          name: e[1],
          sex: e[2],
          dept: e[3],
          pos: e[4],
          cat: e[5],
          camp: e[6],
          shift: e[7],
          grp: e[8],
          mate: e[9] || '',
        };
      });
      const roomsList = (SRC.rooms || []).map(r => ({
        id: r[0],
        k: r[1],
        camp: r[2],
        floor: r[3],
        places: r[4],
        women: !!r[5],
        rep: !!r[6],
      }));
      const bedsList = (SRC.beds || []).map(b => ({
        id: b[0],
        room: b[1],
        a: b[2] || '',
        b: b[3] || '',
      }));
      const guestsMap = {};
      (SRC.guests || []).forEach(g => {
        guestsMap[g[0]] = {
          id: g[0],
          name: g[1],
          sex: g[2],
          org: g[3],
          purpose: g[4],
          in: ruToIso(g[5]),
          out: ruToIso(g[6]),
        };
      });
      const sobjList = (SRC.sobj || []).map(o => ({
        id: o[1] + ':' + o[0],
        name: o[0],
        camp: o[1],
        cap: o[2],
        instr: o[3],
      }));
      const schedList = (SRC.sched || []).map(s => ({
        day: s[0],
        start: s[1],
        end: s[2],
        obj: s[4] + ':' + s[3],
        camp: s[4],
        type: s[5],
      }));
      const listsMap = {};
      for (const [k, v] of Object.entries(SRC.lists || {})) {
        listsMap[k] = {
          date: k,
          arr: v.arr.map(rowObj),
          dep: v.dep.map(rowObj),
          src: v.src || 'Вахта_' + k + '.xlsx',
          bad: v.bad || 0,
        };
      }
      return {
        emp: empMap,
        rooms: roomsList,
        beds: bedsList,
        guests: guestsMap,
        sobj: sobjList,
        sched: schedList,
        lists: listsMap,
      };
    })();

    const KEY = 'jeruy-camp-v4';
    const STANDALONE = !ST0;
    let ST;
    let rev = 1;
    let clockFn =
      typeof clock === 'function'
        ? clock
        : () => {
            const d = new Date();
            return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
          };

    function setClock(fn) {
      if (typeof fn === 'function') clockFn = fn;
    }
    function nowTime() {
      return clockFn();
    }
    function stamp() {
      return ST.today + ' ' + nowTime();
    }
    function getRev() {
      return rev;
    }

    let _bl = null;
    let _blN = '';
    let _ri = null;
    let _riN = -1;
    let _bi = null;
    let _biN = '';
    let _arrIdx = null;
    let _arrKey = '';

    function invalidateCaches() {
      _bl = null;
      _ri = null;
      _bi = null;
      _arrIdx = null;
    }

    function save() {
      rev += 1;
      if (!STANDALONE || !storage) return;
      try {
        storage.setItem(KEY, JSON.stringify(ST));
      } catch (e) {
        console.warn('save failed', e);
      }
    }

    function replaceState(st) {
      ST = st;
      if (!ST.cleaningCfg) ST.cleaningCfg = { ...CLEANING_DEFAULTS };
      invalidateCaches();
      syncPlaces();
      rev += 1;
    }

    function resetState() {
      if (storage) storage.removeItem(KEY);
      initState();
    }

    function load() {
      if (ST0) {
        ST = ST0;
        if (!ST.cleaningCfg) ST.cleaningCfg = { ...CLEANING_DEFAULTS };
        syncPlaces();
        return;
      }
      if (storage) {
        try {
          const s = JSON.parse(storage.getItem(KEY) || 'null');
          if (s && s.v === 4) {
            ST = s;
            if (!ST.cleaningCfg) ST.cleaningCfg = { ...CLEANING_DEFAULTS };
            syncPlaces();
            return;
          }
        } catch {
          // игнорируем повреждённый кэш браузера
        }
      }
      initState();
    }

    function initState() {
      const occ = {};
      (SRC.occ || []).forEach(o => {
        occ[o[0]] = {
          kind: o[1],
          id: o[2],
          name: o[3],
          in: ruToIso(o[4]),
          out: ruToIso(o[5]),
        };
      });
      const today = '2026-12-10';
      const gst = {};
      Object.values(BASE.guests).forEach(g => {
        const b = Object.keys(occ).find(k => occ[k].kind === 'G' && occ[k].id === g.id);
        gst[g.id] = { st: b ? 'in' : g.out < today ? 'out' : 'booked', bed: b || '' };
      });
      const roomSt = {};
      BASE.rooms.forEach(r => {
        if (r.rep) roomSt[r.id] = 'rep';
      });
      ST = {
        v: 4,
        today,
        roomSt,
        roomsAdd: [],
        bedsAdd: [],
        bedsDel: [],
        korpusAdd: [],
        assign: {},
        empAdd: {},
        occ,
        gst,
        tickets: [],
        tno: 1036,
        inv: {},
        hist: {},
        regs: {},
        att: {},
        wait: {},
        books: [],
        applied: {},
        uploaded: {},
        noBed: [],
        log: [],
        notif: [],
        masters: MASTERS_SEED.map(m => ({ ...m, cats: [...m.cats] })),
        nid: 1,
        lid: 0,
        cleaningCfg: { ...CLEANING_DEFAULTS },
      };
      invalidateCaches();
      seed();
      syncPlaces();
      save();
    }

    /* ---------- доступ к данным ---------- */
    const rooms = () => BASE.rooms.concat(ST.roomsAdd);
    const bedsKey = () => ST.bedsAdd.length + ':' + (ST.bedsDel || []).length;
    function beds() {
      if (!_bl || _blN !== bedsKey()) {
        const del = new Set(ST.bedsDel || []);
        _bl = BASE.beds.concat(ST.bedsAdd).filter(b => !del.has(b.id));
        _blN = bedsKey();
      }
      return _bl;
    }
    function room(id) {
      if (_riN !== ST.roomsAdd.length || !_ri) {
        _ri = {};
        rooms().forEach(r => {
          _ri[r.id] = r;
        });
        _riN = ST.roomsAdd.length;
      }
      return _ri[id];
    }
    function bedsOf(roomId) {
      if (_biN !== bedsKey() || !_bi) {
        _bi = {};
        beds().forEach(b => {
          (_bi[b.room] = _bi[b.room] || []).push(b);
        });
        _biN = bedsKey();
      }
      return _bi[roomId] || [];
    }
    const bedById = id =>
      bedsOf(
        String(id || '')
          .split('-')
          .slice(0, 2)
          .join('-')
      ).find(b => b.id === id);

    function syncPlaces() {
      ST.bedsDel = ST.bedsDel || [];
      rooms().forEach(r => {
        r.places = bedsOf(r.id).length;
      });
    }
    const emp = tab => BASE.emp[tab] || ST.empAdd[tab];
    const roomStatus = id => ST.roomSt[id] || 'ok';
    const bedAssign = (b, ctx) => {
      const target = ctx || ST;
      if (target.assign && target.assign[b.id]) return target.assign[b.id];
      return { a: b.a || '', b: b.b || '' };
    };
    function whereIs(id, occ = ST.occ) {
      for (const k in occ) {
        if (occ[k].id === id) return k;
      }
      return null;
    }
    function korpuses() {
      const ks = [];
      rooms().forEach(r => {
        if (!ks.includes(r.k)) ks.push(r.k);
      });
      return ks;
    }
    const korpusInfo = k => KORPUS_INFO[k] || (ST.korpusAdd.find(x => x.k === k) || {}).info || '';
    const guestBy = id => BASE.guests[id];
    const masterBy = id => ST.masters.find(m => m.id === id);
    const sobjBy = id => BASE.sobj.find(o => o.id === id);
    const allLists = () => Object.assign({}, BASE.lists, ST.uploaded);

    function nextShiftDate() {
      return (
        Object.keys(allLists())
          .filter(d => d >= ST.today && !ST.applied[d])
          .sort()[0] || ''
      );
    }

    function stats(filter = () => true, occ = ST.occ) {
      let total = 0;
      let busy = 0;
      let free = 0;
      let rep = 0;
      let clean = 0;
      let out = 0;
      let guests = 0;
      const nextOut = nextShiftDate();
      rooms()
        .filter(filter)
        .forEach(r => {
          const st = roomStatus(r.id);
          if (st === 'rep') {
            rep++;
            return;
          }
          if (st === 'clean') clean++;
          bedsOf(r.id).forEach(b => {
            total++;
            const o = occ[b.id];
            if (o) {
              busy++;
              if (o.kind === 'G') guests++;
              if (o.out === nextOut) out++;
            } else {
              free++;
            }
          });
        });
      return {
        total,
        busy,
        free,
        rep,
        clean,
        out,
        guests,
        pct: total ? Math.round((busy / total) * 100) : 0,
      };
    }

    function logAct(who, text) {
      ST.lid = (ST.lid || 0) + 1;
      ST.log.unshift({ id: ST.lid, t: stamp(), who, text });
      if (ST.log.length > 300) ST.log.length = 300;
    }
    function notify(to, text, link = '') {
      ST.notif.unshift({ id: ST.nid++, to, text, t: stamp(), read: false, link });
    }
    const myNotif = to => ST.notif.filter(n => n.to === to);

    /* ---------- правила расселения ---------- */
    function personFromRow(r) {
      const e = emp(r.tab);
      return {
        kind: 'E',
        id: r.tab,
        name: r.name || (e && e.name) || '',
        sex: r.sex || (e && e.sex) || '',
        camp: r.camp || (e && e.camp) || '',
        shift: r.shift || (e && e.shift) || '',
        dept: r.dept || (e && e.dept) || '',
        pos: r.pos || (e && e.pos) || '',
        cat: e ? e.cat : ITR_RE.test(r.pos || '') ? 'ИТР' : 'Рабочий',
        known: !!e,
      };
    }
    function personFromEmp(e) {
      return {
        kind: 'E',
        id: e.tab,
        name: e.name,
        sex: e.sex,
        camp: e.camp,
        shift: e.shift,
        dept: e.dept,
        pos: e.pos,
        cat: e.cat,
        known: true,
      };
    }
    function personFromGuest(g) {
      return {
        kind: 'G',
        id: g.id,
        name: g.name,
        sex: g.sex,
        camp: 'П',
        shift: '',
        dept: g.org,
        pos: g.purpose,
      };
    }

    function prefKorpus(p) {
      if (p.kind === 'G') return p.sex === 'Ж' ? ['П3'] : ['П4'];
      if (p.camp === 'Л') return p.shift === 'Н' ? ['Л2', 'Л1'] : ['Л1', 'Л2'];
      if (p.sex === 'Ж') return ['П3'];
      if (
        ['Медслужба', 'Экология', 'Транспорт', 'Хозслужба', 'Служба безопасности'].includes(p.dept)
      ) {
        return ['П3', 'П2', 'П1'];
      }
      if (p.cat === 'ИТР') return ['П1', 'П2', 'П3'];
      return ['П2', 'П3', 'П1'];
    }

    function roomShifts(roomId, ctx = ST) {
      const s = new Set();
      bedsOf(roomId).forEach(b => {
        const o = ctx.occ[b.id];
        if (o && o.kind === 'E') {
          const e = emp(o.id) || ctx.extra?.[o.id];
          if (e && e.shift) s.add(e.shift);
        }
        const as = bedAssign(b, ctx);
        [as.a, as.b].forEach(t => {
          const e = t && (emp(t) || ctx.extra?.[t]);
          if (e && e.shift) s.add(e.shift);
        });
      });
      return s;
    }

    function hasWomenFloorInCamp(campCode) {
      return rooms().some(rm => rm.camp === campCode && rm.women);
    }

    /* Проверка кровати для человека. hard — нарушает правило, soft — допустимо при ручной правке */
    function checkBed(p, b, ctx = ST) {
      const r = room(b.room);
      const v = [];
      if (!r) return [{ hard: true, text: 'Комната не найдена' }];
      const st = (ctx.roomSt || ST.roomSt)[r.id] || 'ok';

      if (p.kind === 'E' && p.sex === 'Ж' && !hasWomenFloorInCamp(p.camp)) {
        v.push({
          hard: true,
          text: `В ${CAMPS[p.camp] || p.camp} нет женского этажа (женский этаж есть только в П3)`,
        });
      }
      if (r.camp !== p.camp) {
        v.push({ hard: true, text: 'Другой лагерь: человек живёт там, где работает' });
      }
      if (st === 'rep') {
        v.push({ hard: true, text: 'Комната на ремонте' });
      }
      if (p.kind === 'E' && r.k === 'П4') {
        v.push({ hard: false, text: 'Гостевой корпус П4: только вручную, если не хватает мест' });
      }
      if (p.kind === 'G' && !(r.k === 'П4' || r.women)) {
        v.push({ hard: true, text: 'Гости живут в П4, женщины на женском этаже П3' });
      }
      if (p.kind === 'G' && p.sex === 'Ж' && !r.women) {
        v.push({ hard: true, text: 'Женщины живут на женском этаже П3' });
      }
      if (p.kind === 'E' && p.sex === 'Ж' && !r.women) {
        v.push({ hard: true, text: 'Женщины живут на женском этаже П3' });
      }
      if (p.sex === 'М' && r.women) {
        v.push({ hard: true, text: 'Женский этаж' });
      }
      const o = ctx.occ[b.id];
      if (o && o.id !== p.id) {
        v.push({ hard: true, text: 'Кровать занята: ' + o.name });
      }
      if (p.kind === 'E' && p.shift) {
        const sh = roomShifts(r.id, ctx);
        sh.delete(p.shift);
        if (sh.size) {
          v.push({ hard: true, text: `В комнате живёт ${SHIFT[[...sh][0]].toLowerCase()} смена` });
        }
      }
      const as = bedAssign(b, ctx);
      if ((as.a || as.b) && as.a !== p.id && as.b !== p.id) {
        v.push({ hard: false, text: 'Кровать закреплена за другими сменщиками' });
      }
      if (st === 'clean') {
        v.push({ hard: false, text: 'Комната ждёт уборки' });
      }
      return v;
    }

    function findBeds(p, ctx = ST, strict = true) {
      const pref = prefKorpus(p);
      const res = [];
      beds().forEach(b => {
        const r = room(b.room);
        if (!r || r.camp !== p.camp) return;
        const v = checkBed(p, b, ctx);
        if (v.some(x => x.hard)) return;
        if (strict && v.length) return;
        const ki = pref.indexOf(r.k);
        const all = bedsOf(r.id);
        const fill = all.filter(x => ctx.occ[x.id]).length;
        res.push({
          b,
          v,
          score: (ki < 0 ? 9 : ki) * 1000 + (fill ? (all.length - fill) * 10 : 500) + r.floor,
        });
      });
      return res.sort((a, b) => a.score - b.score || a.b.id.localeCompare(b.b.id, 'ru'));
    }

    /* Единая безопасная функция закрепления сменщика за кроватью (гарантирует holder_a <> holder_b
       и запрещает молчаливое перезатирание существующей пары сменщиков) */
    function assignBedHolder(bedId, empId, ctx = ST) {
      const b = bedById(bedId);
      if (!b || !empId) return { ok: false, reason: 'invalid' };
      const cur = bedAssign(b, ctx);
      const a = cur.a || '';
      const bSlot = cur.b || '';
      if (a === empId || bSlot === empId) {
        return { ok: true, changed: false };
      }
      if (!a) {
        ctx.assign[bedId] = { a: empId, b: bSlot };
        return { ok: true, changed: true };
      }
      if (!bSlot) {
        ctx.assign[bedId] = { a, b: empId };
        return { ok: true, changed: true };
      }
      return { ok: false, reason: 'both_assigned' };
    }

    function unassignBed(bedId, empId, who) {
      const b = bedById(bedId);
      if (!b) return { ok: false, msg: 'Кровать не найдена' };
      const cur = bedAssign(b, ST);
      const a = cur.a || '';
      const bSlot = cur.b || '';
      if (a !== empId && bSlot !== empId) {
        return { ok: false, msg: 'Сотрудник не закреплён за этой кроватью' };
      }
      ST.assign[bedId] = {
        a: a === empId ? '' : a,
        b: bSlot === empId ? '' : bSlot,
      };
      const e = emp(empId);
      logAct(who, `Откреплена кровать ${bedId}: ${e ? e.name : empId}`);
      save();
      return { ok: true };
    }

    function arrivalsOf(tab) {
      const L = allLists();
      const key =
        Object.keys(L).sort().join(',') +
        '|' +
        Object.values(ST.uploaded || {})
          .map(x => `${x.date}:${x.arr.length}`)
          .join(',');
      if (!_arrIdx || _arrKey !== key) {
        _arrIdx = {};
        Object.keys(L)
          .sort()
          .forEach(d => {
            L[d].arr.forEach(x => {
              (_arrIdx[x.tab] = _arrIdx[x.tab] || []).push(d);
            });
          });
        _arrKey = key;
      }
      return _arrIdx[tab] || [];
    }

    function pairBed(p, r, ctx, date) {
      const out = r.out || addDays(date, 15);
      const pref = prefKorpus(p);
      const c = [];
      beds().forEach(b => {
        const rm = room(b.room);
        if (!rm || rm.camp !== p.camp || ctx.occ[b.id] || rm.k === 'П4') return;
        const a = bedAssign(b, ctx);
        const holders = [a.a, a.b].filter(Boolean);
        if (holders.length !== 1) return;
        const h = emp(holders[0]) || ctx.extra?.[holders[0]];
        if (!h || whereIs(holders[0], ctx.occ)) return;
        if (h.shift !== p.shift || (h.sex && h.sex !== p.sex)) return;
        const next = arrivalsOf(holders[0]).find(d => d >= date);
        if (next && next < out) return;
        if (checkBed(p, b, ctx).some(v => v.hard)) return;
        const ki = pref.indexOf(rm.k);
        c.push({ b, h: { name: h.name || holders[0] }, next, score: ki < 0 ? 9 : ki });
      });
      return c.sort((x, y) => x.score - y.score || x.b.id.localeCompare(y.b.id, 'ru'))[0];
    }

    function shortageReason(p, extra, ctx = ST) {
      if (p.kind === 'E' && p.sex === 'Ж' && !hasWomenFloorInCamp(p.camp)) {
        return (
          (extra ? extra + '. ' : '') +
          `В ${CAMPS[p.camp] || p.camp} нет женского этажа (женский этаж есть только в П3 Пионерского лагеря). Добавьте корпус с женским этажом или оформите перевод лагеря`
        );
      }
      const parts = [CAMPS[p.camp] || p.camp];
      if (p.kind === 'E' && p.shift) parts.push(SHIFT[p.shift].toLowerCase() + ' смена');
      if (p.sex === 'Ж') parts.push('женский этаж П3');
      let hint = '';
      if (p.camp === 'П') {
        const n = beds().filter(b => {
          const r = room(b.room);
          return r && r.k === 'П4' && !ctx.occ[b.id] && (ctx.roomSt || ST.roomSt)[r.id] !== 'rep';
        }).length;
        if (n) {
          hint = `. Подсказка: в гостевом П4 свободных кроватей: ${n}, можно разместить вручную`;
        }
      }
      return (
        (extra ? extra + '. ' : '') +
        'Нет свободной кровати по правилам: ' +
        parts.join(', ') +
        hint
      );
    }

    function buildPlan(list, base = ST, overrides = {}) {
      const ctx = {
        occ: { ...base.occ },
        assign: { ...base.assign },
        roomSt: { ...(base.roomSt || ST.roomSt) },
        extra: { ...(base.extra || {}) },
      };
      const dep = [];
      const arr = [];
      for (const r of list.dep) {
        const bed = whereIs(r.tab, ctx.occ);
        if (bed) {
          delete ctx.occ[bed];
          dep.push({ r, bed, ok: true });
        } else {
          dep.push({ r, bed: null, ok: false, reason: 'Не найден среди проживающих' });
        }
      }
      const holders = new Set();
      beds().forEach(b => {
        const a = bedAssign(b, ctx);
        if (a.a) holders.add(a.a);
        if (a.b) holders.add(a.b);
      });
      const rank = r => {
        if (holders.has(r.tab)) return 0;
        const p = personFromRow(r);
        return p.sex === 'Ж' ? 1 : prefKorpus(p)[0] === 'П1' ? 2 : 3;
      };
      const order = [...list.arr].sort(
        (a, b) =>
          rank(a) - rank(b) || String(a.tab).localeCompare(String(b.tab), 'ru', { numeric: true })
      );
      for (const r of order) {
        const p = personFromRow(r);
        const cur = whereIs(r.tab, ctx.occ);
        if (cur) {
          arr.push({ r, p, type: 'skip', bed: cur, reason: 'Уже проживает' });
          continue;
        }
        let item = null;
        let why = '';
        const ov = overrides[r.tab];
        if (ov === 'none') {
          item = { type: 'none', bed: null, reason: 'Комендант оставил без места' };
        } else if (ov) {
          const b = bedById(ov);
          const v = b ? checkBed(p, b, ctx) : [{ hard: true, text: 'Кровать не найдена' }];
          if (!v.some(x => x.hard)) {
            item = {
              type: 'manual',
              bed: ov,
              reason:
                'Выбрано комендантом' + (v.length ? ': ' + v.map(x => x.text).join('; ') : ''),
            };
          }
        }
        const own = beds().filter(b => {
          const a = bedAssign(b, ctx);
          return a.a === r.tab || a.b === r.tab;
        });
        if (!item) {
          for (const b of own) {
            const v = checkBed(p, b, ctx).filter(x => x.hard);
            if (!v.length) {
              item = { type: 'own', bed: b.id, reason: 'Закреплённая кровать' };
              break;
            }
            why = `Своя кровать ${b.id} недоступна: ${v[0].text.toLowerCase()}`;
          }
        }
        if (!item) {
          const pr = pairBed(p, r, ctx, list.date);
          if (pr) {
            item = {
              type: 'pair',
              bed: pr.b.id,
              reason:
                `Станет сменщиком: ${pr.h.name} (дома, следующий заезд ${pr.next ? ddmm(pr.next) : 'не запланирован'})` +
                (why ? '. ' + why : ''),
            };
          }
        }
        if (!item) {
          const c = findBeds(p, ctx, true)[0];
          if (c) {
            item = {
              type: own.length ? 'moved' : 'new',
              bed: c.b.id,
              reason: own.length ? why : p.known ? 'Нет закреплённой кровати' : 'Новый сотрудник',
            };
          } else {
            item = { type: 'none', bed: null, reason: shortageReason(p, why, ctx) };
          }
        }
        if (item.bed) {
          if (!p.known) {
            ctx.extra[r.tab] = { shift: p.shift, sex: p.sex, name: r.name };
          }
          const checkIn = r.in || list.date;
          const checkOut = r.out && r.out > checkIn ? r.out : addDays(checkIn, 15);
          ctx.occ[item.bed] = {
            kind: 'E',
            id: r.tab,
            name: r.name,
            in: checkIn,
            out: checkOut,
          };
          if (item.type !== 'own') {
            const targetRoom = room(bedById(item.bed).room);
            if (targetRoom && targetRoom.k !== 'П4') {
              assignBedHolder(item.bed, r.tab, ctx);
            }
          }
        }
        arr.push({ r, p, ...item });
      }
      return { date: list.date, src: list.src, dep, arr, ctx };
    }

    function pushHist(roomId, rec) {
      (ST.hist[roomId] = ST.hist[roomId] || []).unshift(rec);
    }

    function applyPlan(plan, who) {
      plan.dep
        .filter(d => d.ok)
        .forEach(d => {
          const o = ST.occ[d.bed];
          const rid = bedById(d.bed).room;
          pushHist(rid, { name: d.r.name, id: d.r.tab, in: o ? o.in : '', out: plan.date });
          if (roomStatus(rid) === 'ok') ST.roomSt[rid] = 'clean';
        });
      ST.occ = plan.ctx.occ;
      ST.assign = plan.ctx.assign;
      plan.arr.forEach(a => {
        if (!a.p.known && !ST.empAdd[a.r.tab]) {
          ST.empAdd[a.r.tab] = {
            tab: a.r.tab,
            name: a.r.name,
            sex: a.p.sex,
            dept: a.p.dept,
            pos: a.p.pos,
            cat: a.p.cat,
            camp: a.p.camp,
            shift: a.p.shift,
            grp: '',
            mate: '',
          };
        }
        if (a.type === 'none') {
          ST.noBed.push({ ...a.r, reason: a.reason, date: plan.date });
        }
        if (a.bed && a.type !== 'skip') {
          notify('tab:' + a.r.tab, `Пересменка ${ddmm(plan.date)}: ваше место ${a.bed}`);
        }
      });
      const s = {
        at: stamp(),
        dep: plan.dep.filter(d => d.ok).length,
        arr: plan.arr.filter(a => a.bed && a.type !== 'skip').length,
        none: plan.arr.filter(a => a.type === 'none').length,
        src: plan.src,
      };
      ST.applied[plan.date] = s;
      logAct(
        who,
        `Пересменка ${ddmm(plan.date)} проведена: выезд ${s.dep}, заселено ${s.arr}, без места ${s.none}`
      );
      save();
      return s;
    }

    /* ---------- ручные операции коменданта ---------- */
    function placePerson(p, bedId, who, dates = {}) {
      const prev = whereIs(p.id);
      const prevOcc = prev ? { ...ST.occ[prev] } : null;
      if (prev) {
        const prevRoomId = bedById(prev)?.room;
        delete ST.occ[prev];
        if (prevRoomId) {
          pushHist(prevRoomId, {
            name: prevOcc.name,
            id: prevOcc.id,
            in: prevOcc.in || '',
            out: ST.today,
          });
          if (roomStatus(prevRoomId) === 'ok') {
            ST.roomSt[prevRoomId] = 'clean';
          }
        }
      }
      const checkIn = dates.in || (prevOcc && prevOcc.in) || ST.today;
      let checkOut = dates.out || (prevOcc && prevOcc.out) || addDays(checkIn, 15);
      if (checkOut <= checkIn) {
        checkOut = addDays(checkIn, 1);
      }
      ST.occ[bedId] = {
        kind: p.kind,
        id: p.id,
        name: p.name,
        in: checkIn,
        out: checkOut,
      };
      if (p.kind === 'G') {
        ST.gst[p.id] = { st: 'in', bed: bedId };
      }
      ST.noBed = ST.noBed.filter(x => x.tab !== p.id);
      logAct(
        who,
        prev ? `${p.name}: переселение ${prev} → ${bedId}` : `${p.name}: заселение на ${bedId}`
      );
      notify(p.kind === 'G' ? 'g:' + p.id : 'tab:' + p.id, `Ваше место: ${bedId}`);
      save();
    }

    function evict(bedId, who, reason = 'Выезд') {
      const o = ST.occ[bedId];
      if (!o) return;
      const rid = bedById(bedId).room;
      pushHist(rid, { name: o.name, id: o.id, in: o.in, out: ST.today });
      delete ST.occ[bedId];
      if (o.kind === 'G') ST.gst[o.id] = { st: 'out', bed: '' };
      if (roomStatus(rid) === 'ok') ST.roomSt[rid] = 'clean';
      logAct(who, `${o.name}: ${reason.toLowerCase()}, ${bedId} освобождена`);
      save();
    }

    function setRoomStatus(id, st, who) {
      if (st === 'ok') delete ST.roomSt[id];
      else ST.roomSt[id] = st;
      logAct(
        who,
        `Комната ${id}: ${{ ok: 'работает', rep: 'на ремонте', clean: 'нужна уборка' }[st]}`
      );
      save();
    }

    function markRoomsCleaned(roomIds, who) {
      const cleaned = [];
      const unique = [...new Set(roomIds || [])];
      for (const id of unique) {
        const r = room(id);
        if (!r) continue;
        if (roomStatus(id) === 'clean') {
          delete ST.roomSt[id];
          cleaned.push(id);
        }
      }
      if (!cleaned.length) {
        return { ok: false, msg: 'Нет комнат со статусом «Уборка» среди выбранных' };
      }
      logAct(
        who,
        `Уборка завершена (${cleaned.length} комн.): ${cleaned.slice(0, 10).join(', ')}${cleaned.length > 10 ? '…' : ''}`
      );
      save();
      return { ok: true, count: cleaned.length, cleaned };
    }

    function addKorpus({ k, camp, info, floors, perFloor, places, womenFloors }, who) {
      if (!/^[А-ЯA-Z]{1,2}\d{1,2}$/i.test(k)) return 0;
      const pl = (Array.isArray(places) ? places : [places]).map(x =>
        Math.min(12, Math.max(1, Math.round(+x) || 1))
      );
      if (!ST.korpusAdd.find(x => x.k === k)) ST.korpusAdd.push({ k, camp, info });
      let n = 0;
      let total = 0;
      for (let f = 1; f <= floors; f++) {
        for (let i = 1; i <= perFloor; i++) {
          const id = `${k}-${f}${String(i).padStart(2, '0')}`;
          if (room(id)) continue;
          const cap = pl[(i - 1) % pl.length];
          ST.roomsAdd.push({
            id,
            k,
            camp,
            floor: f,
            places: cap,
            women: womenFloors.includes(f),
            rep: false,
          });
          for (let j = 1; j <= cap; j++) {
            ST.bedsAdd.push({ id: `${id}-${j}`, room: id, a: '', b: '' });
          }
          n++;
          total += cap;
        }
      }
      invalidateCaches();
      syncPlaces();
      logAct(who, `Добавлен корпус ${k}: ${n} комнат, ${total} мест`);
      save();
      return n;
    }

    function setRoomPlaces(roomId, n, who) {
      const r = room(roomId);
      if (!r) return { ok: false, msg: 'Нет такой комнаты' };
      n = Math.round(+n);
      if (!(n >= 1 && n <= 12)) return { ok: false, msg: 'В комнате может быть от 1 до 12 мест' };
      const cur = bedsOf(roomId);
      if (n === cur.length) return { ok: true };
      if (n > cur.length) {
        const ids = new Set(cur.map(b => b.id));
        let i = 1;
        for (let k = cur.length; k < n; k++) {
          while (ids.has(`${roomId}-${i}`)) i++;
          const id = `${roomId}-${i}`;
          ids.add(id);
          const di = ST.bedsDel.indexOf(id);
          if (di >= 0) ST.bedsDel.splice(di, 1);
          else ST.bedsAdd.push({ id, room: roomId, a: '', b: '' });
        }
      } else {
        const free = [...cur].reverse().filter(b => {
          const a = bedAssign(b);
          return !ST.occ[b.id] && !a.a && !a.b;
        });
        const need = cur.length - n;
        if (free.length < need) {
          return {
            ok: false,
            msg: `Убрать можно только свободные и не закреплённые кровати, таких сейчас ${free.length}`,
          };
        }
        free.slice(0, need).forEach(b => {
          const ai = ST.bedsAdd.findIndex(x => x.id === b.id);
          if (ai >= 0) ST.bedsAdd.splice(ai, 1);
          else ST.bedsDel.push(b.id);
          delete ST.assign[b.id];
        });
      }
      invalidateCaches();
      syncPlaces();
      logAct(who, `Комната ${roomId}: теперь ${n} ${n === 1 ? 'место' : n < 5 ? 'места' : 'мест'}`);
      save();
      return { ok: true };
    }

    function applyShift(date, overrides, who) {
      const L = allLists()[date];
      if (!L) return { ok: false, msg: 'Нет списка на эту дату' };
      if (ST.applied[date]) return { ok: false, msg: 'Пересменка на эту дату уже проведена' };
      return { ok: true, ...applyPlan(buildPlan(L, ST, overrides || {}), who) };
    }

    function placeManual(kind, id, bedId, who) {
      const b = bedById(bedId);
      if (!b) return { ok: false, msg: 'Кровать не найдена' };
      const prev = whereIs(id);
      if (prev === bedId) return { ok: false, msg: 'Человек уже занимает эту кровать' };
      let p;
      let dates = {};
      if (kind === 'G') {
        const g = guestBy(id);
        if (!g) return { ok: false, msg: 'Гость не найден' };
        p = personFromGuest(g);
        if (!prev) {
          dates = { in: ST.today, out: g.out > ST.today ? g.out : addDays(ST.today, 1) };
        }
      } else {
        const e = emp(id);
        const nb = ST.noBed.find(x => x.tab === id);
        if (!e && !nb) return { ok: false, msg: 'Сотрудник не найден' };
        p = e ? personFromEmp(e) : personFromRow(nb);
        if (nb && !prev) dates = { in: nb.in || ST.today, out: nb.out };
      }
      const hard = checkBed(p, b, ST).find(v => v.hard);
      if (hard) return { ok: false, msg: hard.text };
      if (kind === 'E' && !emp(id)) {
        ST.empAdd[id] = {
          tab: id,
          name: p.name,
          sex: p.sex,
          dept: p.dept || '',
          pos: p.pos || '',
          cat: p.cat,
          camp: p.camp,
          shift: p.shift,
          grp: '',
          mate: '',
        };
      }
      placePerson(p, bedId, who, dates);
      if (kind === 'E' && room(b.room).k !== 'П4') {
        assignBedHolder(bedId, id, ST);
      }
      save();
      return { ok: true, name: p.name };
    }

    function useUpload(L, who) {
      ST.uploaded[L.date] = {
        date: L.date,
        arr: L.arr,
        dep: L.dep,
        src: L.src,
        bad: L.bad || 0,
      };
      _arrIdx = null;
      logAct(
        who,
        `Загружен список ${L.src}: заезд ${L.arr.length}, выезд ${L.dep.length}` +
          (L.bad ? `, строк с ошибками: ${L.bad}` : '')
      );
      save();
      return { ok: true };
    }

    function cancelBooking(id, who, byKom) {
      const b = ST.books.find(x => x.id === id);
      if (!b) return { ok: false, msg: 'Бронь не найдена' };
      ST.books = ST.books.filter(x => x.id !== id);
      if (byKom && /^\d+$/.test(b.by)) {
        notify('tab:' + b.by, `Бронь площадки ${ddmm(b.date)} ${b.start} отменена комендантом`);
      }
      if (byKom) {
        logAct(who, `Отменена бронь площадки ${ddmm(b.date)} ${b.start}: ${b.byName}`);
      }
      save();
      return { ok: true };
    }

    function addMaster({ name, spec, cat }, who) {
      const id = 'm' + (Math.max(0, ...ST.masters.map(m => +m.id.slice(1) || 0)) + 1);
      ST.masters.push({ id, name, spec, cats: [cat] });
      logAct(who, `Добавлен мастер ${name}, ${spec.toLowerCase()}`);
      save();
      return { ok: true, id };
    }

    function masterTake(id, mid) {
      const t = ST.tickets.find(x => x.id === id);
      const m = masterBy(mid);
      if (!t || !m) return { ok: false, msg: 'Заявка не найдена' };
      if (t.st !== 'new') return { ok: false, msg: 'Заявку уже взяли в работу' };
      ticketUpdate(id, { master: m.id, st: 'work' }, m.name, `Взял в работу: ${m.name}`);
      notify('kom', `${m.name} взял заявку № ${t.no}`);
      save();
      return { ok: true };
    }

    function masterDone(id, mid, comment) {
      const t = ST.tickets.find(x => x.id === id);
      const m = masterBy(mid);
      if (!t || !m || t.master !== mid) return { ok: false, msg: 'Это не ваша заявка' };
      ticketUpdate(id, { st: 'done' }, m.name, 'Выполнено' + (comment ? ': ' + comment : ''));
      return { ok: true };
    }

    function masterNote(id, mid) {
      const t = ST.tickets.find(x => x.id === id);
      const m = masterBy(mid);
      if (!t || !m || t.master !== mid) return { ok: false, msg: 'Это не ваша заявка' };
      ticketUpdate(id, {}, m.name, 'Нужна деталь, ремонт отложен');
      notify('kom', `Мастер ${m.name}: по заявке № ${t.no} нужна деталь`);
      save();
      return { ok: true };
    }

    function tenantReopen(id, by, name) {
      const t = ST.tickets.find(x => x.id === id);
      if (!t || t.by !== by) return { ok: false, msg: 'Это не ваша заявка' };
      if (t.st !== 'done') return { ok: false, msg: 'Заявка ещё не закрыта' };
      ticketUpdate(id, { st: 'work' }, name, 'Жилец: не исправлено');
      notify('kom', `Заявка № ${t.no} возвращена жильцом`);
      save();
      return { ok: true };
    }

    function clearAtt(key) {
      ST.att[key] = [];
      save();
      return { ok: true };
    }

    function markAttAll(key) {
      const s = sessByKey(key);
      if (!s) return { ok: false, msg: 'Занятие не найдено' };
      const regs = regsOf(key)
        .filter(r => r.id)
        .slice(0, s.cap)
        .map(r => r.id);
      ST.att[key] = [...new Set(regs)];
      save();
      return { ok: true, count: ST.att[key].length };
    }

    function readNotifs(key) {
      myNotif(key).forEach(n => {
        n.read = true;
      });
      save();
      return { ok: true };
    }

    /* ---------- инвентарь ---------- */
    function inventory(roomId) {
      if (!ST.inv[roomId]) {
        const r = room(roomId);
        const items = [
          ['Кровать', r.places],
          ['Матрас', r.places],
          ['Тумбочка', r.places],
          ['Шкаф', 1],
          ['Стол', 1],
          ['Стул', r.places],
          ['Санузел и душ', 1],
        ];
        if (['П1', 'П4'].includes(r.k)) items.push(['Телевизор', 1], ['Холодильник', 1]);
        return items.map(([name, qty], i) => ({
          id: roomId + ':' + i,
          name,
          qty,
          st: 'ok',
          log: [],
        }));
      }
      return ST.inv[roomId];
    }

    function setInv(roomId, itemId, st, note, who) {
      const list = inventory(roomId).map(x => ({ ...x }));
      const it = list.find(x => x.id === itemId);
      if (!it) return;
      it.st = st;
      it.log = [
        {
          t: stamp(),
          text: note || { ok: 'В норме', broken: 'Сломано', repair: 'В ремонте' }[st],
          who,
        },
        ...(it.log || []),
      ];
      ST.inv[roomId] = list;
      logAct(
        who,
        `${roomId}: ${it.name} — ${{ ok: 'в норме', broken: 'сломано', repair: 'в ремонте' }[st]}`
      );
      save();
    }

    /* ---------- заявки ---------- */
    function repeatsFor(roomId, cat, exceptId) {
      return ST.tickets.filter(
        t =>
          t.room === roomId &&
          t.cat === cat &&
          t.id !== exceptId &&
          daysBetween(t.created.slice(0, 10), ST.today) <= 30
      ).length;
    }

    function suggestMaster(cat) {
      return ST.masters.find(m => m.cats.includes(cat)) || ST.masters[ST.masters.length - 1];
    }

    function createTicket({ room: roomId, bed, by, byName, cat, text, urgent, photos = [] }) {
      const no = ++ST.tno;
      const t = {
        id: 't' + no,
        no,
        room: roomId,
        bed: bed || '',
        by,
        byName,
        cat,
        text,
        urgent: !!urgent,
        photos,
        st: 'new',
        master: '',
        created: stamp(),
        updated: stamp(),
        hist: [{ t: stamp(), text: 'Заявка создана', who: byName }],
      };
      ST.tickets.unshift(t);
      notify(
        'kom',
        `Новая заявка № ${no}, ${roomId}: ${text.slice(0, 60)}`,
        '#/kom/tickets?id=' + t.id
      );
      logAct(byName, `Заявка № ${no} (${cat}) по комнате ${roomId}`);
      save();
      return t;
    }

    function ticketTo(t) {
      return t.by.startsWith('Г-') ? 'g:' + t.by : 'tab:' + t.by;
    }

    function ticketUpdate(id, patch, who, note) {
      const t = ST.tickets.find(x => x.id === id);
      if (!t) return;
      Object.assign(t, patch);
      t.updated = stamp();
      t.hist.push({ t: stamp(), text: note, who });
      if (patch.st || patch.master) notify(ticketTo(t), `Заявка № ${t.no}: ${note}`);
      if (patch.master) {
        notify(
          'mas:' + patch.master,
          `Вам назначена заявка № ${t.no}, ${t.room}: ${t.text.slice(0, 50)}`
        );
      }
      if (patch.st === 'done' && who !== 'Комендант') {
        notify('kom', `Заявка № ${t.no} выполнена: ${t.room}`);
      }
      logAct(who, `Заявка № ${t.no}: ${note}`);
      save();
    }

    /* ---------- спорт ---------- */
    function sessionsOn(date, camp) {
      const d = WD[wdIdx(date)];
      return BASE.sched
        .filter(s => s.day === d && (!camp || s.camp === camp))
        .map(s => {
          const o = sobjBy(s.obj);
          return {
            ...s,
            date,
            key: `${date}|${s.obj}|${s.start}`,
            name: o.name,
            cap: o.cap,
            instr: o.instr,
          };
        })
        .sort((a, b) => a.start.localeCompare(b.start));
    }

    const regsOf = key => ST.regs[key] || [];
    function sessByKey(key) {
      const [date, obj, start] = String(key || '').split('|');
      if (!isValidIsoDate(date)) return undefined;
      return sessionsOn(date).find(s => s.obj === obj && s.start === start);
    }

    function walkIn(key, id, name) {
      const s = sessByKey(key);
      if (!s) return { ok: false, msg: 'Занятие не найдено' };
      const r = register(s, id, name);
      if (!r.ok && r.msg !== 'Вы уже записаны') return r;
      markAtt(key, id, true);
      return { ok: true };
    }

    function sessionPast(sess) {
      return (
        sess.date < ST.today || (sess.date === ST.today && toMin(sess.end) <= toMin(nowTime()))
      );
    }

    function register(sess, who, name) {
      const list = regsOf(sess.key);
      if (list.find(x => x.id === who)) return { ok: false, msg: 'Вы уже записаны' };
      if (list.length >= sess.cap) return { ok: false, msg: 'Мест нет' };
      ST.regs[sess.key] = [...list, { id: who, name }];
      save();
      return { ok: true };
    }

    function unregister(sess, who) {
      ST.regs[sess.key] = regsOf(sess.key).filter(x => x.id !== who);
      const w = ST.wait[sess.key] || [];
      if (w.length && regsOf(sess.key).length < sess.cap) {
        const nx = w.shift();
        ST.regs[sess.key].push(nx);
        ST.wait[sess.key] = w;
        notify(
          nx.id.startsWith('Г-') ? 'g:' + nx.id : 'tab:' + nx.id,
          `Освободилось место: ${sess.name}, ${ddmm(sess.date)} в ${sess.start}. Вы записаны`
        );
      }
      save();
    }

    function joinWait(sess, who, name) {
      const w = ST.wait[sess.key] || [];
      if (!w.find(x => x.id === who)) w.push({ id: who, name });
      ST.wait[sess.key] = w;
      save();
      return w.findIndex(x => x.id === who) + 1;
    }

    function leaveWait(sess, who) {
      ST.wait[sess.key] = (ST.wait[sess.key] || []).filter(x => x.id !== who);
      save();
    }

    function markAtt(key, id, on) {
      const a = new Set(ST.att[key] || []);
      if (on) a.add(id);
      else a.delete(id);
      ST.att[key] = [...a];
      save();
    }

    function fieldBusy(fieldId, date) {
      const secs = sessionsOn(date)
        .filter(s => s.obj === fieldId)
        .map(s => ({
          start: s.start,
          end: s.end,
          kind: 'sec',
          title: 'Секция · ' + s.instr,
          people: regsOf(s.key).length + ' из ' + s.cap,
        }));
      const bk = ST.books
        .filter(b => b.field === fieldId && b.date === date)
        .map(b => ({ ...b, kind: 'book' }));
      return secs.concat(bk).sort((a, b) => a.start.localeCompare(b.start));
    }

    function bookField({ field, date, start, dur, people, comment, by, byName }) {
      const s = toMin(start);
      const e = s + dur;
      if (e > 23 * 60) return { ok: false, msg: 'Площадка работает до 23:00' };
      const clash = fieldBusy(field, date).find(x => s < toMin(x.end) && e > toMin(x.start));
      if (clash) {
        return {
          ok: false,
          msg: `Пересекается: ${clash.start}–${clash.end}, ${clash.kind === 'sec' ? 'секция' : clash.byName}`,
        };
      }
      const mine = ST.books.filter(b => b.by === by && b.date >= ST.today).length;
      if (mine >= 2) return { ok: false, msg: 'Не больше двух активных броней на человека' };
      const id = genBookingId();
      ST.books.push({
        id,
        field,
        date,
        start,
        end: fromMin(e),
        people,
        comment,
        by,
        byName,
        created: stamp(),
      });
      save();
      return { ok: true, id };
    }

    /* ---------- автоматический расчёт графика уборки комнат ---------- */
    function buildCleaningSchedule(params = {}) {
      const cfg = { ...CLEANING_DEFAULTS, ...(ST.cleaningCfg || {}) };
      const rawDate = params.date && isValidIsoDate(params.date) ? params.date : '';
      const date = rawDate || nextShiftDate() || ST.today;
      const days = Math.min(15, Math.max(1, Math.round(+params.days || 1)));
      const camp = ['П', 'Л'].includes(params.camp) ? params.camp : 'all';
      const korpus = params.korpus ? String(params.korpus).toUpperCase() : '';
      const scope = ['all', 'now', 'scheduled'].includes(params.scope) ? params.scope : 'all';
      const windowStart =
        typeof params.windowStart === 'string' && /^\d{2}:\d{2}$/.test(params.windowStart)
          ? params.windowStart
          : '';
      const windowMins = Math.min(
        180,
        Math.max(15, Math.round(+params.windowMins || cfg.windowMins))
      );

      const dates = Array.from({ length: days }, (_, i) => addDays(date, i));
      const dateTo = dates[dates.length - 1];
      const targetSet = new Set(dates);
      const lists = allLists();

      /* симуляция движения проживающих от ST.today до конца выбранного горизонта */
      const byDate = {};
      if (dateTo >= ST.today) {
        let simCtx = {
          occ: { ...ST.occ },
          assign: { ...ST.assign },
          roomSt: { ...ST.roomSt },
          extra: {},
        };
        const span = Math.max(0, daysBetween(ST.today, dateTo));
        for (let step = 0; step <= span; step++) {
          const cur = addDays(ST.today, step);
          const occBefore = { ...simCtx.occ };
          const list = lists[cur] && !ST.applied[cur] ? lists[cur] : null;
          const plan = list ? buildPlan(list, simCtx) : null;
          if (targetSet.has(cur)) {
            byDate[cur] = { occBefore, plan, list };
          }
          if (plan) {
            simCtx = plan.ctx;
          }
          for (const [bid, o] of Object.entries(simCtx.occ)) {
            if (o.out === cur) delete simCtx.occ[bid];
          }
        }
      }
      for (const d of dates) {
        if (!byDate[d]) {
          byDate[d] = { occBefore: { ...ST.occ }, plan: null, list: lists[d] || null };
        }
      }

      const matchRoom = r => (camp === 'all' || r.camp === camp) && (!korpus || r.k === korpus);
      const entries = new Map();
      const excludedRepair = [];

      const getOrInit = (itemDate, r, occBefore) => {
        const key = days === 1 ? r.id : `${itemDate}|${r.id}`;
        if (!entries.has(key)) {
          entries.set(key, {
            key,
            date: itemDate,
            room: r,
            occBefore,
            isCurrentClean: false,
            vacatingBeds: new Set(),
            sources: new Set(),
            arriving: [],
            departing: [],
          });
        }
        return entries.get(key);
      };

      /* Источник 1: комнаты, которые уже сейчас со статусом clean */
      if (scope === 'all' || scope === 'now') {
        rooms()
          .filter(r => matchRoom(r) && roomStatus(r.id) === 'clean')
          .forEach(r => {
            const d = days === 1 ? date : ST.today;
            const entry = getOrInit(d, r, byDate[d]?.occBefore || ST.occ);
            entry.isCurrentClean = true;
            entry.sources.add('Сейчас на уборке');
          });
      }

      /* Источники 2 и 3: график пересменок (цикл 15 дней) и выезды по дате out (вахтовики и гости) */
      if (scope === 'all' || scope === 'scheduled') {
        for (const d of dates) {
          const { occBefore, plan } = byDate[d];
          const roomDeps = new Map();
          const roomArrs = new Map();

          if (plan) {
            plan.dep
              .filter(x => x.ok && x.bed)
              .forEach(x => {
                const b = bedById(x.bed);
                if (!b) return;
                const r = room(b.room);
                if (!r || !matchRoom(r)) return;
                if (!roomDeps.has(r.id)) roomDeps.set(r.id, []);
                roomDeps.get(r.id).push({
                  bed: x.bed,
                  name: x.r.name,
                  id: x.r.tab,
                  source: 'Пересменка 15 дн.',
                });
              });
            plan.arr
              .filter(x => x.bed && x.type !== 'skip')
              .forEach(x => {
                const b = bedById(x.bed);
                if (!b) return;
                const r = room(b.room);
                if (!r || !matchRoom(r)) return;
                if (!roomArrs.has(r.id)) roomArrs.set(r.id, []);
                roomArrs.get(r.id).push({
                  bed: x.bed,
                  name: x.r.name,
                  id: x.r.tab,
                  shift: x.p.shift,
                });
              });
          }

          /* Проверка всех проживающих (вахтовиков и гостей), у кого дата выезда === d */
          Object.entries(occBefore).forEach(([bedId, o]) => {
            if (o.out !== d) return;
            const b = bedById(bedId);
            if (!b) return;
            const r = room(b.room);
            if (!r || !matchRoom(r)) return;
            if (!roomDeps.has(r.id)) roomDeps.set(r.id, []);
            const list = roomDeps.get(r.id);
            if (!list.some(x => x.bed === bedId)) {
              list.push({
                bed: bedId,
                name: o.name,
                id: o.id,
                source: o.kind === 'G' ? 'Выезд гостя' : 'Выезд по графику 15 дн.',
              });
            }
          });

          for (const [rid, deps] of roomDeps.entries()) {
            const r = room(rid);
            if (roomStatus(rid) === 'rep') {
              excludedRepair.push({
                room: rid,
                date: d,
                camp: r.camp,
                korpus: r.k,
                floor: r.floor,
              });
              continue;
            }
            const entry = getOrInit(d, r, occBefore);
            deps.forEach(x => {
              entry.vacatingBeds.add(x.bed);
              entry.sources.add(x.source);
              entry.departing.push({ bed: x.bed, name: x.name, id: x.id });
            });
            const arrs = roomArrs.get(rid) || [];
            arrs.forEach(a => entry.arriving.push(a));
          }
        }
      }

      /* Сборка финальных строк и приоритизация */
      const items = [];
      for (const entry of entries.values()) {
        const r = entry.room;
        if (roomStatus(r.id) === 'rep') {
          excludedRepair.push({
            room: r.id,
            date: entry.date,
            camp: r.camp,
            korpus: r.k,
            floor: r.floor,
          });
          continue;
        }
        const roomBeds = bedsOf(r.id);
        const totalBeds = roomBeds.length;
        const occNow = roomBeds.filter(b => !!ST.occ[b.id]).length;

        let remainingCount = 0;
        let bedsToClean = 0;

        if (entry.vacatingBeds.size > 0) {
          remainingCount = roomBeds.filter(
            b => !!entry.occBefore[b.id] && !entry.vacatingBeds.has(b.id)
          ).length;
          bedsToClean = entry.vacatingBeds.size;
          if (entry.isCurrentClean) {
            bedsToClean = Math.min(totalBeds, Math.max(bedsToClean, totalBeds - remainingCount));
          }
        } else {
          remainingCount = occNow;
          bedsToClean = Math.max(1, totalBeds - occNow);
        }

        const isPartial = remainingCount > 0;
        const arrivingCount = entry.arriving.length;

        /* Определение смены комнаты */
        const shiftSet = roomShifts(r.id, { occ: entry.occBefore, assign: ST.assign });
        entry.arriving.forEach(a => {
          if (a.shift) shiftSet.add(a.shift);
        });
        const shiftCode = shiftSet.has('Н') ? 'Н' : shiftSet.has('Д') ? 'Д' : '';

        let priority = 'planned';
        let priorityRank = 2;
        let priorityLabel = 'Плановая';
        let winStart = '';
        let winEnd = '';
        let windowLabel = 'После выезда';

        if (arrivingCount > 0) {
          priority = 'urgent';
          priorityRank = 0;
          priorityLabel = 'Срочно (окно 1 час)';
          winStart =
            windowStart ||
            (shiftCode === 'Д'
              ? cfg.dayStart
              : shiftCode === 'Н'
                ? cfg.nightStart
                : cfg.defaultStart);
          winEnd = fromMin(toMin(winStart) + windowMins);
          windowLabel = `${winStart}–${winEnd}`;
        } else if (entry.isCurrentClean) {
          priority = 'now';
          priorityRank = 1;
          priorityLabel = 'Сейчас на уборке';
          windowLabel = 'В течение дня';
        }

        const notes = [];
        if (r.women) notes.push('Женский этаж П3');
        if (r.k === 'П4') notes.push('Гостевой корпус П4');
        if (isPartial) notes.push(`В комнате остаётся жилец (${remainingCount})`);

        items.push({
          date: entry.date,
          room: r.id,
          camp: r.camp,
          campName: CAMPS[r.camp],
          korpus: r.k,
          floor: r.floor,
          shift: shiftCode,
          shiftLabel: shiftCode ? SHIFT[shiftCode] : '—',
          priority,
          priorityRank,
          priorityLabel,
          windowStart: winStart,
          windowEnd: winEnd,
          windowLabel,
          sources: [...entry.sources],
          sourceLabel: [...entry.sources].join(', '),
          bedsToClean,
          totalBeds,
          remainingCount,
          isPartial,
          volumeLabel: isPartial
            ? `Частично (${bedsToClean} из ${totalBeds}, есть жилец)`
            : `Вся комната (${bedsToClean} из ${totalBeds})`,
          arrivingCount,
          arrivalLabel: arrivingCount > 0 ? `Да, ${arrivingCount} чел.` : 'Нет',
          notes: notes.join('; '),
          isCurrentClean: entry.isCurrentClean,
          roomStatus: roomStatus(r.id),
        });
      }

      /* Сортировка маршрута обхода: Приоритет -> Дата -> Лагерь -> Корпус -> Этаж -> Комната */
      items.sort(
        (a, b) =>
          a.priorityRank - b.priorityRank ||
          a.date.localeCompare(b.date) ||
          (a.camp === b.camp ? 0 : a.camp === 'П' ? -1 : 1) ||
          a.korpus.localeCompare(b.korpus, 'ru', { numeric: true }) ||
          a.floor - b.floor ||
          a.room.localeCompare(b.room, 'ru', { numeric: true })
      );

      /* Сводка по корпусам и этажам */
      const bldMap = new Map();
      for (const it of items) {
        const key = `${it.camp}|${it.korpus}|${it.floor}`;
        if (!bldMap.has(key)) {
          bldMap.set(key, {
            camp: it.camp,
            campName: it.campName,
            korpus: it.korpus,
            floor: it.floor,
            rooms: 0,
            urgent: 0,
            now: 0,
            planned: 0,
            linenSets: 0,
          });
        }
        const row = bldMap.get(key);
        row.rooms += 1;
        if (it.priority === 'urgent') row.urgent += 1;
        else if (it.priority === 'now') row.now += 1;
        else row.planned += 1;
        row.linenSets += it.bedsToClean;
      }

      const byBuilding = [...bldMap.values()].sort(
        (a, b) =>
          (a.camp === b.camp ? 0 : a.camp === 'П' ? -1 : 1) ||
          a.korpus.localeCompare(b.korpus, 'ru', { numeric: true }) ||
          a.floor - b.floor
      );

      const defaultWinStart = windowStart || cfg.defaultStart;
      const defaultWinEnd = fromMin(toMin(defaultWinStart) + windowMins);

      return {
        params: {
          date,
          dateTo,
          days,
          camp,
          korpus,
          scope,
          windowStart: defaultWinStart,
          windowMins,
        },
        summary: {
          date,
          dateTo,
          days,
          camp,
          campName: camp === 'all' ? 'Оба лагеря' : CAMPS[camp],
          korpus: korpus || 'Все корпуса',
          totalRooms: items.length,
          urgentRooms: items.filter(x => x.priority === 'urgent').length,
          nowRooms: items.filter(x => x.priority === 'now').length,
          plannedRooms: items.filter(x => x.priority === 'planned').length,
          totalLinenSets: items.reduce((acc, x) => acc + x.bedsToClean, 0),
          excludedRepairCount: excludedRepair.length,
          windowLabel: `${defaultWinStart}–${defaultWinEnd} (${windowMins} мин)`,
          byBuilding,
        },
        items,
        excludedRepair,
      };
    }

    /* ---------- демо-наполнение ---------- */
    function seed() {
      const R = rng(42);
      const onsite = { П: [], Л: [] };
      Object.entries(ST.occ).forEach(([, o]) => {
        if (o.kind !== 'E') return;
        const e = emp(o.id);
        if (e) onsite[e.camp].push(e);
      });
      for (let i = -1; i < 7; i++) {
        const date = addDays(ST.today, i);
        sessionsOn(date).forEach(s => {
          let n = Math.floor(s.cap * (0.25 + R() * 0.7));
          if (s.key === '2026-12-10|П:Фитнес-зал|17:00') n = 12;
          if (s.key === '2026-12-12|П:Фитнес-зал|17:00') n = 20;
          if (s.key === '2026-12-12|П:Волейбол|17:00') n = 9;
          const pool = onsite[s.camp].filter(
            e => e.tab !== '1360' && !overlapsShift(e.shift, s.start, s.end)
          );
          const picked = new Set();
          while (picked.size < Math.min(n, pool.length)) {
            picked.add(pool[Math.floor(R() * pool.length)]);
          }
          ST.regs[s.key] = [...picked].map(e => ({ id: e.tab, name: e.name }));
          if (date < ST.today || (date === ST.today && s.end < '12:00')) {
            ST.att[s.key] = ST.regs[s.key].filter(() => R() < 0.8).map(x => x.id);
          }
        });
      }
      if (ST.regs['2026-12-10|П:Фитнес-зал|17:00']) {
        ST.regs['2026-12-10|П:Фитнес-зал|17:00'].push({
          id: '1360',
          name: 'Сатыбалдиев Акылбек',
        });
      }
      ST.wait['2026-12-12|П:Фитнес-зал|17:00'] = [{ id: '1366', name: 'Бейшеналиев Темирлан' }];
      ST.books.push(
        {
          id: 'b1',
          field: 'П:Футбол',
          date: '2026-12-12',
          start: '15:00',
          end: '16:30',
          people: 10,
          comment: 'Цех ЗИФ, играем 5 на 5',
          by: '1300',
          byName: 'Цех ЗИФ',
          created: '2026-12-09 18:00',
        },
        {
          id: 'b2',
          field: 'П:Волейбол',
          date: '2026-12-10',
          start: '18:00',
          end: '19:30',
          people: 8,
          comment: 'Ремонтная служба',
          by: '1320',
          byName: 'Ремонтная служба',
          created: '2026-12-09 20:10',
        },
        {
          id: 'b3',
          field: 'П:Футбол',
          date: '2026-12-10',
          start: '17:00',
          end: '18:30',
          people: 14,
          comment: 'Энергетики против транспорта',
          by: '1003',
          byName: 'Чотонов Данияр',
          created: '2026-12-10 08:12',
        }
      );
      const T = [
        ['П2-214', '1310', 'Течёт смеситель в душе, вода на полу', 0, '2026-12-10 08:41'],
        ['П3-207', '1488', 'Сломалась ножка кровати, кровать шатается', 0, '2026-12-10 07:55'],
        ['П1-105', '1015', 'Батарея еле тёплая, в комнате холодно ночью', 0, '2026-12-10 06:30'],
        ['П2-118', '1240', 'Не работает розетка у кровати 2', 'm2', '2026-12-09 21:10'],
        ['Л1-112', '1702', 'Не закрывается дверь, сломан замок', 'm3', '2026-12-09 19:02'],
        ['Л2-205', '1890', 'Перегорела лампа в коридоре блока', 'm2', '2026-12-09 15:20'],
        ['П3-102', '1460', 'Не включается телевизор в комнате отдыха', 'done', '2026-12-08 12:00'],
        ['П3-207', '1489', 'Скрипит кровать, отходит спинка', 'done', '2026-11-25 10:00'],
      ];
      T.forEach(([rid, by0, text, m, t]) => {
        const by = (ST.occ[rid + '-1'] || ST.occ[rid + '-2'] || { id: by0 }).id;
        const c = classify(text);
        const e = emp(by);
        const no = ++ST.tno;
        const done = m === 'done';
        const master = done ? suggestMaster(c.cat).id : m || '';
        const hist = [{ t, text: 'Заявка создана', who: e ? e.name : by }];
        if (master) {
          hist.push({ t, text: 'Назначен мастер: ' + masterBy(master).name, who: 'Комендант' });
        }
        if (done) {
          hist.push({
            t: t.slice(0, 11) + '16:20',
            text: 'Выполнено',
            who: masterBy(master).name,
          });
        }
        ST.tickets.push({
          id: 't' + no,
          no,
          room: rid,
          bed: '',
          by,
          byName: e ? e.name : by,
          cat: c.cat,
          text,
          urgent: c.urgent,
          photos: [],
          st: done ? 'done' : master ? 'work' : 'new',
          master,
          created: t,
          updated: t,
          hist,
        });
      });
      ST.tickets.reverse();
      const tkt = (rid, by, text) => {
        const c = classify(text);
        const no = ++ST.tno;
        const e = emp(by);
        ST.tickets.unshift({
          id: 't' + no,
          no,
          room: rid,
          bed: rid + '-2',
          by,
          byName: e ? e.name : by,
          cat: c.cat,
          text,
          urgent: c.urgent,
          photos: [],
          st: 'work',
          master: 'm1',
          created: '2026-12-10 19:12',
          updated: '2026-12-10 19:40',
          hist: [
            { t: '2026-12-10 19:12', text: 'Заявка создана', who: e ? e.name : by },
            { t: '2026-12-10 19:40', text: 'Назначен мастер: Сыдыков Талант', who: 'Комендант' },
          ],
        });
      };
      tkt('П2-302', '1360', 'Течёт смеситель в душе, вода на полу возле двери');
      if (room('П3-207')) {
        ST.inv['П3-207'] = inventory('П3-207').map(x =>
          x.name === 'Кровать'
            ? {
                ...x,
                st: 'broken',
                log: [
                  { t: '2026-12-10 07:55', text: 'Сломана ножка, заявка', who: 'Комендант' },
                  {
                    t: '2026-11-25 10:00',
                    text: 'Отходит спинка, отремонтировано',
                    who: 'Омуров Бакыт',
                  },
                ],
              }
            : x
        );
        ST.hist['П3-207'] = [
          { name: 'Токтогулова Айгерим', id: '1471', in: '2026-11-12', out: '2026-11-27' },
          { name: 'Мамбетова Нургуль', id: '1472', in: '2026-10-28', out: '2026-11-12' },
        ];
      }
      notify('kom', 'Загружен список на пересменку 12.12: заезд 137, выезд 135', '#/kom/shift');
      notify('tab:1360', 'Заявка № 1045: назначен сантехник Сыдыков Талант');
      notify('tab:1360', 'Пересменка 20.12: автобус из Бишкека в 06:00');
      logAct('Система', 'Данные загружены из файлов отдела кадров на 10.12.2026');
    }

    /* ---------- разбор Excel (.xlsx) в браузере (автономный режим / предпросмотр) ---------- */
    async function unzip(buf) {
      if (buf.length < 22) throw new Error('Файл повреждён или слишком мал');
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      let eocd = -1;
      for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
        if (dv.getUint32(i, true) === 0x06054b50) {
          eocd = i;
          break;
        }
      }
      if (eocd < 0) throw new Error('Файл не похож на .xlsx');
      const n = dv.getUint16(eocd + 10, true);
      let p = dv.getUint32(eocd + 16, true);
      if (n === 0xffff || p === 0xffffffff)
        throw new Error('Архивы ZIP64 не поддерживаются в браузере');
      const out = {};
      const dec = new TextDecoder();
      for (let i = 0; i < n; i++) {
        if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) {
          throw new Error('Повреждена структура ZIP-архива');
        }
        const method = dv.getUint16(p + 10, true);
        const csize = dv.getUint32(p + 20, true);
        const nl = dv.getUint16(p + 28, true);
        const el = dv.getUint16(p + 30, true);
        const cl = dv.getUint16(p + 32, true);
        const off = dv.getUint32(p + 42, true);
        if (p + 46 + nl > buf.length || off + 30 > buf.length) {
          throw new Error('Выход за границы файла при чтении .xlsx');
        }
        const name = dec.decode(buf.subarray(p + 46, p + 46 + nl));
        const lnl = dv.getUint16(off + 26, true);
        const lel = dv.getUint16(off + 28, true);
        const dataStart = off + 30 + lnl + lel;
        if (dataStart + csize > buf.length) {
          throw new Error('Выход за границы записи в .xlsx');
        }
        const data = buf.subarray(dataStart, dataStart + csize);
        out[name] = { method, data };
        p += 46 + nl + el + cl;
      }
      const read = async name => {
        const f = out[name];
        if (!f) return null;
        if (f.method === 0) return dec.decode(f.data);
        if (f.method !== 8) throw new Error('Неподдерживаемый метод сжатия ZIP: ' + f.method);
        const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(s).text();
      };
      return { names: Object.keys(out), read };
    }

    function colIdx(ref) {
      let n = 0;
      for (const ch of String(ref || '').replace(/\d+/g, '')) {
        n = n * 26 + ch.charCodeAt(0) - 64;
      }
      return n - 1;
    }

    async function parseXlsx(file) {
      const z = await unzip(new Uint8Array(await file.arrayBuffer()));
      const P = new DOMParser();
      const xml = async n => {
        const t = await z.read(n);
        return t ? P.parseFromString(t, 'application/xml') : null;
      };
      const ss = [];
      const sx = await xml('xl/sharedStrings.xml');
      if (sx) {
        [...sx.getElementsByTagName('si')].forEach(si =>
          ss.push([...si.getElementsByTagName('t')].map(t => t.textContent).join(''))
        );
      }
      const wb = await xml('xl/workbook.xml');
      const rels = await xml('xl/_rels/workbook.xml.rels');
      if (!wb || !rels) throw new Error('В файле отсутствует структура книги Excel');
      const relMap = {};
      [...rels.getElementsByTagName('Relationship')].forEach(r => {
        relMap[r.getAttribute('Id')] = r.getAttribute('Target');
      });
      const sheets = [...wb.getElementsByTagName('sheet')]
        .map(s => {
          const rid =
            s.getAttribute('r:id') ||
            (s.getAttributeNS &&
              s.getAttributeNS(
                'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
                'id'
              ));
          const target = relMap[rid];
          return target
            ? { name: s.getAttribute('name') || '', path: 'xl/' + target.replace(/^\/?xl\//, '') }
            : null;
        })
        .filter(Boolean);

      const result = { arr: [], dep: [], bad: [], sheets: sheets.map(s => s.name), title: '' };
      const recognized = sheets.filter(s => classifySheetKind(s.name) !== 'other');
      const targetSheets = recognized.length ? recognized : sheets.slice(0, 1);

      for (const sh of targetSheets) {
        const doc = await xml(sh.path);
        if (!doc) continue;
        const rowEls = [...doc.getElementsByTagName('row')];
        const rowEntries = rowEls.map((row, idx) => {
          const cells = [];
          [...row.getElementsByTagName('c')].forEach(c => {
            const t = c.getAttribute('t');
            let v = '';
            if (t === 's') v = ss[+c.getElementsByTagName('v')[0]?.textContent] || '';
            else if (t === 'inlineStr') {
              v = [...c.getElementsByTagName('t')].map(x => x.textContent).join('');
            } else {
              v = c.getElementsByTagName('v')[0]?.textContent || '';
            }
            cells[colIdx(c.getAttribute('r'))] = v.trim();
          });
          return { rowNum: +row.getAttribute('r') || idx + 1, cells };
        });
        const parsed = parseSheetRows(sh.name, rowEntries, emp);
        if (!result.title && parsed.title) result.title = parsed.title;
        result.bad.push(...parsed.bad);
        const kind = classifySheetKind(sh.name);
        if (kind === 'dep') result.dep = result.dep.concat(parsed.data);
        else result.arr = result.arr.concat(parsed.data);
      }

      const m = String(file.name || '').match(/(\d{4}-\d{2}-\d{2})/);
      result.date =
        (m && isValidIsoDate(m[1]) ? m[1] : '') ||
        result.arr[0]?.in ||
        result.dep[0]?.out ||
        ST.today;
      result.src = file.name;
      return result;
    }

    /* ---------- прогноз на два месяца ---------- */
    function forecast() {
      let ctx = { occ: { ...ST.occ }, assign: { ...ST.assign }, roomSt: { ...ST.roomSt } };
      const L = allLists();
      const out = [];
      for (const d of Object.keys(L).sort()) {
        if (ST.applied[d] || d < ST.today) continue;
        const pl = buildPlan(L[d], ctx);
        ctx = pl.ctx;
        const free = { П: 0, Л: 0 };
        beds().forEach(b => {
          const r = room(b.room);
          if (!r || r.k === 'П4' || ctx.roomSt[r.id] === 'rep') return;
          if (!ctx.occ[b.id]) free[r.camp]++;
        });
        out.push({
          date: d,
          arr: L[d].arr.length,
          dep: L[d].dep.length,
          none: pl.arr.filter(a => a.type === 'none').length,
          news: pl.arr.filter(a => ['new', 'pair'].includes(a.type)).length,
          freeП: free.П,
          freeЛ: free.Л,
        });
      }
      return out;
    }

    load();

    return {
      get ST() {
        return ST;
      },
      set ST(v) {
        ST = v;
      },
      BASE,
      CAMPS,
      CAMP_H,
      KORPUS_INFO,
      SHIFT,
      SHIFT_T,
      WD,
      WD_FULL,
      MONTHS,
      MASTERS_SEED,
      TICKET_CATS,
      T_ST,
      FIELDS,
      CLEANING_DEFAULTS,
      STANDALONE,
      ruToIso,
      isoToRu,
      ddmm,
      isValidIsoDate,
      addDays,
      wdIdx,
      daysBetween,
      longDate,
      toMin,
      fromMin,
      nowTime,
      stamp,
      setClock,
      getRev,
      rowObj,
      save,
      load,
      resetState,
      replaceState,
      initState,
      rooms,
      beds,
      room,
      bedsOf,
      bedById,
      syncPlaces,
      emp,
      roomStatus,
      bedAssign,
      whereIs,
      korpuses,
      korpusInfo,
      guestBy,
      masterBy,
      sobjBy,
      allLists,
      stats,
      nextShiftDate,
      logAct,
      notify,
      myNotif,
      personFromRow,
      personFromEmp,
      personFromGuest,
      prefKorpus,
      roomShifts,
      hasWomenFloorInCamp,
      checkBed,
      findBeds,
      assignBedHolder,
      unassignBed,
      arrivalsOf,
      pairBed,
      shortageReason,
      buildPlan,
      applyPlan,
      pushHist,
      placePerson,
      evict,
      setRoomStatus,
      markRoomsCleaned,
      addKorpus,
      setRoomPlaces,
      applyShift,
      placeManual,
      useUpload,
      cancelBooking,
      addMaster,
      masterTake,
      masterDone,
      masterNote,
      tenantReopen,
      clearAtt,
      markAttAll,
      readNotifs,
      inventory,
      setInv,
      classify,
      repeatsFor,
      suggestMaster,
      createTicket,
      ticketTo,
      ticketUpdate,
      tOpen,
      sessionsOn,
      regsOf,
      sessByKey,
      walkIn,
      overlapsShift,
      sessionPast,
      register,
      unregister,
      joinWait,
      leaveWait,
      markAtt,
      fieldBusy,
      bookField,
      buildCleaningSchedule,
      excelDate,
      parseSheetRows,
      classifySheetKind,
      parseXlsx,
      forecast,
    };
  }

  return {
    createCore,
    toMin,
    fromMin,
    ruToIso,
    isoToRu,
    isValidIsoDate,
    excelDate,
    classifySheetKind,
    parseSheetRows,
    CLEANING_DEFAULTS,
  };
});
