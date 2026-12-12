'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { setupTestServer, createClient } = require('./helpers');

describe('Security, RBAC, data minimization, sport guards & CSV injection', () => {
  let srv;
  let kom;
  let ruk;
  let vah;
  let vahHome;
  let gst;
  let ins;
  let mas;

  before(async () => {
    srv = await setupTestServer({ fixedTime: '11:00' });
    kom = createClient(srv.baseUrl);
    ruk = createClient(srv.baseUrl);
    vah = createClient(srv.baseUrl);
    gst = createClient(srv.baseUrl);
    ins = createClient(srv.baseUrl);
    mas = createClient(srv.baseUrl);

    assert.equal((await kom.login('komendant', srv.accounts.komendant)).status, 200);
    assert.equal((await ruk.login('rukovoditel', srv.accounts.rukovoditel)).status, 200);
    assert.equal((await vah.login('1360', srv.accounts['1360'])).status, 200);
    assert.equal((await gst.login('Г-003', srv.accounts['Г-003'])).status, 200);

    const insLogin = Object.keys(srv.accounts).find(k => k.startsWith('ins.'));
    const masLogin = Object.keys(srv.accounts).find(k => k.startsWith('mas.'));
    assert.equal((await ins.login(insLogin, srv.accounts[insLogin])).status, 200);
    assert.equal((await mas.login(masLogin, srv.accounts[masLogin])).status, 200);

    // Issue PIN for an employee currently at HOME (not in occ)
    const homeEmp = Object.values(srv.app.S.E.BASE.emp).find(
      e => e.camp === 'П' && !srv.app.S.E.whereIs(e.tab)
    );
    const pinRes = await kom.post('/api/pin', { kind: 'vah', id: homeEmp.tab });
    assert.equal(pinRes.status, 200);
    vahHome = createClient(srv.baseUrl);
    vahHome.tab = homeEmp.tab;
    assert.equal((await vahHome.login(homeEmp.tab, pinRes.body.pin)).status, 200);
  });

  after(async () => {
    await srv.teardown();
  });

  it('enforces 401 without session, 403 without X-Camp header, and role RBAC', async () => {
    const anon = createClient(srv.baseUrl);
    assert.equal((await anon.get('/api/bootstrap')).status, 401);
    assert.equal((await anon.get('/api/audit')).status, 401);
    assert.equal((await anon.get('/api/cleaning')).status, 401);

    // Missing X-Camp header -> 403
    const raw = await fetch(srv.baseUrl + '/api/act', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(raw.status, 403);

    // Role boundaries
    assert.equal((await kom.get('/api/audit')).status, 403);
    assert.equal((await kom.get('/api/users')).status, 403);
    assert.equal((await vah.get('/api/audit')).status, 403);
    assert.equal((await vah.post('/api/pin', { kind: 'vah', id: '1360' })).status, 403);
    assert.equal((await vah.act('setRoomStatus', { room: 'П2-214', st: 'rep' })).status, 403);
    assert.equal((await ruk.act('setRoomStatus', { room: 'П2-214', st: 'rep' })).status, 403);
  });

  it('locks account after 5 failed login attempts (brute-force protection)', async () => {
    const attacker = createClient(srv.baseUrl);
    for (let i = 0; i < 5; i++) {
      const r = await attacker.login('1488', '000000');
      assert.equal(r.status, 401);
    }
    // 6th attempt even with real PIN must be blocked with 429
    const blocked = await attacker.login('1488', srv.accounts['1488']);
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.msg, /10 минут/i);
  });

  it('minimizes data in viewFor for instructor, master, and shift worker (including uploaded lists)', async () => {
    // 1. Instructor only sees own camp rooms/residents/employees (not all 1018!)
    const ib = (await ins.get('/api/bootstrap')).body;
    const myObjs = ib.src.sobj.filter(o => o[3] === ib.me.person_id);
    const myCamps = new Set(myObjs.map(o => o[1]));
    const myObjIds = new Set(myObjs.map(o => o[1] + ':' + o[0]));

    assert.ok(
      ib.src.emp.length < 600,
      `instructor must not receive all 1018 employees, got ${ib.src.emp.length}`
    );
    assert.equal(ib.st.tickets.length, 0);
    assert.ok(
      ib.src.rooms.every(r => myCamps.has(r[2])),
      'instructor rooms must match own camp'
    );
    assert.ok(
      Object.keys(ib.st.regs).every(k => myObjIds.has(k.split('|')[1])),
      'instructor regs must be limited to own objects'
    );

    // 2. Shift worker sees OWN upcoming arrival from newly uploaded Excel (useUpload) and ZERO others
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Заезд');
    ws.addRow(['Таб. №', 'ФИО', 'Пол', 'Смена', 'Лагерь', 'Дата заезда', 'Дата выезда']);
    ws.addRow(['1360', 'Сатыбалдиев Акылбек', '', '', '', '2026-12-28', '2027-01-12']);
    ws.addRow(['1003', 'Чотонов Данияр', '', '', '', '2026-12-28', '2027-01-12']);
    const b64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');

    const upRes = await kom.act('useUpload', { name: 'Вахта_2026-12-28.xlsx', b64 });
    assert.equal(upRes.status, 200);
    assert.equal(upRes.body.ok, true);

    const vb = (await vah.get('/api/bootstrap')).body;
    assert.ok(vb.st.uploaded['2026-12-28'], 'vah must see newly uploaded shift list date');
    assert.equal(vb.st.uploaded['2026-12-28'].arr.length, 1);
    assert.equal(vb.st.uploaded['2026-12-28'].arr[0].tab, '1360');

    // 3. Master sees only own categories/assigned tickets
    const mb = (await mas.get('/api/bootstrap')).body;
    const myMaster = mb.st.masters.find(m => m.id === mb.me.person_id);
    assert.ok(
      mb.st.tickets.every(
        t => t.master === myMaster.id || (t.st === 'new' && myMaster.cats.includes(t.cat))
      )
    );

    // 4. Vah cannot access another employee's documents or files
    const dRes = await vah.get('/api/docs?tab=1003');
    assert.equal(dRes.status, 200);
    assert.ok(dRes.body.docs.every(d => d.tab === '1360'));

    const upDoc = await kom.post('/api/docs', {
      tab: '1003',
      kind: 'permit',
      number: 'SEC-1',
      file: {
        name: 'secret.pdf',
        mime: 'application/pdf',
        b64: Buffer.from('%PDF-1.4 x').toString('base64'),
      },
    });
    assert.equal(upDoc.status, 200);
    const forbiddenFile = await vah.get(`/api/docs/file/${upDoc.body.id}`);
    assert.equal(forbiddenFile.status, 403);
  });

  it('blocks sport loopholes: joinWait, markAtt, walkIn, and supports batch markAttAll', async () => {
    const fullKey = '2026-12-12|П:Фитнес-зал|17:00'; // seeded full (20/20)

    // 1. joinWait rejects worker at home
    const wHome = await vahHome.act('joinWait', { key: fullKey });
    assert.equal(wHome.body.ok, false);
    assert.match(wHome.body.msg, /не на вахте/i);

    // 2. joinWait rejects worker whose shift overlaps session
    const e1360 = srv.app.S.E.emp('1360');
    const overlapSess = srv.app.S.E.sessionsOn('2026-12-12', e1360.camp).find(s =>
      srv.app.S.E.overlapsShift(e1360.shift, s.start, s.end)
    );
    assert.ok(overlapSess, 'should find a session overlapping 1360 shift');
    const wOverlap = await vah.act('joinWait', { key: overlapSess.key });
    assert.equal(wOverlap.body.ok, false);
    assert.match(wOverlap.body.msg, /смены/i);

    // 3. joinWait rejects when session still has free spots (pick a non-overlapping non-full session)
    const freeSess = srv.app.S.E.sessionsOn('2026-12-11', e1360.camp).find(
      s =>
        !srv.app.S.E.overlapsShift(e1360.shift, s.start, s.end) &&
        srv.app.S.E.regsOf(s.key).length < s.cap &&
        !srv.app.S.E.regsOf(s.key).some(r => r.id === '1360')
    );
    assert.ok(freeSess, 'should find an open non-overlapping session');
    const wNotFull = await vah.act('joinWait', { key: freeSess.key });
    assert.equal(wNotFull.body.ok, false);
    assert.match(wNotFull.body.msg, /свободные места/i);

    // Register legitimately, then verify joinWait rejects already-registered user too
    const regOk = await vah.act('register', { key: freeSess.key });
    assert.equal(regOk.body.ok, true);
    const wAlready = await vah.act('joinWait', { key: freeSess.key });
    assert.equal(wAlready.body.ok, false);
    assert.match(wAlready.body.msg, /уже записаны/i);

    // 4. Instructor markAtt rejects unregistered / fake ID
    const ib = (await ins.get('/api/bootstrap')).body;
    const myObjs = ib.src.sobj.filter(o => o[3] === ib.me.person_id);
    const myCamp = myObjs[0][1];
    const mySessKey = Object.keys(ib.st.regs).find(k => ib.st.regs[k].length > 0);
    assert.ok(mySessKey, 'instructor should have a session with registrations');

    const badAtt = await ins.act('markAtt', { key: mySessKey, id: 'FAKE-999999', on: true });
    assert.equal(badAtt.body.ok, false);
    assert.match(badAtt.body.msg, /не записан/i);

    // 5. Instructor walkIn rejects resident from the OTHER camp
    const otherCamp = myCamp === 'П' ? 'Л' : 'П';
    const otherResident = Object.entries(srv.app.S.E.ST.occ).find(
      ([b, o]) => o.kind === 'E' && srv.app.S.E.room(srv.app.S.E.bedById(b).room).camp === otherCamp
    );
    assert.ok(otherResident);
    const badWalk = await ins.act('walkIn', { key: mySessKey, id: otherResident[1].id });
    assert.equal(badWalk.body.ok, false);
    assert.match(badWalk.body.msg, /другому лагерю/i);

    // 6. Instructor markAttAll marks all registered in a single batch action
    const allRes = await ins.act('markAttAll', { key: mySessKey });
    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.ok, true);
    assert.equal(allRes.body.count, ib.st.regs[mySessKey].length);
  });

  it('neutralizes CSV Formula Injection in /api/audit.csv and hides secrets in audit_log', async () => {
    // Trigger an audit entry with dangerous formula prefix in login/target
    const c = createClient(srv.baseUrl);
    await c.login('=CMD("calc")', 'SuperSecretPwd123');

    const csvRes = await ruk.get('/api/audit.csv');
    assert.equal(csvRes.status, 200);
    const csvText = csvRes.body;
    assert.ok(
      csvText.includes('"\'=CMD(""calc"")"'),
      'leading = must be escaped with leading quote'
    );
    assert.ok(!csvText.includes('SuperSecretPwd123'), 'passwords must never leak to audit CSV');
    assert.ok(!csvText.includes(srv.accounts.komendant), 'komendant password must never leak');
  });
});
