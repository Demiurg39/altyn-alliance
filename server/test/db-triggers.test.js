'use strict';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { loadAll } = require('../src/store');
const { setupTestServer, createClient } = require('./helpers');

describe('PostgreSQL triggers, constraints, rollback & persistence', () => {
  let srv;
  let kom;

  before(async () => {
    srv = await setupTestServer({ fixedTime: '11:00' });
    kom = createClient(srv.baseUrl);
    assert.equal((await kom.login('komendant', srv.accounts.komendant)).status, 200);
  });

  after(async () => {
    await srv.teardown();
  });

  it('enforces all PostgreSQL triggers and CHECK/FK constraints directly in DB', async () => {
    const pool = srv.app.pool;

    // Helper: run inside rolled-back transaction to test trigger/constraint rejection
    async function expectReject(sql, params, codePattern, msgPattern) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        let err = null;
        try {
          await c.query(sql, params);
        } catch (e) {
          err = e;
        }
        await c.query('ROLLBACK');
        assert.ok(err, `expected query to fail: ${sql}`);
        if (codePattern) assert.match(String(err.code), codePattern);
        if (msgPattern) assert.match(err.message, msgPattern);
      } finally {
        c.release();
      }
    }

    const freeBedP = (
      await pool.query(
        `SELECT b.id FROM bed b JOIN room r ON r.id = b.room_id JOIN building bg ON bg.code = r.building_code
          WHERE bg.camp_code = 'П' AND NOT r.women AND NOT bg.is_guest_only AND r.status = 'ok'
            AND b.holder_a IS NULL AND b.holder_b IS NULL
            AND NOT EXISTS (SELECT 1 FROM stay s WHERE s.bed_id = b.id)
          LIMIT 1`
      )
    ).rows[0].id;

    const empHomeL = (
      await pool.query(
        `SELECT tab, full_name FROM employee
          WHERE camp_code = 'Л' AND sex = 'М' AND tab NOT IN (SELECT employee_tab FROM stay WHERE employee_tab IS NOT NULL)
          LIMIT 1`
      )
    ).rows[0];

    const empHomeP_M_Day = (
      await pool.query(
        `SELECT tab, full_name FROM employee
          WHERE camp_code = 'П' AND sex = 'М' AND shift = 'Д'
            AND tab NOT IN (SELECT employee_tab FROM stay WHERE employee_tab IS NOT NULL)
          LIMIT 1`
      )
    ).rows[0];

    const empHomeP_M_Night = (
      await pool.query(
        `SELECT tab, full_name FROM employee
          WHERE camp_code = 'П' AND sex = 'М' AND shift = 'Н'
            AND tab NOT IN (SELECT employee_tab FROM stay WHERE employee_tab IS NOT NULL)
          LIMIT 1`
      )
    ).rows[0];

    const empHomeP_F = (
      await pool.query(
        `SELECT tab, full_name FROM employee
          WHERE camp_code = 'П' AND sex = 'Ж'
            AND tab NOT IN (SELECT employee_tab FROM stay WHERE employee_tab IS NOT NULL)
          LIMIT 1`
      )
    ).rows[0];

    // 1. stay_check: camp mismatch
    await expectReject(
      `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-25')`,
      [freeBedP, empHomeL.tab, empHomeL.full_name],
      /^P0001$/,
      /другом лагере/i
    );

    // 2. stay_check: repair room
    const repBed = (await pool.query("SELECT id FROM bed WHERE room_id = 'П2-308' LIMIT 1")).rows[0]
      .id;
    await expectReject(
      `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-25')`,
      [repBed, empHomeP_M_Day.tab, empHomeP_M_Day.full_name],
      /^P0001$/,
      /ремонте/i
    );

    // 3. stay_check: male on women floor
    const womenFreeBed = (
      await pool.query(
        `SELECT b.id FROM bed b JOIN room r ON r.id = b.room_id
          WHERE r.women AND r.status = 'ok' AND NOT EXISTS (SELECT 1 FROM stay s WHERE s.bed_id = b.id) LIMIT 1`
      )
    ).rows[0].id;
    await expectReject(
      `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-25')`,
      [womenFreeBed, empHomeP_M_Day.tab, empHomeP_M_Day.full_name],
      /^P0001$/,
      /женском этаже/i
    );

    // 4. stay_check: female on non-women floor
    await expectReject(
      `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-25')`,
      [freeBedP, empHomeP_F.tab, empHomeP_F.full_name],
      /^P0001$/,
      /женском этаже/i
    );

    // 5. stay_check: shift mixing with permanent holder_a (even when holder_a is NOT currently staying!)
    const roomOfFree = (await pool.query('SELECT room_id FROM bed WHERE id = $1', [freeBedP]))
      .rows[0].room_id;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('UPDATE bed SET holder_a = $2 WHERE id = $1', [freeBedP, empHomeP_M_Day.tab]);
      const otherBedInRoom = (
        await c.query('SELECT id FROM bed WHERE room_id = $1 AND id <> $2 LIMIT 1', [
          roomOfFree,
          freeBedP,
        ])
      ).rows[0]?.id;
      let err = null;
      try {
        await c.query(
          `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-25')`,
          [otherBedInRoom || freeBedP, empHomeP_M_Night.tab, empHomeP_M_Night.full_name]
        );
      } catch (e) {
        err = e;
      }
      await c.query('ROLLBACK');
      assert.ok(err, 'shift conflict with bed holder must be rejected by trigger');
      assert.equal(err.code, 'P0001');
      assert.match(err.message, /другая смена/i);
    } finally {
      c.release();
    }

    // 6. bed_delete: rejects deleting occupied bed AND rejects deleting holder-assigned free bed
    const occBed = (await pool.query('SELECT bed_id FROM stay LIMIT 1')).rows[0].bed_id;
    await expectReject('DELETE FROM bed WHERE id = $1', [occBed], /^P0001$/, /занята/i);

    const cDel = await pool.connect();
    try {
      await cDel.query('BEGIN');
      await cDel.query('UPDATE bed SET holder_a = $2 WHERE id = $1', [
        freeBedP,
        empHomeP_M_Day.tab,
      ]);
      let delErr = null;
      try {
        await cDel.query('DELETE FROM bed WHERE id = $1', [freeBedP]);
      } catch (e) {
        delErr = e;
      }
      await cDel.query('ROLLBACK');
      assert.ok(delErr, 'bed_delete trigger must reject deleting bed assigned to holder');
      assert.equal(delErr.code, 'P0001');
      assert.match(delErr.message, /закреплена/i);
    } finally {
      cDel.release();
    }

    // 6b. stay_check: woman employee in Camp 2700 (Л) rejected with clear diagnostic
    const cWomanL = await pool.connect();
    try {
      await cWomanL.query('BEGIN');
      await cWomanL.query(
        `INSERT INTO employee(tab, full_name, sex, camp_code, shift) VALUES ('99881', 'Тестовая Женщина 2700', 'Ж', 'Л', 'Д')`
      );
      const freeBedL = (
        await cWomanL.query(
          `SELECT b.id FROM bed b JOIN room r ON r.id = b.room_id JOIN building bg ON bg.code = r.building_code
            WHERE bg.camp_code = 'Л' AND r.status = 'ok' AND NOT EXISTS (SELECT 1 FROM stay s WHERE s.bed_id = b.id) LIMIT 1`
        )
      ).rows[0].id;
      let wlErr = null;
      try {
        await cWomanL.query(
          `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', '99881', 'Тестовая Женщина 2700', '2026-12-10', '2026-12-25')`,
          [freeBedL]
        );
      } catch (e) {
        wlErr = e;
      }
      await cWomanL.query('ROLLBACK');
      assert.ok(wlErr, 'woman in camp Л without women floor must be rejected');
      assert.equal(wlErr.code, 'P0001');
      assert.match(wlErr.message, /нет женского этажа/i);
    } finally {
      cWomanL.release();
    }

    // 7. CHECK check_out > check_in & holder_a <> holder_b & mate_tab FK
    await expectReject(
      `INSERT INTO stay(bed_id, kind, employee_tab, full_name, check_in, check_out) VALUES ($1, 'E', $2, $3, '2026-12-10', '2026-12-10')`,
      [freeBedP, empHomeP_M_Day.tab, empHomeP_M_Day.full_name],
      /^23514$/
    );
    await expectReject(
      'UPDATE bed SET holder_a = $2, holder_b = $2 WHERE id = $1',
      [freeBedP, empHomeP_M_Day.tab],
      /^23514$/
    );
    // Deferred FK on employee.mate_tab must reject nonexistent mate on constraint check / commit
    const cFk = await pool.connect();
    try {
      await cFk.query('BEGIN');
      await cFk.query(
        `INSERT INTO employee(tab, full_name, sex, camp_code, shift, mate_tab) VALUES ('99999', 'Тест', 'М', 'П', 'Д', '88888')`
      );
      let fkErr = null;
      try {
        await cFk.query('SET CONSTRAINTS ALL IMMEDIATE');
      } catch (e) {
        fkErr = e;
      }
      await cFk.query('ROLLBACK');
      assert.ok(fkErr, 'mate_tab FK must reject nonexistent employee tab');
      assert.equal(fkErr.code, '23503');
    } finally {
      cFk.release();
    }

    // 8. audit_readonly: rejects UPDATE and DELETE
    const audId = (await pool.query('SELECT id FROM audit_log LIMIT 1')).rows[0].id;
    await expectReject(
      "UPDATE audit_log SET action = 'hacked' WHERE id = $1",
      [audId],
      /^P0001$/,
      /нельзя изменять/i
    );
    await expectReject(
      'DELETE FROM audit_log WHERE id = $1',
      [audId],
      /^P0001$/,
      /нельзя изменять/i
    );
  });

  it('rolls back cleanly and keeps memory synced with PostgreSQL when DB rejects a transaction', async () => {
    const beforeState = (await kom.get('/api/state')).body.st;
    // Artificially set a room to 'rep' directly in DB (out of sync with memory) so DB trigger rejects placement
    const E = srv.app.S.E;
    const empHome = Object.values(E.BASE.emp).find(
      e => e.camp === 'П' && e.shift === 'Д' && e.sex === 'М' && !E.whereIs(e.tab)
    );
    const freeBed = E.findBeds(E.personFromEmp(empHome), E.ST, true)[0].b;
    await srv.app.pool.query("UPDATE room SET status = 'rep' WHERE id = $1", [freeBed.room]);

    const res = await kom.act('placeManual', { kind: 'E', id: empHome.tab, bed: freeBed.id });
    assert.equal(res.status, 409);
    assert.equal(res.body.ok, false);
    assert.match(res.body.msg, /База отклонила/i);

    // Memory must have been reloaded from DB: empHome is NOT placed, room IS 'rep'
    assert.equal(res.body.st.occ[freeBed.id], undefined);
    assert.equal(res.body.st.roomSt[freeBed.room], 'rep');

    // Restore room status back to ok
    await kom.act('setRoomStatus', { room: freeBed.room, st: 'ok' });
    assert.equal(
      Object.keys(beforeState.occ).length,
      Object.keys((await kom.get('/api/state')).body.st.occ).length
    );
  });

  it('persists full mutation set and matches fresh loadAll 100%', async () => {
    await kom.act('setRoomStatus', { room: 'П1-104', st: 'clean' });
    await kom.act('setInv', {
      room: 'П1-104',
      item: 'П1-104:0',
      st: 'broken',
      note: 'Сломана спинка',
    });
    const tRes = await kom.act('createTicketKom', { room: 'П1-104', text: 'Не греет батарея' });
    assert.equal(tRes.body.ok, true);
    const shRes = await kom.act('applyShift', { date: '2026-12-12', overrides: {} });
    assert.equal(shRes.body.ok, true);

    const mem = (await kom.get('/api/state')).body.st;
    const { ST: loaded } = await loadAll(srv.app.pool);

    assert.deepEqual(loaded.occ, mem.occ, 'occ mismatch');
    assert.deepEqual(loaded.roomSt, mem.roomSt, 'roomSt mismatch');
    assert.equal(loaded.tickets.length, mem.tickets.length, 'tickets count mismatch');
    assert.deepEqual(
      loaded.tickets.map(t => [t.no, t.st, t.room, t.master, t.hist.length]),
      mem.tickets.map(t => [t.no, t.st, t.room, t.master, t.hist.length])
    );
    assert.deepEqual(loaded.applied, mem.applied, 'applied mismatch');
    assert.deepEqual(loaded.regs, mem.regs, 'regs mismatch');
    assert.deepEqual(loaded.inv, mem.inv, 'inv mismatch');
    assert.deepEqual(loaded.hist, mem.hist, 'hist mismatch');
    assert.equal(loaded.books.length, mem.books.length, 'books mismatch');
  });
});
