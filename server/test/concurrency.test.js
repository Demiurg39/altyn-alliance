'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { setupTestServer, createClient } = require('./helpers');

describe('Concurrency & race conditions (Promise.all)', () => {
  let srv;
  let kom;
  let ruk;

  before(async () => {
    srv = await setupTestServer({ fixedTime: '11:00' });
    kom = createClient(srv.baseUrl);
    ruk = createClient(srv.baseUrl);
    assert.equal((await kom.login('komendant', srv.accounts.komendant)).status, 200);
    assert.equal((await ruk.login('rukovoditel', srv.accounts.rukovoditel)).status, 200);
  });

  after(async () => {
    await srv.teardown();
  });

  it('handles cap + 10 concurrent sport registrations with exact cap limit in DB & memory', async () => {
    const E = srv.app.S.E;
    // Find a future session in Camp П with small remaining capacity (e.g. Волейбол cap=12 or Фитнес-зал)
    const targetDate = '2026-12-14';
    const sess =
      E.sessionsOn(targetDate, 'П').find(s => s.name === 'Волейбол') ||
      E.sessionsOn(targetDate, 'П')[0];
    assert.ok(sess, 'should find target sport session');

    const existingIds = new Set(E.regsOf(sess.key).map(r => r.id));
    const remaining = sess.cap - existingIds.size;
    assert.ok(remaining > 0, 'session should have free slots');

    // Pick remaining + 10 eligible onsite workers (not overlapping shift, not already registered)
    const eligible = Object.values(E.BASE.emp)
      .filter(
        e =>
          e.camp === 'П' &&
          E.whereIs(e.tab) &&
          !existingIds.has(e.tab) &&
          !E.overlapsShift(e.shift, sess.start, sess.end)
      )
      .slice(0, remaining + 10);
    assert.equal(eligible.length, remaining + 10, 'need enough eligible workers');

    // Issue PINs and log them in
    const clients = [];
    for (const e of eligible) {
      const p = await kom.post('/api/pin', { kind: 'vah', id: e.tab });
      assert.equal(p.status, 200);
      const cl = createClient(srv.baseUrl);
      assert.equal((await cl.login(e.tab, p.body.pin)).status, 200);
      clients.push(cl);
    }

    // Fire ALL registrations concurrently
    const results = await Promise.all(clients.map(cl => cl.act('register', { key: sess.key })));
    const okCount = results.filter(r => r.status === 200 && r.body.ok === true).length;
    const failCount = results.filter(
      r => r.body.ok === false && /Мест нет/.test(r.body.msg)
    ).length;

    assert.equal(okCount, remaining, `expected exactly ${remaining} successes, got ${okCount}`);
    assert.equal(failCount, 10, `expected 10 capacity rejections, got ${failCount}`);

    // Verify exact cap in both memory and PostgreSQL
    assert.equal(E.regsOf(sess.key).length, sess.cap);
    const dbCount = +(
      await srv.app.pool.query('SELECT count(*) FROM sport_registration WHERE session_key = $1', [
        sess.key,
      ])
    ).rows[0].count;
    assert.equal(dbCount, sess.cap);
  });

  it('allows exactly 1 winner for concurrent overlapping field bookings', async () => {
    const E = srv.app.S.E;
    const workers = Object.values(E.BASE.emp)
      .filter(e => e.camp === 'П' && e.shift === 'Н' && E.whereIs(e.tab))
      .slice(0, 6);

    const clients = [];
    for (const w of workers) {
      const p = await kom.post('/api/pin', { kind: 'vah', id: w.tab });
      const cl = createClient(srv.baseUrl);
      assert.equal((await cl.login(w.tab, p.body.pin)).status, 200);
      clients.push(cl);
    }

    const results = await Promise.all(
      clients.map((cl, i) =>
        cl.act('bookField', {
          field: 'П:Футбол',
          date: '2026-12-15',
          start: '10:00',
          dur: 90,
          people: 10,
          comment: 'Гонка ' + i,
        })
      )
    );

    const winners = results.filter(r => r.body.ok === true);
    const conflicts = results.filter(r => r.body.ok === false && /Пересекается/.test(r.body.msg));
    assert.equal(winners.length, 1);
    assert.equal(conflicts.length, clients.length - 1);
  });

  it('allows exactly 1 execution for concurrent applyShift on the same date', async () => {
    const [r1, r2] = await Promise.all([
      kom.act('applyShift', { date: '2026-12-12', overrides: {} }),
      kom.act('applyShift', { date: '2026-12-12', overrides: {} }),
    ]);

    const oks = [r1, r2].filter(r => r.body.ok === true);
    const fails = [r1, r2].filter(r => r.body.ok === false && /уже проведена/.test(r.body.msg));
    assert.equal(oks.length, 1);
    assert.equal(fails.length, 1);
  });

  it('keeps parallel read & AI requests isolated during async useUpload', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Заезд');
    ws.addRow(['Таб. №', 'ФИО', 'Пол', 'Смена', 'Лагерь', 'Дата заезда', 'Дата выезда']);
    ws.addRow(['1360', 'Сатыбалдиев Акылбек', '', '', '', '2026-12-29', '2027-01-13']);
    const b64 = Buffer.from(await wb.xlsx.writeBuffer()).toString('base64');

    const [up, ai1, ai2, cl, st] = await Promise.all([
      kom.act('useUpload', { name: 'Вахта_2026-12-29.xlsx', b64 }),
      kom.post('/api/ai', { text: 'сводка на сегодня' }),
      ruk.post('/api/ai', { text: 'поставь П2-214 на ремонт' }),
      kom.get('/api/cleaning?date=2026-12-16'),
      ruk.get('/api/state'),
    ]);

    assert.equal(up.status, 200);
    assert.equal(up.body.ok, true);
    assert.equal(ai1.status, 200);
    assert.match(ai1.body.text, /занято/);
    assert.equal(ai2.status, 200);
    assert.equal(ai2.body.prop.length, 0, 'ruk must never receive write proposals');
    assert.equal(cl.status, 200);
    assert.equal(cl.body.ok, true);
    assert.equal(st.status, 200);
    assert.equal(st.body.ok, true);
  });
});
