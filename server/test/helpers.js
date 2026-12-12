'use strict';
/* Общие утилиты для интеграционных тестов на изолированной тестовой БД jeruy_camp_test */
const { initSchemaAndSeed } = require('../src/db-init');
const { createApp } = require('../src/server');

function getTestDbUrl() {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const base = process.env.DATABASE_URL || 'postgresql:///jeruy_camp';
  return base.replace(/\/[^/?]+(\?|$)/, '/jeruy_camp_test$1');
}

async function setupTestServer({ fixedTime = '11:00', demo = true } = {}) {
  const dbUrl = getTestDbUrl();
  const seeded = await initSchemaAndSeed(dbUrl, {
    reset: true,
    writeDemoFile: false,
    silent: true,
    retries: 20,
    delayMs: 500,
  });
  const accounts = Object.fromEntries(seeded.accounts.map(a => [a.login, a.secret]));
  const app = createApp({ databaseUrl: dbUrl, demo, fixedTime });
  await app.boot();

  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    dbUrl,
    baseUrl,
    accounts,
    app,
    async teardown() {
      await app.close();
    },
  };
}

function createClient(baseUrl) {
  let cookie = '';
  async function request(method, url, body, extraHeaders = {}) {
    const headers = {
      'X-Camp': '1',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      ...extraHeaders,
    };
    const r = await fetch(baseUrl + url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || '';
    let data;
    if (ct.includes('json')) data = await r.json();
    else if (ct.includes('spreadsheetml') || ct.includes('octet-stream') || ct.includes('image/')) {
      data = Buffer.from(await r.arrayBuffer());
    } else {
      data = await r.text();
    }
    return { status: r.status, headers: r.headers, body: data };
  }

  return {
    get: (u, h) => request('GET', u, undefined, h),
    post: (u, b, h) => request('POST', u, b ?? {}, h),
    login: (login, password) => request('POST', '/api/login', { login, password }),
    act: (name, args, source = 'ui') => request('POST', '/api/act', { name, args, source }),
  };
}

module.exports = { getTestDbUrl, setupTestServer, createClient };
