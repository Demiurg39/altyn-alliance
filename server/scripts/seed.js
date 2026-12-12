'use strict';
/* =====================================================================
   Создание базы и начальное наполнение.
   node scripts/seed.js          — идемпотентно (не трогает существующую БД)
   node scripts/seed.js --reset  — полный сброс и пересоздание схемы
   ===================================================================== */
const { initSchemaAndSeed } = require('../src/db-init');

const DB_URL = process.env.DATABASE_URL || 'postgresql:///jeruy_camp';
const reset = process.argv.includes('--reset');

(async () => {
  const res = await initSchemaAndSeed(DB_URL, { reset, writeDemoFile: true, silent: false });
  if (res.alreadyExists) {
    console.error(
      'База уже создана. Чтобы удалить все данные и создать заново, запустите: npm run db:init -- --reset'
    );
    process.exit(2);
  }
})().catch(e => {
  console.error('Ошибка:', e.message, e.where || '');
  process.exit(1);
});
