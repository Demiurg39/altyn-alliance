'use strict';
/* =====================================================================
   Ожидание готовности PostgreSQL и идемпотентная инициализация БД.
   При повторном запуске не удаляет и не перезаписывает рабочие данные;
   полный сброс возможен только с явным параметром reset: true.
   ===================================================================== */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { createEngine } = require('./engine');
const { snapshot, diff, persist } = require('./store');
const { hashPassword, genPassword, genPin, translit } = require('./auth');
const { CLEANING_DEFAULTS } = require('../../app/js/core.js');

const ROOT = path.join(__dirname, '..');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseDbInfo(dbUrl) {
  const normalized = String(dbUrl || 'postgresql:///jeruy_camp');
  const u = new URL(normalized.replace(/^postgresql:\/\/\//, 'postgresql://localhost/'));
  const dbName = decodeURIComponent(u.pathname.slice(1)) || 'jeruy_camp';
  const adminUrl = normalized.replace(/\/[^/?]+(\?|$)/, '/postgres$1');
  return { dbUrl: normalized, dbName, adminUrl };
}

async function waitForConnection(
  connectionString,
  { retries = 30, delayMs = 1000, silent = false } = {}
) {
  let lastErr = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      return;
    } catch (e) {
      lastErr = e;
      await client.end().catch(() => {});
      if (!silent && (attempt === 1 || attempt % 5 === 0)) {
        console.log(`Ожидание PostgreSQL (попытка ${attempt}/${retries}): ${e.message}`);
      }
      if (attempt < retries) await sleep(delayMs);
    }
  }
  throw new Error(
    `PostgreSQL недоступен после ${retries} попыток: ${lastErr?.message || 'unknown'}`
  );
}

async function ensureDatabase(dbUrl, { retries = 30, delayMs = 1000, silent = false } = {}) {
  const { dbName, adminUrl } = parseDbInfo(dbUrl);
  await waitForConnection(adminUrl, { retries, delayMs, silent });
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const ex = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [dbName]);
    if (!ex.rowCount) {
      if (!/^[a-zA-Z0-9_]+$/.test(dbName)) {
        throw new Error('Недопустимое имя базы данных: ' + dbName);
      }
      await admin.query(`CREATE DATABASE "${dbName}" ENCODING 'UTF8'`);
      if (!silent) console.log('Создана база', dbName);
    }
  } finally {
    await admin.end();
  }
}

/* детерминированный генератор для демо-документов */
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

function addDays(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function demoDocuments(emps, today) {
  const R = rng(7);
  const docs = [];
  const pick = a => a[Math.floor(R() * a.length)];
  emps.forEach((e, i) => {
    const tab = e[0];
    const hired = addDays('2019-01-01', Math.floor(R() * 2400));
    const pIss = addDays('2017-03-01', Math.floor(R() * 3000));
    docs.push({
      tab,
      kind: 'passport',
      number: 'ID' + String(Math.floor(R() * 9e6) + 1e6),
      issuer: pick(['МКК 211041', 'МКК 211052', 'МКК 211024', 'МКК 211037']),
      issued: pIss,
      expires: addDays(pIss, 3652),
      note: '',
    });
    const r = R();
    const insIss = addDays(today, -Math.floor(R() * 300));
    const insExp =
      r < 0.03
        ? addDays(today, -Math.ceil(R() * 20))
        : r < 0.09
          ? addDays(today, Math.ceil(R() * 25))
          : addDays(insIss, 365);
    docs.push({
      tab,
      kind: 'insurance',
      number: 'ДМС-26-' + String(10000 + i),
      issuer: 'Страховая компания по договору ДМС',
      issued: addDays(insExp, -365),
      expires: insExp,
      note: 'Медицинская страховка на период вахты',
    });
    const fixed = R() < 0.2;
    docs.push({
      tab,
      kind: 'contract',
      number: `ТД-${hired.slice(0, 4)}/${tab}`,
      issuer: 'ЗИФ Джеруй, отдел кадров',
      issued: hired,
      expires: fixed ? addDays(today, 30 + Math.floor(R() * 300)) : null,
      note: fixed ? 'Срочный трудовой договор' : 'Бессрочный трудовой договор',
    });
    const med = addDays(today, -Math.floor(R() * 380));
    docs.push({
      tab,
      kind: 'medical',
      number: 'МО-' + med.slice(0, 4) + '-' + tab,
      issuer: 'Медпункт рудника',
      issued: med,
      expires: addDays(med, 365),
      note: 'Периодический медосмотр, годен',
    });
    const tb = addDays(today, -Math.floor(R() * 188));
    docs.push({
      tab,
      kind: 'safety',
      number: 'ТБ-' + tab,
      issuer: 'Служба охраны труда',
      issued: tb,
      expires: addDays(tb, 182),
      note: 'Повторный инструктаж по охране труда',
    });
  });
  return docs;
}

function loadSourceData() {
  const dataPath = path.join(ROOT, '../app/data.js');
  const prevWindow = global.window;
  global.window = {};
  delete require.cache[require.resolve(dataPath)];
  require(dataPath);
  const src = global.window.SRC;
  if (prevWindow === undefined) delete global.window;
  else global.window = prevWindow;
  return src;
}

async function initSchemaAndSeed(
  dbUrl,
  { reset = false, writeDemoFile = true, silent = false, retries = 30, delayMs = 1000 } = {}
) {
  const targetUrl = dbUrl || process.env.DATABASE_URL || 'postgresql:///jeruy_camp';
  await ensureDatabase(targetUrl, { retries, delayMs, silent });

  const db = new Client({ connectionString: targetUrl, options: '-c search_path=camp,public' });
  await db.connect();
  try {
    const exists = (await db.query("SELECT to_regclass('camp.app_user') AS t")).rows[0].t;
    if (exists && !reset) {
      return { seeded: false, alreadyExists: true, accounts: [] };
    }

    if (!silent) console.log(reset ? 'Сброс и создание схемы...' : 'Инициализация схемы...');
    if (reset) {
      await db.query('DROP SCHEMA IF EXISTS camp CASCADE');
    }
    await db.query(fs.readFileSync(path.join(ROOT, 'db/schema.sql'), 'utf8'));
    await db.query('SET search_path = camp, public');

    const SRC = loadSourceData();

    await db.query('BEGIN');
    await db.query(
      "INSERT INTO camp VALUES ('П', 'Пионерский лагерь', '1800 м'), ('Л', 'Лагерь 2700', '2700 м')"
    );
    const INFO = {
      П1: 'Инженеры и руководители',
      П2: 'Фабрика, энергетика, ремонт',
      П3: 'Транспорт, хозслужба, медслужба; 2-й этаж женский',
      П4: 'Гости и подрядчики',
      Л1: 'Рудник, дневная смена',
      Л2: 'Рудник, ночная смена',
    };
    for (const [k, info] of Object.entries(INFO)) {
      await db.query(
        'INSERT INTO building(code, camp_code, info, is_guest_only) VALUES ($1, $2, $3, $4)',
        [k, k[0], info, k === 'П4']
      );
    }
    const ruToIso = s => (s && s.includes('.') ? s.split('.').reverse().join('-') : s);
    for (const g of SRC.guests) {
      await db.query(
        'INSERT INTO guest(id, full_name, sex, org, purpose, date_in, date_out) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [g[0], g[1], g[2], g[3], g[4], ruToIso(g[5]), ruToIso(g[6])]
      );
    }
    for (const o of SRC.sobj) {
      await db.query(
        'INSERT INTO sport_object(id, name, camp_code, capacity, instructor) VALUES ($1, $2, $3, $4, $5)',
        [o[1] + ':' + o[0], o[0], o[1], o[2], o[3]]
      );
    }
    for (const s of SRC.sched) {
      await db.query(
        'INSERT INTO sport_schedule(weekday, start_time, end_time, object_id, type) VALUES ($1, $2, $3, $4, $5)',
        [s[0], s[1], s[2], s[4] + ':' + s[3], s[5]]
      );
    }

    if (!silent) console.log('Расчёт состояния на 10.12.2026...');
    const eng = createEngine({ SRC, fixedTime: '11:00' });
    const ST = eng.ST;
    for (const [date, L] of Object.entries(eng.BASE.lists)) {
      await db.query(
        'INSERT INTO shift_list(list_date, src, arr, dep, bad_rows) VALUES ($1, $2, $3, $4, 0)',
        [date, L.src, JSON.stringify(L.arr), JSON.stringify(L.dep)]
      );
    }

    if (!silent) console.log('Запись в базу...');
    await persist(db, diff({}, snapshot(eng)), eng);

    const settings = [
      ['reference_date', ST.today],
      ['cleaning_day_start', CLEANING_DEFAULTS.dayStart],
      ['cleaning_night_start', CLEANING_DEFAULTS.nightStart],
      ['cleaning_default_start', CLEANING_DEFAULTS.defaultStart],
      ['cleaning_window_mins', String(CLEANING_DEFAULTS.windowMins)],
    ];
    for (const [k, v] of settings) {
      await db.query(
        'INSERT INTO app_setting(key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value',
        [k, v]
      );
    }

    if (!silent) console.log('Документы сотрудников...');
    const docs = demoDocuments(SRC.emp, ST.today);
    await db.query(
      `INSERT INTO employee_document(tab, kind, number, issuer, issued, expires, note, updated_by)
       SELECT tab, kind, number, issuer, issued, expires, note, 'Отдел кадров'
         FROM json_to_recordset($1::json)
           AS x(tab text, kind text, number text, issuer text, issued date, expires date, note text)`,
      [JSON.stringify(docs)]
    );

    if (!silent) console.log('Учётные записи...');
    const accounts = [];
    const addUser = async (login, role, person, name, secret) => {
      await db.query(
        'INSERT INTO app_user(login, role, person_id, display_name, pass_hash) VALUES ($1, $2, $3, $4, $5)',
        [login, role, person, name, hashPassword(secret)]
      );
      accounts.push({ login, role, name, secret });
    };
    await addUser('komendant', 'kom', 'kom', 'Жумабекова Тамара', genPassword());
    await addUser('rukovoditel', 'ruk', 'ruk', 'Руководитель лагерей', genPassword());
    for (const name of [...new Set(SRC.sobj.map(o => o[3]))]) {
      await addUser('ins.' + translit(name.split(' ')[0]), 'ins', name, name, genPassword());
    }
    for (const m of ST.masters) {
      await addUser('mas.' + translit(m.name.split(' ')[0]), 'mas', m.id, m.name, genPassword());
    }
    for (const tab of ['1360', '1488', '1702', '1003']) {
      const e = SRC.emp.find(x => x[0] === tab);
      if (e) await addUser(tab, 'vah', tab, e[1], genPin());
    }
    for (const id of ['Г-003', 'Г-001', 'Г-005']) {
      const g = SRC.guests.find(x => x[0] === id);
      if (g) await addUser(id, 'gst', id, g[1], genPin());
    }
    await db.query(
      `INSERT INTO audit_log(action, target, details, source, display_name)
       VALUES ('system.seed', 'database', $1, 'system', 'Система')`,
      [
        JSON.stringify({
          employees: SRC.emp.length,
          beds: SRC.beds.length,
          documents: docs.length,
        }),
      ]
    );
    await db.query('COMMIT');

    if (writeDemoFile) {
      const roleName = {
        kom: 'Комендант',
        ruk: 'Руководитель',
        ins: 'Инструктор',
        mas: 'Мастер',
        vah: 'Вахтовик (ПИН)',
        gst: 'Гость (ПИН)',
      };
      const md = `# Демо-учётные записи

Создано скриптом \`npm run db:init\` ${new Date().toLocaleString('ru-RU')}. Пароли случайные и создаются заново при каждом запуске скрипта.
Файл только для демонстрации: не публикуйте его и не храните рядом с рабочей базой.

| Роль | Логин | Пароль / ПИН | Кто |
|---|---|---|---|
${accounts.map(a => `| ${roleName[a.role]} | \`${a.login}\` | \`${a.secret}\` | ${a.name} |`).join('\n')}

Остальным вахтовикам и гостям ПИН выдаёт комендант в карточке человека: «Выдать ПИН».
`;
      try {
        fs.writeFileSync(path.join(ROOT, 'DEMO_ACCOUNTS.md'), md);
      } catch (e) {
        if (!silent) console.warn('Не удалось записать DEMO_ACCOUNTS.md:', e.message);
      }
    }

    const c = await db.query(
      `SELECT (SELECT count(*) FROM room) rooms, (SELECT count(*) FROM bed) beds, (SELECT count(*) FROM stay) stays,
        (SELECT count(*) FROM employee) emps, (SELECT count(*) FROM ticket) tickets, (SELECT count(*) FROM employee_document) docs,
        (SELECT count(*) FROM app_user) users`
    );
    if (!silent) {
      console.log('Готово:', c.rows[0]);
      if (writeDemoFile) console.log('Учётные записи для входа: server/DEMO_ACCOUNTS.md');
    }
    return { seeded: true, alreadyExists: false, accounts, counts: c.rows[0] };
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await db.end();
  }
}

module.exports = {
  parseDbInfo,
  waitForConnection,
  ensureDatabase,
  initSchemaAndSeed,
  loadSourceData,
};
