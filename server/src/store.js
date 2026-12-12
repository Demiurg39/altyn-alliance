'use strict';
/* =====================================================================
   Хранение: загрузка состояния из PostgreSQL в движок и запись изменений.
   После каждого действия сервер сравнивает снимок состояния с предыдущим
   и записывает в базу только изменившиеся записи, одной транзакцией.
   ===================================================================== */
const { Pool, types } = require('pg');
const { CLEANING_DEFAULTS } = require('../../app/js/core.js');

types.setTypeParser(1082, v => v); // date → 'YYYY-MM-DD'
types.setTypeParser(20, v => Number(v)); // bigint → number

const KORPUS_BASE = ['П1', 'П2', 'П3', 'П4', 'Л1', 'Л2'];
const isoToRu = s => (s ? s.split('-').reverse().join('.') : '');
const rowArr = x => [
  x.tab,
  x.name,
  x.sex,
  x.dept || '',
  x.pos || '',
  x.shift,
  x.camp,
  isoToRu(x.in),
  isoToRu(x.out),
  x.note || '',
];

function makePool(connectionString) {
  return new Pool({
    connectionString: connectionString || process.env.DATABASE_URL || 'postgresql:///jeruy_camp',
    max: 10,
    options: '-c search_path=camp,public',
  });
}

function getLocalIsoDate(tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz || process.env.TZ || 'Asia/Bishkek',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find(p => p.type === 'year')?.value;
  const m = parts.find(p => p.type === 'month')?.value;
  const d = parts.find(p => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

/* ---------- загрузка ---------- */
async function loadAll(db) {
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const set = Object.fromEntries(
    (await q('SELECT key, value FROM app_setting')).map(r => [r.key, r.value])
  );
  const buildings = await q('SELECT code, camp_code, info FROM building ORDER BY code');
  const roomsR = await q(
    `SELECT r.id, r.building_code AS k, b.camp_code AS camp, r.floor, r.women, r.status
       FROM room r JOIN building b ON b.code = r.building_code
      ORDER BY r.building_code, r.floor, r.id`
  );
  const bedsR = await q(
    'SELECT id, room_id, holder_a, holder_b FROM bed ORDER BY room_id, length(id), id'
  );
  const empR = await q('SELECT * FROM employee ORDER BY tab::bigint');
  const guestR = await q('SELECT * FROM guest ORDER BY id');
  const sobjR = await q('SELECT * FROM sport_object ORDER BY camp_code DESC, name');
  const schedR = await q(
    `SELECT s.*, o.name, o.camp_code
       FROM sport_schedule s JOIN sport_object o ON o.id = s.object_id
      ORDER BY s.id`
  );
  const listR = await q('SELECT * FROM shift_list ORDER BY list_date');
  const stayR = await q('SELECT * FROM stay');

  const SRC = {
    rooms: roomsR.map(r => [r.id, r.k, r.camp, r.floor, 0, r.women ? 1 : 0, 0]),
    beds: bedsR.map(b => [b.id, b.room_id, b.holder_a || '', b.holder_b || '']),
    emp: empR.map(e => [
      e.tab,
      e.full_name,
      e.sex,
      e.dept,
      e.pos,
      e.cat,
      e.camp_code,
      e.shift,
      e.grp,
      e.mate_tab || '',
    ]),
    guests: guestR.map(g => [
      g.id,
      g.full_name,
      g.sex,
      g.org,
      g.purpose,
      isoToRu(g.date_in),
      isoToRu(g.date_out),
    ]),
    sobj: sobjR.map(o => [o.name, o.camp_code, o.capacity, o.instructor]),
    sched: schedR.map(s => [s.weekday, s.start_time, s.end_time, s.name, s.camp_code, s.type]),
    lists: Object.fromEntries(
      listR.map(l => [
        l.list_date,
        { arr: l.arr.map(rowArr), dep: l.dep.map(rowArr), src: l.src, bad: l.bad_rows },
      ])
    ),
    occ: [],
  };

  const occ = {};
  const gst = {};
  stayR.forEach(s => {
    occ[s.bed_id] = {
      kind: s.kind,
      id: s.kind === 'E' ? s.employee_tab : s.guest_id,
      name: s.full_name,
      in: s.check_in,
      out: s.check_out,
    };
  });
  guestR.forEach(g => {
    const bed = Object.keys(occ).find(k => occ[k].kind === 'G' && occ[k].id === g.id) || '';
    gst[g.id] = { st: g.status, bed };
  });
  const roomSt = {};
  roomsR.forEach(r => {
    if (r.status !== 'ok') roomSt[r.id] = r.status;
  });

  const tickets = await q(
    `SELECT t.*, to_char(created_at, 'YYYY-MM-DD HH24:MI') AS c, to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS u
       FROM ticket t ORDER BY no DESC`
  );
  const evs = await q(
    `SELECT ticket_id, body, who, to_char(at, 'YYYY-MM-DD HH24:MI') AS t
       FROM ticket_event ORDER BY ticket_id, seq`
  );
  const photos = await q('SELECT id, ticket_id FROM ticket_photo ORDER BY ticket_id, seq');
  const evBy = {};
  evs.forEach(e => {
    (evBy[e.ticket_id] = evBy[e.ticket_id] || []).push({ t: e.t, text: e.body, who: e.who });
  });
  const phBy = {};
  photos.forEach(p => {
    (phBy[p.ticket_id] = phBy[p.ticket_id] || []).push('/api/photo/' + p.id);
  });

  const inv = {};
  (await q('SELECT * FROM inventory_item ORDER BY room_id, idx')).forEach(i => {
    (inv[i.room_id] = inv[i.room_id] || []).push({
      id: i.room_id + ':' + i.idx,
      name: i.name,
      qty: i.qty,
      st: i.status,
      log: i.log,
    });
  });

  const hist = {};
  (await q('SELECT * FROM stay_history ORDER BY room_id, seq')).forEach(h => {
    (hist[h.room_id] = hist[h.room_id] || []).push({
      name: h.full_name,
      id: h.person_id,
      in: h.date_in || '',
      out: h.date_out || '',
    });
  });

  const regs = {};
  (await q('SELECT * FROM sport_registration ORDER BY session_key, seq')).forEach(r => {
    (regs[r.session_key] = regs[r.session_key] || []).push({ id: r.person_id, name: r.full_name });
  });

  const att = {};
  (await q('SELECT * FROM sport_attendance ORDER BY session_key, person_id')).forEach(r => {
    (att[r.session_key] = att[r.session_key] || []).push(r.person_id);
  });

  const wait = {};
  (await q('SELECT * FROM sport_waitlist ORDER BY session_key, seq')).forEach(r => {
    (wait[r.session_key] = wait[r.session_key] || []).push({ id: r.person_id, name: r.full_name });
  });

  const books = (await q('SELECT * FROM field_booking ORDER BY created_at, id')).map(b => ({
    id: b.id,
    field: b.field_id,
    date: b.book_date,
    start: b.start_time,
    end: b.end_time,
    people: b.people,
    comment: b.comment,
    by: b.author_id,
    byName: b.author_name,
    created: b.created_at,
  }));

  const applied = {};
  (await q('SELECT * FROM shift_applied')).forEach(a => {
    applied[a.list_date] = {
      at: a.applied_at,
      dep: a.dep,
      arr: a.arr,
      none: a.none,
      src: a.src,
    };
  });

  const noBed = (await q('SELECT payload FROM settlement_unassigned ORDER BY seq')).map(
    r => r.payload
  );
  const log = (await q('SELECT * FROM activity_log ORDER BY id DESC LIMIT 300')).map(l => ({
    id: l.id,
    t: l.at,
    who: l.who,
    text: l.body,
  }));
  const notif = (await q('SELECT * FROM notification ORDER BY id DESC LIMIT 3000')).map(n => ({
    id: n.id,
    to: n.recipient,
    text: n.body,
    t: n.at,
    read: n.is_read,
    link: n.link,
  }));
  const masters = (await q('SELECT * FROM master ORDER BY seq, id')).map(m => ({
    id: m.id,
    name: m.full_name,
    spec: m.spec,
    cats: m.categories,
  }));

  const today =
    !set.reference_date || set.reference_date === 'auto'
      ? getLocalIsoDate(process.env.TZ)
      : set.reference_date;

  const fixedTime = set.fixed_time && set.fixed_time !== 'auto' ? set.fixed_time : '';
  const cleaningCfg = {
    dayStart: set.cleaning_day_start || CLEANING_DEFAULTS.dayStart,
    nightStart: set.cleaning_night_start || CLEANING_DEFAULTS.nightStart,
    defaultStart: set.cleaning_default_start || CLEANING_DEFAULTS.defaultStart,
    windowMins: +set.cleaning_window_mins || CLEANING_DEFAULTS.windowMins,
  };

  const ST = {
    v: 4,
    today,
    roomSt,
    roomsAdd: [],
    bedsAdd: [],
    bedsDel: [],
    korpusAdd: buildings
      .filter(b => !KORPUS_BASE.includes(b.code))
      .map(b => ({ k: b.code, camp: b.camp_code, info: b.info })),
    assign: {},
    empAdd: {},
    occ,
    gst,
    tickets: tickets.map(t => ({
      id: t.id,
      no: t.no,
      room: t.room_id,
      bed: t.bed_id,
      by: t.author_id,
      byName: t.author_name,
      cat: t.category,
      text: t.body,
      urgent: t.is_urgent,
      photos: phBy[t.id] || [],
      st: t.status,
      master: t.master_id || '',
      created: t.c,
      updated: t.u,
      hist: evBy[t.id] || [],
    })),
    tno: +set.tno || Math.max(1036, ...tickets.map(t => t.no)),
    inv,
    hist,
    regs,
    att,
    wait,
    books,
    applied,
    uploaded: {},
    noBed,
    log,
    notif,
    masters,
    nid: +set.nid || 1,
    lid: +set.lid || 0,
    cleaningCfg,
  };
  return { SRC, ST, fixedTime };
}

/* ---------- снимок состояния для сравнения (прямой вызов без vm) ---------- */
function snapshot(eng) {
  const o = {};
  const put = (c, k, v) => {
    (o[c] = o[c] || {})[k] = JSON.stringify(v);
  };
  const { ST, BASE } = eng;
  const allRooms = eng.rooms();

  eng.korpuses().forEach(k => {
    const r = allRooms.find(x => x.k === k);
    if (r) put('building', k, { camp: r.camp, info: eng.korpusInfo(k) });
  });
  allRooms.forEach(r =>
    put('room', r.id, { k: r.k, floor: r.floor, women: !!r.women, st: eng.roomStatus(r.id) })
  );
  Object.values(BASE.emp)
    .concat(Object.values(ST.empAdd))
    .forEach(e => put('emp', e.tab, e));
  Object.keys(ST.gst).forEach(id => put('guest', id, ST.gst[id].st));
  eng.beds().forEach(b => {
    const a = eng.bedAssign(b);
    put('bed', b.id, { room: b.room, a: a.a || '', b: a.b || '' });
  });
  Object.entries(ST.occ).forEach(([k, v]) => put('stay', k, v));
  Object.entries(ST.hist).forEach(([k, v]) => put('hist', k, v));
  Object.entries(ST.inv).forEach(([k, v]) => put('inv', k, v));
  ST.masters.forEach((m, i) => put('master', m.id, { ...m, seq: i }));
  ST.tickets.forEach(t => put('ticket', t.id, t));
  Object.entries(ST.regs).forEach(([k, v]) => put('reg', k, v));
  Object.entries(ST.att).forEach(([k, v]) => put('att', k, v));
  Object.entries(ST.wait).forEach(([k, v]) => put('wait', k, v));
  ST.books.forEach(b => put('book', b.id, b));
  Object.entries(ST.uploaded).forEach(([k, v]) => put('list', k, v));
  Object.entries(ST.applied).forEach(([k, v]) => put('applied', k, v));
  put('nobed', 'all', ST.noBed);
  ST.log.forEach(l => put('log', l.id, l));
  ST.notif.forEach(n => put('notif', n.id, n));
  put('setting', 'tno', String(ST.tno));
  put('setting', 'nid', String(ST.nid));
  put('setting', 'lid', String(ST.lid || 0));
  if (ST.cleaningCfg) {
    put('setting', 'cleaning_day_start', String(ST.cleaningCfg.dayStart));
    put('setting', 'cleaning_night_start', String(ST.cleaningCfg.nightStart));
    put('setting', 'cleaning_default_start', String(ST.cleaningCfg.defaultStart));
    put('setting', 'cleaning_window_mins', String(ST.cleaningCfg.windowMins));
  }
  return o;
}

function diff(a, b) {
  const out = {};
  const colls = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const c of colls) {
    const A = a[c] || {};
    const B = b[c] || {};
    const up = [];
    const del = [];
    for (const k in B) {
      if (A[k] !== B[k]) {
        up.push([k, JSON.parse(B[k]), A[k] !== undefined ? JSON.parse(A[k]) : undefined]);
      }
    }
    for (const k in A) {
      if (!(k in B)) del.push([k, JSON.parse(A[k])]);
    }
    if (up.length || del.length) out[c] = { up, del };
  }
  return out;
}

/* ---------- запись изменений ---------- */
async function persist(db, d, eng) {
  const Q = (sql, p) => db.query(sql, p);
  const each = async (c, fnUp, fnDel) => {
    const x = d[c];
    if (!x) return;
    if (fnDel) {
      for (const [k, old] of x.del) await fnDel(k, old);
    }
    if (fnUp) {
      for (const [k, v, old] of x.up) await fnUp(k, v, old);
    }
  };

  await each('setting', (k, v) =>
    Q(
      'INSERT INTO app_setting(key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
      [k, v]
    )
  );
  await each('building', (k, v) =>
    Q(
      `INSERT INTO building(code, camp_code, info, is_guest_only) VALUES ($1, $2, $3, false)
       ON CONFLICT (code) DO UPDATE SET info = EXCLUDED.info`,
      [k, v.camp, v.info]
    )
  );
  await each('room', (k, v) =>
    Q(
      `INSERT INTO room(id, building_code, floor, women, status) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET floor = EXCLUDED.floor, women = EXCLUDED.women, status = EXCLUDED.status`,
      [k, v.k, v.floor, v.women, v.st]
    )
  );
  await each('emp', (k, e) =>
    Q(
      `INSERT INTO employee(tab, full_name, sex, dept, pos, cat, camp_code, shift, grp, mate_tab, is_new)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULLIF($10, ''), true)
       ON CONFLICT (tab) DO UPDATE SET
         full_name = EXCLUDED.full_name, sex = EXCLUDED.sex, dept = EXCLUDED.dept, pos = EXCLUDED.pos,
         cat = EXCLUDED.cat, camp_code = EXCLUDED.camp_code, shift = EXCLUDED.shift, grp = EXCLUDED.grp,
         mate_tab = EXCLUDED.mate_tab`,
      [
        k,
        e.name,
        e.sex === 'Ж' ? 'Ж' : 'М',
        e.dept || '',
        e.pos || '',
        e.cat || 'Рабочий',
        e.camp,
        e.shift === 'Н' ? 'Н' : 'Д',
        e.grp || '',
        e.mate || '',
      ]
    )
  );
  await each('guest', (k, st) => Q('UPDATE guest SET status = $2 WHERE id = $1', [k, st]));

  /* проживание: сначала выселяем, потом меняем кровати, потом заселяем */
  const stay = d.stay || { up: [], del: [] };
  for (const [k] of stay.del) {
    await Q('DELETE FROM stay WHERE bed_id = $1', [k]);
  }
  for (const [k, v, old] of stay.up) {
    if (old && (old.id !== v.id || old.kind !== v.kind)) {
      await Q('DELETE FROM stay WHERE bed_id = $1', [k]);
    }
  }
  await each(
    'bed',
    (k, v) =>
      Q(
        `INSERT INTO bed(id, room_id, holder_a, holder_b) VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''))
         ON CONFLICT (id) DO UPDATE SET holder_a = EXCLUDED.holder_a, holder_b = EXCLUDED.holder_b`,
        [k, v.room, v.a, v.b]
      ),
    k => Q('DELETE FROM bed WHERE id = $1', [k])
  );
  for (const [k, v, old] of stay.up) {
    if (old && old.id === v.id && old.kind === v.kind) {
      await Q('UPDATE stay SET full_name = $2, check_in = $3, check_out = $4 WHERE bed_id = $1', [
        k,
        v.name,
        v.in,
        v.out,
      ]);
    } else {
      await Q(
        `INSERT INTO stay(bed_id, kind, employee_tab, guest_id, full_name, check_in, check_out)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [k, v.kind, v.kind === 'E' ? v.id : null, v.kind === 'G' ? v.id : null, v.name, v.in, v.out]
      );
    }
  }

  await each(
    'hist',
    async (k, list) => {
      await Q('DELETE FROM stay_history WHERE room_id = $1', [k]);
      for (let i = 0; i < list.length; i++) {
        const h = list[i];
        await Q(
          'INSERT INTO stay_history(room_id, person_id, full_name, date_in, date_out, seq) VALUES ($1, $2, $3, $4, $5, $6)',
          [k, h.id || '', h.name, h.in || null, h.out || null, i]
        );
      }
    },
    k => Q('DELETE FROM stay_history WHERE room_id = $1', [k])
  );

  await each('inv', async (k, items) => {
    await Q('DELETE FROM inventory_item WHERE room_id = $1', [k]);
    for (const it of items) {
      await Q(
        'INSERT INTO inventory_item(room_id, idx, name, qty, status, log) VALUES ($1, $2, $3, $4, $5, $6)',
        [k, +it.id.split(':')[1], it.name, it.qty, it.st, JSON.stringify(it.log || [])]
      );
    }
  });

  await each('master', (k, m) =>
    Q(
      `INSERT INTO master(id, full_name, spec, categories, seq) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, spec = EXCLUDED.spec, categories = EXCLUDED.categories, seq = EXCLUDED.seq`,
      [k, m.name, m.spec, m.cats, m.seq]
    )
  );

  await each('ticket', async (k, t) => {
    await Q(
      `INSERT INTO ticket(id, no, room_id, bed_id, author_id, author_name, category, body, is_urgent, status, master_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULLIF($11, ''), $12, $13)
       ON CONFLICT (id) DO UPDATE SET category = EXCLUDED.category, is_urgent = EXCLUDED.is_urgent, status = EXCLUDED.status,
         master_id = EXCLUDED.master_id, updated_at = EXCLUDED.updated_at`,
      [
        k,
        t.no,
        t.room,
        t.bed || '',
        t.by,
        t.byName,
        t.cat,
        t.text,
        !!t.urgent,
        t.st,
        t.master || '',
        t.created,
        t.updated,
      ]
    );
    await Q('DELETE FROM ticket_event WHERE ticket_id = $1', [k]);
    for (let i = 0; i < t.hist.length; i++) {
      await Q(
        'INSERT INTO ticket_event(ticket_id, seq, at, body, who) VALUES ($1, $2, $3, $4, $5)',
        [k, i, t.hist[i].t, t.hist[i].text, t.hist[i].who]
      );
    }
    /* новые фото приходят как data:URL — сохраняем в базу и подменяем ссылкой */
    const fresh = t.photos.map((p, i) => [p, i]).filter(([p]) => String(p).startsWith('data:'));
    if (fresh.length) {
      const urls = [...t.photos];
      for (const [p, i] of fresh) {
        const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(p);
        if (!m) {
          urls[i] = '';
          continue;
        }
        const r = await Q(
          'INSERT INTO ticket_photo(ticket_id, seq, mime, data) VALUES ($1, $2, $3, $4) RETURNING id',
          [k, i, m[1], Buffer.from(m[2], 'base64')]
        );
        urls[i] = '/api/photo/' + r.rows[0].id;
      }
      const tk = eng.ST.tickets.find(y => y.id === k);
      if (tk) tk.photos = urls.filter(Boolean);
    }
  });

  const keyed = (tbl, cols) => async (k, list) => {
    await Q(`DELETE FROM ${tbl} WHERE session_key = $1`, [k]);
    for (let i = 0; i < list.length; i++) {
      await Q(
        `INSERT INTO ${tbl}(session_key, ${cols.join(', ')}) VALUES ($1, ${cols.map((_, j) => '$' + (j + 2)).join(', ')}) ON CONFLICT DO NOTHING`,
        [
          k,
          ...cols.map(c =>
            c === 'seq' ? i : c === 'person_id' ? (list[i].id ?? list[i]) : list[i].name
          ),
        ]
      );
    }
  };
  const keyedDel = tbl => k => Q(`DELETE FROM ${tbl} WHERE session_key = $1`, [k]);
  await each(
    'reg',
    keyed('sport_registration', ['person_id', 'full_name', 'seq']),
    keyedDel('sport_registration')
  );
  await each('att', keyed('sport_attendance', ['person_id']), keyedDel('sport_attendance'));
  await each(
    'wait',
    keyed('sport_waitlist', ['person_id', 'full_name', 'seq']),
    keyedDel('sport_waitlist')
  );

  await each(
    'book',
    (k, b) =>
      Q(
        `INSERT INTO field_booking(id, field_id, book_date, start_time, end_time, people, comment, author_id, author_name, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) ON CONFLICT (id) DO NOTHING`,
        [k, b.field, b.date, b.start, b.end, b.people, b.comment || '', b.by, b.byName, b.created]
      ),
    k => Q('DELETE FROM field_booking WHERE id = $1', [k])
  );

  await each('list', (k, L) =>
    Q(
      `INSERT INTO shift_list(list_date, src, arr, dep, bad_rows, uploaded_by) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (list_date) DO UPDATE SET src = EXCLUDED.src, arr = EXCLUDED.arr, dep = EXCLUDED.dep,
         bad_rows = EXCLUDED.bad_rows, uploaded_by = EXCLUDED.uploaded_by, uploaded_at = now()`,
      [k, L.src, JSON.stringify(L.arr), JSON.stringify(L.dep), L.bad || 0, 'Комендант']
    )
  );

  await each('applied', (k, a) =>
    Q(
      `INSERT INTO shift_applied(list_date, applied_at, dep, arr, none, src) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (list_date) DO UPDATE SET applied_at = EXCLUDED.applied_at, dep = EXCLUDED.dep,
         arr = EXCLUDED.arr, none = EXCLUDED.none, src = EXCLUDED.src`,
      [k, a.at, a.dep, a.arr, a.none, a.src]
    )
  );

  await each('nobed', async (k, list) => {
    await Q('DELETE FROM settlement_unassigned');
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      await Q(
        'INSERT INTO settlement_unassigned(tab, full_name, list_date, reason, payload, seq) VALUES ($1, $2, $3, $4, $5, $6)',
        [x.tab, x.name, x.date || null, x.reason || '', JSON.stringify(x), i]
      );
    }
  });

  await each('log', (k, l) =>
    Q(
      'INSERT INTO activity_log(id, at, who, body) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
      [l.id, l.t, l.who, l.text]
    )
  );

  await each('notif', (k, n) =>
    Q(
      `INSERT INTO notification(id, recipient, body, link, at, is_read) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE SET is_read = EXCLUDED.is_read`,
      [n.id, n.to, n.text, n.link || '', n.t, !!n.read]
    )
  );
}

module.exports = { makePool, loadAll, snapshot, diff, persist, rowArr };
