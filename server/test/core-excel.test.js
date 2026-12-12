'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { createEngine } = require('../src/engine');
const { parseXlsxBuffer } = require('../src/excel');
const { loadSourceData } = require('../src/db-init');
const { genPassword } = require('../src/auth');

function freshEngine() {
  const SRC = loadSourceData();
  return createEngine({ SRC, fixedTime: '11:00' });
}

describe('Core settlement rules & regressions', () => {
  it('enforces all 6 hard settlement rules across all 16 real shift lists with 0 violations', () => {
    const E = freshEngine();
    const dates = Object.keys(E.BASE.lists).sort();
    assert.ok(dates.length >= 16, `expected >= 16 lists, got ${dates.length}`);

    for (const date of dates) {
      const L = E.allLists()[date];
      const plan = E.buildPlan(L, E.ST);

      // Verify zero hard violations on every placed arrival
      for (const a of plan.arr) {
        if (!a.bed || a.type === 'skip') continue;
        const b = E.bedById(a.bed);
        const r = E.room(b.room);
        assert.equal(r.camp, a.p.camp, `Rule 1 (camp) violated on ${date} for ${a.r.tab}`);
        assert.notEqual(
          E.roomStatus(r.id),
          'rep',
          `Rule 5 (repair) violated on ${date} for ${a.r.tab}`
        );
        assert.notEqual(
          r.k,
          'П4',
          `Guest building П4 must not be used in auto-settlement on ${date}`
        );
        if (a.p.sex === 'Ж') {
          assert.equal(r.women, true, `Rule 4 (women floor) violated on ${date} for ${a.r.tab}`);
        } else {
          assert.equal(r.women, false, `Male placed on women floor on ${date} for ${a.r.tab}`);
        }
        // Check no shift mixing inside room
        const shifts = E.roomShifts(r.id, plan.ctx);
        assert.ok(shifts.size <= 1, `Rule 2 (shift mixing) violated in ${r.id} on ${date}`);
        // Check holder_a <> holder_b invariant on every bed
        const as = E.bedAssign(b, plan.ctx);
        if (as.a && as.b) {
          assert.notEqual(as.a, as.b, `holder_a === holder_b on ${b.id} (${date})`);
        }
      }

      const res = E.applyShift(date, {}, 'Тест');
      assert.equal(res.ok, true, `applyShift failed on ${date}: ${res.msg}`);
    }
  });

  it('is strictly deterministic (byte-identical plan on repeated builds)', () => {
    const E = freshEngine();
    const L = E.allLists()['2026-12-12'];
    const p1 = JSON.stringify(E.buildPlan(L, E.ST));
    const p2 = JSON.stringify(E.buildPlan(L, E.ST));
    assert.equal(p1, p2);
  });

  it('honestly puts overflow into noBed instead of random placement (50 women vs 40 places on П3)', () => {
    const E = freshEngine();
    // Free all women beds first so we know exact capacity (40 places on П3 floor 2)
    const womenBeds = E.beds().filter(b => E.room(b.room).women);
    womenBeds.forEach(b => {
      delete E.ST.occ[b.id];
      E.ST.assign[b.id] = { a: '', b: '' };
    });
    const cap = womenBeds.length;
    assert.ok(cap > 0 && cap < 50, `expected < 50 women beds, got ${cap}`);

    const arr = Array.from({ length: 50 }, (_, i) => ({
      tab: String(90001 + i),
      name: `Тестовая Женщина ${i + 1}`,
      sex: 'Ж',
      dept: 'Медслужба',
      pos: 'Фельдшер',
      shift: 'Д',
      camp: 'П',
      in: '2026-12-20',
      out: '2027-01-04',
      note: '',
    }));

    const plan = E.buildPlan({ date: '2026-12-20', src: 'test.xlsx', arr, dep: [] }, E.ST);
    const placed = plan.arr.filter(a => a.bed);
    const unassigned = plan.arr.filter(a => a.type === 'none');
    assert.equal(placed.length, cap);
    assert.equal(unassigned.length, 50 - cap);
    assert.ok(unassigned.every(u => /Нет свободной кровати/.test(u.reason)));
    // Zero women placed outside women floor or in П4
    assert.ok(placed.every(a => E.room(E.bedById(a.bed).room).women === true));
  });

  it('gives clear diagnostic for woman employee in Camp 2700 (Л) without women floor', () => {
    const E = freshEngine();
    const womanL = {
      tab: '99111',
      name: 'Асанова Айгуль',
      sex: 'Ж',
      dept: 'Рудник',
      pos: 'Геолог',
      shift: 'Д',
      camp: 'Л',
      in: '2026-12-20',
      out: '2027-01-04',
      note: '',
    };
    const plan = E.buildPlan(
      { date: '2026-12-20', src: 'test.xlsx', arr: [womanL], dep: [] },
      E.ST
    );
    assert.equal(plan.arr[0].type, 'none');
    assert.match(plan.arr[0].reason, /нет женского этажа/i);
  });

  it('regression placePerson: relocation preserves original in/out, logs stay_history, marks old room clean', () => {
    const E = freshEngine();
    const tab = '1360';
    const oldBed = E.whereIs(tab);
    assert.ok(oldBed, '1360 should be currently occupying a bed');
    const oldRoom = E.bedById(oldBed).room;
    const origOcc = { ...E.ST.occ[oldBed] };

    // Find a valid free bed for 1360 in a different room
    const person = E.personFromEmp(E.emp(tab));
    const target = E.findBeds(person, E.ST, false).find(x => x.b.room !== oldRoom);
    assert.ok(target, 'should find another valid bed');

    const res = E.placeManual('E', tab, target.b.id, 'Комендант');
    assert.equal(res.ok, true);
    assert.equal(E.ST.occ[oldBed], undefined);
    assert.equal(E.ST.occ[target.b.id].in, origOcc.in, 'original check-in date must be preserved');
    assert.equal(
      E.ST.occ[target.b.id].out,
      origOcc.out,
      'original check-out date must be preserved'
    );
    assert.equal(E.roomStatus(oldRoom), 'clean', 'vacated old room must become clean');
    const oldHist = E.ST.hist[oldRoom] || [];
    assert.ok(
      oldHist.some(h => h.id === tab && h.in === origOcc.in && h.out === E.ST.today),
      'stay_history for old room must record departure'
    );
  });

  it('regression holder_a <> holder_b: never duplicates holder or overwrites full pair', () => {
    const E = freshEngine();
    // Pick a free bed in П2
    const emp1 = Object.values(E.BASE.emp).find(
      e => e.camp === 'П' && e.shift === 'Д' && e.sex === 'М' && !E.whereIs(e.tab)
    );
    const emp2 = Object.values(E.BASE.emp).find(
      e =>
        e.camp === 'П' &&
        e.shift === 'Д' &&
        e.sex === 'М' &&
        !E.whereIs(e.tab) &&
        e.tab !== emp1.tab
    );
    const emp3 = Object.values(E.BASE.emp).find(
      e =>
        e.camp === 'П' &&
        e.shift === 'Д' &&
        e.sex === 'М' &&
        !E.whereIs(e.tab) &&
        e.tab !== emp1.tab &&
        e.tab !== emp2.tab
    );
    const freeBed = E.findBeds(E.personFromEmp(emp1), E.ST, true)[0].b;

    // Case 1: emp1 is already in holder_b while holder_a is empty -> placeManual must NOT put emp1 in both a and b
    E.ST.assign[freeBed.id] = { a: '', b: emp1.tab };
    const r1 = E.placeManual('E', emp1.tab, freeBed.id, 'Комендант');
    assert.equal(r1.ok, true);
    const as1 = E.bedAssign(freeBed, E.ST);
    assert.notEqual(as1.a, as1.b);
    assert.equal(as1.b, emp1.tab);

    // Case 2: bed already has TWO assigned holders (emp1 and emp2); manually placing emp3 must NOT overwrite either
    E.evict(freeBed.id, 'Комендант');
    E.ST.assign[freeBed.id] = { a: emp1.tab, b: emp2.tab };
    const r2 = E.placeManual('E', emp3.tab, freeBed.id, 'Комендант');
    assert.equal(r2.ok, true);
    const as2 = E.bedAssign(freeBed, E.ST);
    assert.equal(as2.a, emp1.tab);
    assert.equal(as2.b, emp2.tab);

    // Case 3: unassignBed explicitly removes emp2
    const u = E.unassignBed(freeBed.id, emp2.tab, 'Комендант');
    assert.equal(u.ok, true);
    assert.equal(E.bedAssign(freeBed, E.ST).b, '');
  });

  it('regression bookField: multiple rapid bookings in same tick produce unique IDs', () => {
    const E = freshEngine();
    const ids = new Set();
    const workers = Object.values(E.BASE.emp)
      .filter(e => e.camp === 'П' && e.shift === 'Н' && E.whereIs(e.tab))
      .slice(0, 5);
    const starts = ['09:00', '10:30', '12:00', '13:30', '15:00'];
    workers.forEach((w, i) => {
      const r = E.bookField({
        field: 'П:Футбол',
        date: E.addDays(E.ST.today, 3),
        start: starts[i],
        dur: 60,
        people: 8,
        comment: 'Тест ' + i,
        by: w.tab,
        byName: w.name,
      });
      assert.equal(r.ok, true, r.msg);
      ids.add(r.id);
    });
    assert.equal(ids.size, 5, 'all booking IDs must be unique');
  });

  it('genPassword produces valid 12-char alphanumeric passwords', () => {
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
      const pw = genPassword(12);
      assert.equal(pw.length, 12);
      assert.match(pw, /^[A-Za-z0-9]{12}$/);
      seen.add(pw);
    }
    assert.equal(seen.size, 30);
  });
});

describe('Excel parser (exceljs) & regressions', () => {
  it('parses real sample Вахта_2026-12-12.xlsx cleanly', async () => {
    const E = freshEngine();
    const buf = fs.readFileSync(path.join(__dirname, '../../app/samples/Вахта_2026-12-12.xlsx'));
    const r = await parseXlsxBuffer(buf, 'Вахта_2026-12-12.xlsx', t => E.emp(t), E.ST.today);
    assert.equal(r.date, '2026-12-12');
    assert.equal(r.bad.length, 0);
    assert.ok(r.arr.length >= 135);
    assert.ok(r.dep.length >= 135);
  });

  it('regression parseXlsx: preserves known employee sex/shift/camp, validates dates, ignores unrelated sheets, merges multiple dep sheets', async () => {
    const E = freshEngine();
    // Add a known female night-shift employee in Camp 2700 (Л) to verify she is NOT corrupted to М/Д/П
    E.ST.empAdd['88001'] = {
      tab: '88001',
      name: 'Токтосунова Айнура',
      sex: 'Ж',
      dept: 'Рудник',
      pos: 'Геолог',
      cat: 'ИТР',
      camp: 'Л',
      shift: 'Н',
      grp: '',
      mate: '',
    };

    const wb = new ExcelJS.Workbook();
    const wsArr = wb.addWorksheet('Заезд');
    wsArr.addRow([
      'Таб. №',
      'ФИО',
      'Пол',
      'Подразделение',
      'Должность',
      'Смена',
      'Лагерь',
      'Дата заезда',
      'Дата выезда',
    ]);
    // Known employee with EMPTY sex, shift, camp -> must preserve Ж, Н, Л!
    wsArr.addRow(['88001', 'Токтосунова Айнура', '', '', '', '', '', '20.12.2026', '04.01.2027']);
    // Reversed dates (out <= in) -> must go into bad!
    wsArr.addRow([
      '1360',
      'Сатыбалдиев Акылбек',
      'М',
      'ЗИФ',
      'Оператор',
      'Дневная',
      'Пионерский',
      '20.12.2026',
      '20.12.2026',
    ]);
    // Invalid date -> must go into bad!
    wsArr.addRow([
      '1003',
      'Чотонов Данияр',
      'М',
      'ГЭС',
      'Инженер',
      'Дневная',
      'Пионерский',
      '99.99.2026',
      '04.01.2027',
    ]);

    // Two separate departure sheets -> MUST BE MERGED, not overwritten!
    const wsDep1 = wb.addWorksheet('Выезд П');
    wsDep1.addRow(['Таб. №', 'ФИО', 'Дата заезда', 'Дата выезда']);
    wsDep1.addRow(['1360', 'Сатыбалдиев Акылбек', '05.12.2026', '20.12.2026']);

    const wsDep2 = wb.addWorksheet('Выезд Л');
    wsDep2.addRow(['Таб. №', 'ФИО', 'Дата заезда', 'Дата выезда']);
    wsDep2.addRow(['1702', 'Абдрахманов Азамат', '05.12.2026', '20.12.2026']);

    // Auxiliary unrelated sheet containing "таб" -> MUST BE IGNORED!
    const wsOther = wb.addWorksheet('Справка');
    wsOther.addRow(['Таб. №', 'ФИО', 'Пол', 'Смена', 'Лагерь']);
    wsOther.addRow(['77777', 'Посторонний Человек', 'М', 'Дневная', 'Пионерский']);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parseXlsxBuffer(buf, 'Вахта_2026-12-20.xlsx', t => E.emp(t), E.ST.today);

    // 1. Known employee preserved exact sex, shift, camp
    assert.equal(parsed.arr.length, 1);
    assert.equal(parsed.arr[0].tab, '88001');
    assert.equal(parsed.arr[0].sex, 'Ж');
    assert.equal(parsed.arr[0].shift, 'Н');
    assert.equal(parsed.arr[0].camp, 'Л');

    // 2. Bad date rows rejected into bad
    assert.equal(parsed.bad.length, 2);
    assert.ok(parsed.bad.some(b => b.tab === '1360' && /позже даты заезда/.test(b.why)));
    assert.ok(parsed.bad.some(b => b.tab === '1003' && /некорректная дата/.test(b.why)));

    // 3. Multiple departure sheets merged
    assert.equal(parsed.dep.length, 2);
    assert.deepEqual(parsed.dep.map(x => x.tab).sort(), ['1360', '1702']);

    // 4. Unrelated sheet ignored
    assert.ok(!parsed.arr.some(x => x.tab === '77777'));
  });

  it('regression known employees with empty Excel cells: Абдыкадырова Каныкей -> П3 women, Жолдошев Акылбек -> Л2 night', async () => {
    const E = freshEngine();
    const kanykei = Object.values(E.BASE.emp).find(e => e.name.includes('Абдыкадырова Каныкей'));
    const akylbek = Object.values(E.BASE.emp).find(
      e => e.name.includes('Жолдошев Акылбек') && e.camp === 'Л' && e.shift === 'Н'
    );
    assert.ok(kanykei && kanykei.sex === 'Ж');
    assert.ok(akylbek && akylbek.camp === 'Л' && akylbek.shift === 'Н');

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Заезд');
    ws.addRow([
      '№',
      'Таб. №',
      'ФИО',
      'Пол',
      'Подразделение',
      'Должность',
      'Смена',
      'Лагерь',
      'Дата заезда',
      'Дата выезда',
    ]);
    ws.addRow([1, kanykei.tab, kanykei.name, '', '', '', '', '', '20.12.2026', '04.01.2027']);
    ws.addRow([
      2,
      akylbek.tab,
      akylbek.name,
      null,
      null,
      null,
      null,
      null,
      '20.12.2026',
      '04.01.2027',
    ]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = await parseXlsxBuffer(buf, 'Вахта_2026-12-20.xlsx', t => E.emp(t), E.ST.today);
    assert.equal(parsed.bad.length, 0);
    assert.equal(parsed.arr.length, 2);

    const pKan = parsed.arr.find(x => x.tab === kanykei.tab);
    const pAky = parsed.arr.find(x => x.tab === akylbek.tab);
    assert.equal(pKan.sex, 'Ж');
    assert.equal(pKan.shift, kanykei.shift);
    assert.equal(pKan.camp, kanykei.camp);
    assert.equal(pAky.sex, 'М');
    assert.equal(pAky.shift, 'Н');
    assert.equal(pAky.camp, 'Л');

    const plan = E.buildPlan(
      { date: '2026-12-20', src: 'Вахта_2026-12-20.xlsx', arr: parsed.arr, dep: [] },
      E.ST
    );
    const resKan = plan.arr.find(a => a.r.tab === kanykei.tab);
    const resAky = plan.arr.find(a => a.r.tab === akylbek.tab);
    assert.ok(resKan.bed, 'Каныкей должна получить место');
    assert.ok(resAky.bed, 'Акылбек должен получить место');

    const roomKan = E.room(E.bedById(resKan.bed).room);
    const roomAky = E.room(E.bedById(resAky.bed).room);
    assert.equal(roomKan.k, 'П3');
    assert.equal(
      roomKan.women,
      true,
      'Каныкей должна попасть на женский этаж П3, а не в мужскую П2'
    );
    assert.equal(roomAky.camp, 'Л', 'Акылбек должен попасть в Лагерь 2700, а не в Пионерский');
    assert.deepEqual(
      [...E.roomShifts(roomAky.id, plan.ctx)],
      ['Н'],
      'Акылбек должен попасть в ночную комнату'
    );
  });
});
