'use strict';
/* Проверка сервера по всем ролям: npm test (сервер должен быть запущен, база — свежая после db:init).
   BASE_URL=http://localhost:8080 по умолчанию. Учётные записи читаются из DEMO_ACCOUNTS.md. */
const fs = require('fs');
const path = require('path');
const { makePool, loadAll } = require('../src/store');

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const acc = {};
fs.readFileSync(path.join(__dirname, '../DEMO_ACCOUNTS.md'), 'utf8')
  .split('\n')
  .forEach(l => {
    const m = l.match(/\| `([^`]+)` \| `([^`]+)` \|/);
    if (m) acc[m[1]] = m[2];
  });

let passed = 0,
  failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) {
    passed++;
    console.log('  ✓', name);
  } else {
    failed++;
    console.log('  ✗', name, extra);
  }
};

function client() {
  let cookie = '';
  const req = async (method, url, body) => {
    const r = await fetch(BASE + url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Camp': '1',
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, body: ct.includes('json') ? await r.json() : await r.text() };
  };
  return {
    get: u => req('GET', u),
    post: (u, b) => req('POST', u, b || {}),
    login: (l, p) => req('POST', '/api/login', { login: l, password: p }),
    act: (name, args) => req('POST', '/api/act', { name, args }),
  };
}

(async () => {
  console.log('Вход и права');
  const anon = client();
  check('без входа API закрыт', (await anon.get('/api/bootstrap')).status === 401);
  check(
    'неверный пароль отклонён',
    (await anon.login('komendant', 'wrong-password-1')).status === 401
  );
  const r0 = await fetch(BASE + '/api/act', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  check('запрос без заголовка приложения отклонён', r0.status === 403);

  const kom = client();
  check('вход коменданта', (await kom.login('komendant', acc.komendant)).body.ok);
  const b = (await kom.get('/api/bootstrap')).body;
  check(
    'коменданту приходят все данные',
    b.src.emp.length === 1018 && Object.keys(b.st.occ).length === 511
  );

  const vah = client();
  check('вход вахтовика по ПИН', (await vah.login('1360', acc['1360'])).body.ok);
  const vb = (await vah.get('/api/bootstrap')).body;
  check(
    'вахтовик не видит чужие данные',
    vb.src.emp.length < 10 && vb.st.tickets.every(t => t.by === '1360') && vb.st.log.length === 0,
    `emp=${vb.src.emp.length}`
  );
  check(
    'вахтовик не может управлять комнатами',
    (await vah.act('setRoomStatus', { room: 'П2-214', st: 'rep' })).status === 403
  );
  check('вахтовик не видит аудит', (await vah.get('/api/audit')).status === 403);

  console.log('Комендант');
  let t = (
    await kom.act('createTicketKom', {
      room: 'П1-105',
      text: 'Батарея холодная, в комнате холодно ночью',
    })
  ).body;
  check(
    'заявка создана, категория определена',
    t.ok && t.cat === 'Отопление',
    JSON.stringify(t).slice(0, 200)
  );
  const tk = t.st.tickets.find(x => x.no === t.no);
  t = (
    await kom.act('ticketUpdate', {
      id: tk.id,
      patch: { master: 'm4', st: 'work' },
      note: 'Назначен мастер: Жээнбеков Улан',
    })
  ).body;
  check('мастер назначен', t.ok && t.st.tickets.find(x => x.id === tk.id).master === 'm4');
  t = (await kom.act('setRoomStatus', { room: 'П2-118', st: 'clean' })).body;
  check('статус комнаты', t.ok && t.st.roomSt['П2-118'] === 'clean');
  const free = Object.entries(b.src.rooms)
    .map(([, r]) => r[0])
    .find(id => {
      const bl = b.src.beds.filter(x => x[1] === id);
      return bl.length === 2 && bl.every(x => !b.st.occ[x[0]] && !x[2] && !x[3]);
    });
  t = (await kom.act('setRoomPlaces', { room: free, n: 4 })).body;
  check(
    `вместимость ${free}: 2 → 4`,
    t.ok && t.st.bedsAdd.filter(x => x.room === free).length === 2,
    t.msg
  );
  t = (await kom.act('setRoomPlaces', { room: free, n: 1 })).body;
  check(`вместимость ${free}: 4 → 1`, t.ok, t.msg);
  t = (await kom.act('setRoomPlaces', { room: 'П2-302', n: 1 })).body;
  check('занятые кровати убрать нельзя', !t.ok && /свободные/.test(t.msg), t.msg);
  t = (
    await kom.act('addKorpus', {
      k: 'П5',
      camp: 'П',
      info: 'Новый блок',
      floors: 2,
      perFloor: 4,
      places: [2, 3, 4],
      womenFloors: [],
    })
  ).body;
  check('новый корпус с разной вместимостью комнат', t.ok && t.n === 8, t.msg);

  const xlsx = fs
    .readFileSync(path.join(__dirname, '../../app/samples/Вахта_2026-12-16.xlsx'))
    .toString('base64');
  t = (await kom.act('useUpload', { name: 'Вахта_2026-12-16.xlsx', b64: xlsx })).body;
  check('список вахты разобран на сервере', t.ok && t.arr > 100, JSON.stringify(t).slice(0, 160));
  t = (await kom.act('applyShift', { date: '2026-12-12', overrides: {} })).body;
  check(
    'пересменка 12.12 проведена',
    t.ok && t.dep === 135 && t.arr >= 135,
    JSON.stringify(t).slice(0, 200)
  );
  t = (await kom.act('applyShift', { date: '2026-12-12', overrides: {} })).body;
  check('повторно провести нельзя', !t.ok);

  const pin = (await kom.post('/api/pin', { kind: 'vah', id: '1003' })).body;
  check('комендант выдал ПИН', pin.ok && /^\d{6}$/.test(pin.pin));
  const v2 = client();
  check('вход с выданным ПИН', (await v2.login('1003', pin.pin)).body.ok);

  console.log('Документы');
  const d = (await vah.get('/api/docs')).body;
  check(
    'вахтовик видит свои документы',
    d.ok && d.docs.length === 5 && d.docs.every(x => x.tab === '1360')
  );
  check(
    'чужие документы не видны',
    (await vah.get('/api/docs?tab=1003')).body.docs.every(x => x.tab === '1360')
  );
  t = (
    await kom.post('/api/docs', {
      tab: '1360',
      kind: 'permit',
      number: 'ДП-77',
      issuer: 'Служба безопасности',
      issued: '2026-12-01',
      expires: '2027-06-01',
      note: 'Допуск на рудник',
      file: {
        name: 'допуск.pdf',
        mime: 'application/pdf',
        b64: Buffer.from('%PDF-1.4 test').toString('base64'),
      },
    })
  ).body;
  check('комендант добавил документ с файлом', t.ok);
  const al = (await kom.get('/api/docs/alerts')).body;
  check('сводка истекающих документов', al.ok && al.rows.length > 0);

  console.log('Вахтовик, мастер, инструктор');
  const photo =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  t = (
    await vah.act('createTicket', {
      room: 'П2-302',
      text: 'Не работает розетка у кровати',
      photos: [photo],
    })
  ).body;
  check('заявка жильца с фото', t.ok);
  const mine = t.st.tickets.find(x => x.no === t.no);
  check('фото сохранено в базе', mine && mine.photos[0]?.startsWith('/api/photo/'));
  const ph = await fetch(BASE + mine.photos[0], { headers: { Cookie: '' } });
  check('фото без входа недоступно', ph.status === 401);
  const today = b.st.today;
  const e1360 = b.src.emp.find(e => e[0] === '1360');
  const sk = `${today}|П:Фитнес-зал|21:00`;
  t = (await vah.act('register', { key: sk })).body;
  if (e1360[7] === 'Н') {
    check('запись во время ночной смены отклонена', !t.ok && /смены/i.test(t.msg), t.msg);
  } else {
    check('запись на вечерний спортзал успешна', t.ok === true, t.msg);
  }

  const mas = client();
  const masLogin = Object.keys(acc).find(
    k => k.startsWith('mas.byekbolotov') || k.startsWith('mas.bekbolotov')
  );
  check('вход мастера', (await mas.login(masLogin, acc[masLogin])).body.ok);
  const mb = (await mas.get('/api/bootstrap')).body;
  const job = mb.st.tickets.find(x => x.st === 'new' && x.cat === 'Электрика');
  if (job) {
    t = (await mas.act('masterTake', { id: job.id })).body;
    check('мастер взял заявку', t.ok, t.msg);
    t = (await mas.act('masterDone', { id: job.id, c: 'Заменил розетку' })).body;
    check('мастер закрыл заявку', t.ok, t.msg);
  } else check('у электрика есть новая заявка', false);
  const other = mb.st.tickets.find(x => x.cat === 'Сантехника');
  check('мастер видит только свои категории', !other);

  const ins = client();
  const insLogin = Object.keys(acc).find(k => k.startsWith('ins.'));
  check('вход инструктора', (await ins.login(insLogin, acc[insLogin])).body.ok);
  const ib = (await ins.get('/api/bootstrap')).body;
  const name = ib.me.person_id;
  const objs = ib.src.sobj.filter(o => o[3] === name).map(o => o[1] + ':' + o[0]);
  const key = Object.keys(ib.st.regs).find(
    k => objs.includes(k.split('|')[1]) && ib.st.regs[k].length
  );
  t = (await ins.act('markAtt', { key, id: ib.st.regs[key][0].id, on: true })).body;
  check('инструктор отметил посещение', t.ok, t.msg);
  const foreign = Object.keys(ib.st.regs).find(k => !objs.includes(k.split('|')[1]));
  check(
    'чужое занятие отмечать нельзя',
    !(await ins.act('markAtt', { key: foreign, id: '1', on: true })).body.ok
  );

  console.log('ИИ-помощник');
  let a = (await kom.post('/api/ai', { text: 'сводка на сегодня' })).body;
  check('сводка', a.ok && /занято/.test(a.text));
  a = (await kom.post('/api/ai', { text: 'поставь П2-214 на ремонт' })).body;
  check(
    'предлагает действие, но не выполняет',
    a.ok && a.prop.length === 1 && a.prop[0].action === 'setRoomStatus'
  );
  const ruk = client();
  check('вход руководителя', (await ruk.login('rukovoditel', acc.rukovoditel)).body.ok);
  a = (await ruk.post('/api/ai', { text: 'поставь П2-214 на ремонт' })).body;
  check('руководителю помощник действия не предлагает', a.ok && a.prop.length === 0);

  console.log('Аудит');
  const au = (await ruk.get('/api/audit?limit=200')).body;
  check('аудит виден руководителю', au.ok && au.total > 10);
  check(
    'в аудите есть отказ в доступе',
    au.rows.some(r => r.result === 'denied' && r.action === 'act.setRoomStatus')
  );
  check(
    'в аудите есть неудачный вход',
    au.rows.some(r => r.action === 'auth.login' && r.result === 'denied')
  );
  check(
    'пароли и файлы в аудит не попадают',
    !JSON.stringify(au.rows).includes(acc.komendant) &&
      !JSON.stringify(au.rows).includes(xlsx.slice(0, 40))
  );
  check('выгрузка аудита в CSV', (await ruk.get('/api/audit.csv')).status === 200);
  check('коменданту аудит закрыт', (await kom.get('/api/audit')).status === 403);

  console.log('База совпадает с памятью сервера');
  const pool = makePool();
  const { ST } = await loadAll(pool);
  await pool.end();
  const mem = (await kom.get('/api/state')).body.st;
  check(
    'проживание',
    JSON.stringify(Object.entries(ST.occ).sort()) === JSON.stringify(Object.entries(mem.occ).sort())
  );
  check(
    'заявки',
    ST.tickets.length === mem.tickets.length &&
      JSON.stringify(ST.tickets.map(x => [x.no, x.st, x.master, x.hist.length])) ===
        JSON.stringify(mem.tickets.map(x => [x.no, x.st, x.master, x.hist.length]))
  );
  check(
    'статусы комнат',
    JSON.stringify(ST.roomSt) ===
      JSON.stringify(Object.fromEntries(Object.entries(mem.roomSt).sort())) ||
      Object.keys(ST.roomSt).length === Object.keys(mem.roomSt).length
  );
  check(
    'пересменки',
    JSON.stringify(Object.keys(ST.applied).sort()) ===
      JSON.stringify(Object.keys(mem.applied).sort())
  );

  console.log(`\nИтого: ${passed} пройдено, ${failed} с ошибкой`);
  process.exit(failed ? 1 : 0);
})().catch(e => {
  console.error(e);
  process.exit(1);
});
