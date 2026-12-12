'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { setupTestServer, createClient } = require('./helpers');

describe('Cleaning schedule & real Excel (.xlsx) export', () => {
  let srv;
  let kom;
  let ruk;
  let vah;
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
  });

  after(async () => {
    await srv.teardown();
  });

  it('combines all 3 sources, handles 1-hour urgent window, partial rooms, and excludes repair rooms', async () => {
    // 1. Put a room into current 'clean' status
    const stRes = await kom.act('setRoomStatus', { room: 'П1-101', st: 'clean' });
    assert.equal(stRes.status, 200);
    assert.equal(stRes.body.ok, true);

    // 2. Verify repair room (П2-308) is excluded
    const res = await kom.get('/api/cleaning?date=2026-12-12&window_start=11:30');
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    const { schedule } = res.body;

    assert.ok(schedule.items.length > 50, 'should detect turnovers on 2026-12-12');
    assert.ok(schedule.summary.urgentRooms > 0, 'should detect urgent 1-hour turnover rooms');
    assert.ok(
      schedule.items.some(it => it.room === 'П1-101' && it.isCurrentClean),
      'current clean room П1-101 must be included'
    );
    assert.ok(
      !schedule.items.some(it => it.room === 'П2-308' || it.room === 'Л1-221'),
      'rooms on repair must be excluded from cleaning list'
    );

    // Verify 1-hour window uses window_start=11:30 -> 11:30–12:30
    const urgentItem = schedule.items.find(it => it.priority === 'urgent');
    assert.ok(urgentItem);
    assert.equal(urgentItem.windowLabel, '11:30–12:30');
    assert.equal(urgentItem.priorityLabel, 'Срочно (окно 1 час)');
    assert.ok(urgentItem.arrivingCount > 0);

    // Verify partial room detection: find a room where 1 of 2 beds vacates while other stays
    const E = srv.app.S.E;
    const partialRoom = E.rooms().find(r => {
      if (E.roomStatus(r.id) === 'rep') return false;
      const bs = E.bedsOf(r.id);
      if (bs.length !== 2) return false;
      const o1 = E.ST.occ[bs[0].id];
      const o2 = E.ST.occ[bs[1].id];
      return o1 && o2 && o1.out !== o2.out && (o1.out === '2026-12-12' || o2.out === '2026-12-12');
    });
    if (partialRoom) {
      const pi = schedule.items.find(it => it.room === partialRoom.id);
      assert.ok(pi, 'partial checkout room should be in cleaning list');
      assert.equal(pi.isPartial, true);
      assert.equal(pi.bedsToClean, 1);
      assert.match(pi.volumeLabel, /Частично/);
    }

    // Verify guest checkout without immediate arrival gets 'planned' priority
    const guestOcc = Object.entries(E.ST.occ).find(([, o]) => o.kind === 'G');
    if (guestOcc) {
      const gOutDate = guestOcc[1].out;
      const gRoom = E.bedById(guestOcc[0]).room;
      const gRes = await kom.get(`/api/cleaning?date=${gOutDate}&scope=scheduled`);
      assert.equal(gRes.status, 200);
      const gItem = gRes.body.schedule.items.find(it => it.room === gRoom);
      assert.ok(gItem, `guest room ${gRoom} checkout on ${gOutDate} should be scheduled`);
      assert.equal(gItem.priority, 'planned');
      assert.match(gItem.sourceLabel, /Выезд гостя/);
    }
  });

  it('exports real binary .xlsx via HTTP and passes full exceljs structural & content assertions', async () => {
    const jsonRes = await kom.get('/api/cleaning?date=2026-12-12&window_start=11:30');
    const expected = jsonRes.body.schedule;

    const xlsxRes = await kom.get('/api/cleaning/export.xlsx?date=2026-12-12&window_start=11:30');
    assert.equal(xlsxRes.status, 200);
    assert.equal(
      xlsxRes.headers.get('content-type'),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    const cd = xlsxRes.headers.get('content-disposition') || '';
    assert.match(cd, /attachment;/i);
    assert.match(cd, /filename\*=UTF-8''/i);
    assert.ok(Buffer.isBuffer(xlsxRes.body) && xlsxRes.body.length > 4000);

    // Parse binary workbook with exceljs
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxRes.body);

    const wsSum = wb.getWorksheet('Сводка');
    const wsList = wb.getWorksheet('Список на уборку');
    assert.ok(wsSum, 'Sheet "Сводка" must exist');
    assert.ok(wsList, 'Sheet "Список на уборку" must exist');

    // Assert exact 14 Cyrillic headers on Sheet 2
    const headers = wsList.getRow(1).values.slice(1);
    assert.deepEqual(headers, [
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
      'Отметка уборщицы',
    ]);

    // Verify row count, exact rooms, route sort order, linen total, and 1-hour window
    const excelRooms = [];
    let linenSum = 0;
    const prioRank = { 'Срочно (окно 1 час)': 0, 'Сейчас на уборке': 1, Плановая: 2 };
    let prevRank = -1;

    for (let r = 2; r <= wsList.rowCount; r++) {
      const vals = wsList.getRow(r).values.slice(1);
      if (!vals[4]) continue;
      excelRooms.push(vals[4]);
      linenSum += Number(vals[9]);
      const curRank = prioRank[vals[6]];
      assert.ok(curRank !== undefined, `unexpected priority label: ${vals[6]}`);
      assert.ok(curRank >= prevRank, 'rows must be sorted by priority');
      prevRank = curRank;
      if (curRank === 0) {
        assert.equal(vals[7], '11:30–12:30', 'urgent row must have exact 1-hour cleaning window');
      }
    }

    assert.deepEqual(
      excelRooms,
      expected.items.map(it => it.room),
      'Excel room list and sort order must match schedule exactly'
    );
    assert.equal(
      linenSum,
      expected.summary.totalLinenSets,
      'Total linen sets must match DB/schedule'
    );

    // Verify audit log recorded cleaning.export
    const au = await ruk.get('/api/audit?action=cleaning.&limit=10');
    assert.equal(au.status, 200);
    assert.ok(au.body.rows.some(r => r.action === 'cleaning.export' && r.result === 'ok'));
  });

  it('batch markRoomsCleaned clears clean rooms in one transaction and updates subsequent export', async () => {
    await kom.act('setRoomStatus', { room: 'П1-102', st: 'clean' });
    await kom.act('setRoomStatus', { room: 'П1-103', st: 'clean' });

    const res = await kom.act('markRoomsCleaned', { rooms: ['П1-101', 'П1-102', 'П1-103'] });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.count, 3);
    assert.equal(res.body.st.roomSt['П1-101'], undefined);
    assert.equal(res.body.st.roomSt['П1-102'], undefined);
    assert.equal(res.body.st.roomSt['П1-103'], undefined);

    // Export scope=now should not contain those cleaned rooms
    const xlsxNow = await kom.get('/api/cleaning/export.xlsx?scope=now');
    assert.equal(xlsxNow.status, 200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxNow.body);
    const ws = wb.getWorksheet('Список на уборку');
    const roomsNow = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const rm = ws.getRow(r).getCell(5).value;
      if (rm) roomsNow.push(rm);
    }
    assert.ok(!roomsNow.includes('П1-101'));
    assert.ok(!roomsNow.includes('П1-102'));
    assert.ok(!roomsNow.includes('П1-103'));

    // Audit log recorded act.markRoomsCleaned
    const au = await ruk.get('/api/audit?action=act.markRoomsCleaned&limit=5');
    assert.ok(au.body.rows.some(r => r.action === 'act.markRoomsCleaned' && r.result === 'ok'));
  });

  it('enforces RBAC on cleaning endpoints and AI assistant cleaning_list tool', async () => {
    assert.equal((await ruk.get('/api/cleaning?date=2026-12-12')).status, 200);
    assert.equal((await ruk.get('/api/cleaning/export.xlsx?date=2026-12-12')).status, 200);
    assert.equal((await ruk.act('markRoomsCleaned', { rooms: ['П1-101'] })).status, 403);

    for (const c of [vah, gst, ins, mas]) {
      assert.equal((await c.get('/api/cleaning?date=2026-12-12')).status, 403);
      assert.equal((await c.get('/api/cleaning/export.xlsx?date=2026-12-12')).status, 403);
      assert.equal((await c.act('markRoomsCleaned', { rooms: ['П1-101'] })).status, 403);
    }

    // AI assistant cleaning query
    const aiRes = await kom.post('/api/ai', { text: 'какие комнаты на уборке 12.12' });
    assert.equal(aiRes.status, 200);
    assert.equal(aiRes.body.ok, true);
    assert.match(aiRes.body.text, /Уборка на 12\.12\.2026/);
    assert.match(aiRes.body.text, /комплектов белья/);
  });
});
