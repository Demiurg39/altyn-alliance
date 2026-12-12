'use strict';
/* =====================================================================
   Движок расселения на сервере: чистый экземпляр app/js/core.js
   без vm и без разделяемых глобальных переменных.
   ===================================================================== */
const path = require('path');
const { createCore } = require('../../app/js/core.js');

const CORE = path.join(__dirname, '../../app/js/core.js');

function getTzTime(tz) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz || process.env.TZ || 'Asia/Bishkek',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = parts.find(p => p.type === 'hour')?.value || '12';
  const m = parts.find(p => p.type === 'minute')?.value || '00';
  return `${h === '24' ? '00' : h}:${m}`;
}

function makeClock({ fixedTime = '', tz = process.env.TZ || 'Asia/Bishkek' } = {}) {
  const envFixed = String(process.env.FIXED_TIME || '').trim();
  const effectiveFixed = /^\d{2}:\d{2}$/.test(envFixed)
    ? envFixed
    : /^\d{2}:\d{2}$/.test(String(fixedTime || '').trim())
      ? String(fixedTime).trim()
      : '';
  const fn = () => (effectiveFixed ? effectiveFixed : getTzTime(tz));
  fn.isFixed = !!effectiveFixed;
  fn.tz = tz;
  return fn;
}

function createEngine({ SRC, ST0 = null, fixedTime = '', tz = process.env.TZ || 'Asia/Bishkek' }) {
  const clock = makeClock({ fixedTime, tz });
  const engine = createCore({ SRC, ST0, clock, storage: null });
  engine.clockInfo = () => ({
    time: clock(),
    tz: clock.tz,
    fixed: clock.isFixed,
  });
  return engine;
}

module.exports = { createEngine, makeClock, getTzTime, CORE };
