'use strict';
/* =====================================================================
   Сервер вахтовых лагерей рудника Джеруй.
   Работает в локальной сети лагеря без интернета: раздаёт интерфейс,
   хранит данные в PostgreSQL, проверяет права, ведёт аудит,
   рассчитывает график уборки комнат и экспортирует Excel (.xlsx).
   ===================================================================== */
process.env.TZ = process.env.TZ || 'Asia/Bishkek';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');
const { createEngine } = require('./engine');
const { makePool, loadAll, snapshot, diff, persist } = require('./store');
const { ACTIONS, viewFor } = require('./actions');
const { buildCleaningWorkbook } = require('./excel');
const { initSchemaAndSeed, waitForConnection } = require('./db-init');
const { isValidIsoDate } = require('../../app/js/core.js');
const auth = require('./auth');
const ai = require('./ai');

const APP_DIR = path.join(__dirname, '../../app');
const MAX_BODY = 15 * 1024 * 1024;
const ROLE_ALL = ['kom', 'ruk', 'vah', 'gst', 'ins', 'mas'];
const DOC_KINDS = ['passport', 'insurance', 'contract', 'medical', 'safety', 'permit'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.json': 'application/json',
};

const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
};

/* Нейтрализация CSV Formula Injection (=, +, -, @, TAB, CR) */
function safeCsvCell(v) {
  let s = String(v ?? '');
  if (/^[\t\r\n ]*[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function safeDownloadName(name, fallback = 'file') {
  const clean = String(name || fallback)
    .replace(/[\r\n"\\/:*?<>|]+/g, '_')
    .trim();
  return clean || fallback;
}

function createApp(opts = {}) {
  const dbUrl = opts.databaseUrl || process.env.DATABASE_URL || 'postgresql:///jeruy_camp';
  const DEMO = opts.demo !== undefined ? !!opts.demo : process.env.DEMO === '1';
  const SESSION_H = opts.sessionHours || +process.env.SESSION_HOURS || 12;
  const fixedTimeOverride = opts.fixedTime !== undefined ? opts.fixedTime : '';

  const pool = makePool(dbUrl);
  const S = { E: null, SRC: null, snap: null, version: 1, full: null };
  const sse = new Set();

  /* ---------- состояние ---------- */
  async function boot() {
    const { SRC, ST, fixedTime } = await loadAll(pool);
    S.SRC = SRC;
    S.E = createEngine({ SRC, ST0: ST, fixedTime: fixedTimeOverride || fixedTime });
    S.snap = snapshot(S.E);
    S.full = null;
  }

  function full() {
    if (!S.full) {
      S.full = { SRC: S.SRC, ST: JSON.parse(JSON.stringify(S.E.ST)) };
    }
    return S.full;
  }

  /* все изменения проходят по одному, чтобы память и база совпадали */
  let chain = Promise.resolve();
  const serial = fn => {
    const p = chain.then(fn, fn);
    chain = p.catch(() => {});
    return p;
  };

  async function commit() {
    const after = snapshot(S.E);
    const d = diff(S.snap, after);
    if (!Object.keys(d).length) return false;
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await persist(c, d, S.E);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK').catch(() => {});
      await boot(); // память возвращается к тому, что в базе
      throw e;
    } finally {
      c.release();
    }
    S.snap = snapshot(S.E);
    S.full = null;
    S.version += 1;
    const payload = `event: change\ndata: {"v":${S.version}}\n\n`;
    for (const r of [...sse]) {
      try {
        r.write(payload);
      } catch {
        sse.delete(r);
      }
    }
    return true;
  }

  /* ---------- аудит ---------- */
  async function audit(u, action, target, details, result = 'ok', source = 'ui', ip = '') {
    try {
      await pool.query(
        `INSERT INTO audit_log(user_id, login, role, display_name, action, target, details, result, source, ip)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          u?.id || null,
          u?.login || '',
          u?.role || '',
          u?.display_name || '',
          action,
          String(target || '').slice(0, 200),
          JSON.stringify(details || {}),
          result,
          source,
          ip,
        ]
      );
    } catch (e) {
      console.error('audit', e.message);
    }
  }

  function auditArgs(args) {
    const o = {};
    for (const [k, v] of Object.entries(args || {})) {
      if (/b64|photos|file|password|pin/i.test(k)) {
        o[k] = Array.isArray(v) ? `[${v.length}]` : '[скрыто]';
      } else {
        o[k] = typeof v === 'string' ? v.slice(0, 300) : v;
      }
    }
    return o;
  }

  /* ---------- HTTP-помощники ---------- */
  const clientIp = req => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

  function send(req, res, code, body, headers = {}) {
    const isBuf = Buffer.isBuffer(body);
    let data = isBuf ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const h = {
      'Content-Type': isBuf
        ? 'application/octet-stream'
        : typeof body === 'string'
          ? 'text/plain; charset=utf-8'
          : 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    };
    if (
      data.length > 2048 &&
      /gzip/.test(req.headers['accept-encoding'] || '') &&
      !/image|pdf|zip|sheet/.test(h['Content-Type'])
    ) {
      data = zlib.gzipSync(data, { level: 5 });
      h['Content-Encoding'] = 'gzip';
      h.Vary = 'Accept-Encoding';
    }
    h['Content-Length'] = data.length;
    res.writeHead(code, h);
    res.end(data);
  }

  const ok = (req, res, body) => send(req, res, 200, body);
  const fail = (req, res, code, msg) => send(req, res, code, { ok: false, msg });

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let n = 0;
      const chunks = [];
      req.on('data', c => {
        n += c.length;
        if (n > MAX_BODY) {
          reject(Object.assign(new Error('Слишком большой запрос'), { code: 413 }));
          req.destroy();
        } else {
          chunks.push(c);
        }
      });
      req.on('end', () => {
        try {
          if (!chunks.length) return resolve({});
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return reject(Object.assign(new Error('Ожидается JSON-объект'), { code: 400 }));
          }
          resolve(parsed);
        } catch {
          reject(Object.assign(new Error('Неверный JSON'), { code: 400 }));
        }
      });
      req.on('error', reject);
    });
  }

  const cookies = req =>
    Object.fromEntries(
      (req.headers.cookie || '')
        .split(';')
        .map(s => s.trim().split('='))
        .filter(x => x[0])
        .map(([k, ...v]) => {
          try {
            return [k, decodeURIComponent(v.join('='))];
          } catch {
            return [k, v.join('=')];
          }
        })
    );

  const sessionCookie = (token, maxAge) =>
    `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${process.env.HTTPS === '1' ? '; Secure' : ''}`;

  async function currentUser(req) {
    const t = cookies(req).sid;
    if (!t) return null;
    const r = await pool.query(
      `SELECT u.id, u.login, u.role, u.person_id, u.display_name, u.must_change
         FROM user_session s JOIN app_user u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now() AND u.is_active`,
      [auth.tokenHash(t)]
    );
    return r.rows[0] || null;
  }

  async function startSession(req, res, u, extra = {}) {
    const token = auth.newToken();
    await pool.query(
      `INSERT INTO user_session(token_hash, user_id, expires_at, ip, user_agent)
       VALUES ($1, $2, now() + ($3 || ' hours')::interval, $4, $5)`,
      [
        auth.tokenHash(token),
        u.id,
        String(SESSION_H),
        clientIp(req),
        String(req.headers['user-agent'] || '').slice(0, 200),
      ]
    );
    await pool.query(
      'UPDATE app_user SET failed_count = 0, locked_until = NULL, last_login = now() WHERE id = $1',
      [u.id]
    );
    send(
      req,
      res,
      200,
      { ok: true, role: u.role, must_change: u.must_change, ...extra },
      { 'Set-Cookie': sessionCookie(token, SESSION_H * 3600) }
    );
  }

  /* защита от перебора: по IP (с очисткой старых записей) и по учётной записи */
  const ipHits = new Map();
  function ipLimited(ip) {
    const now = Date.now();
    const w = ipHits.get(ip) || [];
    const recent = w.filter(t => now - t < 10 * 60e3);
    recent.push(now);
    ipHits.set(ip, recent);
    if (ipHits.size > 5000) {
      for (const [k, arr] of ipHits.entries()) {
        if (!arr.length || now - arr[arr.length - 1] > 10 * 60e3) ipHits.delete(k);
      }
    }
    return recent.length > 40;
  }

  /* парсинг query-параметров для /api/cleaning и /api/cleaning/export.xlsx */
  function parseCleaningQuery(q) {
    const dateRaw = String(q.get('date') || '').trim();
    if (dateRaw && !isValidIsoDate(dateRaw)) {
      return { err: 'Неверная дата (формат ГГГГ-ММ-ДД)' };
    }
    const daysRaw = q.get('days');
    const days = daysRaw ? Math.round(+daysRaw) : 1;
    if (!Number.isFinite(days) || days < 1 || days > 15) {
      return { err: 'Период должен быть от 1 до 15 дней' };
    }
    const camp = String(q.get('camp') || 'all').trim();
    if (!['all', 'П', 'Л'].includes(camp)) {
      return { err: 'Лагерь должен быть all, П или Л' };
    }
    const korpus = String(q.get('korpus') || '')
      .trim()
      .toUpperCase();
    if (korpus && !/^[ПЛ]\d{1,2}$/.test(korpus)) {
      return { err: 'Неверный код корпуса' };
    }
    const scope = String(q.get('scope') || 'all').trim();
    if (!['all', 'now', 'scheduled'].includes(scope)) {
      return { err: 'Параметр scope должен быть all, now или scheduled' };
    }
    const windowStart = String(q.get('window_start') || '').trim();
    if (windowStart && !/^([01]\d|2[0-3]):[0-5]\d$/.test(windowStart)) {
      return { err: 'Время начала окна должно быть в формате ЧЧ:ММ' };
    }
    return {
      params: {
        date: dateRaw || undefined,
        days,
        camp,
        korpus,
        scope,
        windowStart,
      },
    };
  }

  /* ---------- маршруты ---------- */
  const R = { GET: {}, POST: {} };
  const route = (m, p, roles, fn) => {
    R[m][p] = { roles, fn };
  };

  route('GET', '/api/health', null, async (req, res) => {
    const t = Date.now();
    await pool.query('SELECT 1');
    const clock = S.E ? S.E.clockInfo() : null;
    ok(req, res, {
      ok: true,
      status: 'ok',
      db: Date.now() - t + ' мс',
      today: S.E ? S.E.ST.today : null,
      serverTime: clock?.time || null,
      tz: clock?.tz || process.env.TZ,
      version: S.version,
      uptime: Math.round(process.uptime()) + ' с',
    });
  });

  route('GET', '/api/public', null, async (req, res) => {
    const s = S.E.stats();
    ok(req, res, {
      busy: s.busy,
      free: s.free,
      today: S.E.ST.today,
      clock: S.E.clockInfo(),
      demo: DEMO,
      ai: ai.MODE,
      server: true,
    });
  });

  route('POST', '/api/login', null, async (req, res, b) => {
    const ip = clientIp(req);
    if (ipLimited(ip)) {
      return fail(req, res, 429, 'Слишком много попыток входа. Подождите 10 минут');
    }
    const login = String(b.login || '')
      .trim()
      .replace(/^G-/i, 'Г-')
      .replace(/^г-/, 'Г-');
    const pw = String(b.password || '');
    const u = (await pool.query('SELECT * FROM app_user WHERE lower(login) = lower($1)', [login]))
      .rows[0];
    if (!u) {
      await audit(
        { login },
        'auth.login',
        login,
        { reason: 'нет учётной записи' },
        'denied',
        'ui',
        ip
      );
      return fail(
        req,
        res,
        401,
        /^\d+$|^Г-/i.test(login)
          ? 'ПИН-код ещё не выдан. Обратитесь к коменданту'
          : 'Неверный логин или пароль'
      );
    }
    if (!u.is_active) {
      await audit(u, 'auth.login', login, { reason: 'заблокирован' }, 'denied', 'ui', ip);
      return fail(req, res, 403, 'Учётная запись заблокирована');
    }
    if (u.locked_until && new Date(u.locked_until) > new Date()) {
      return fail(req, res, 429, 'Слишком много неверных попыток. Попробуйте через 10 минут');
    }
    if (!auth.verifyPassword(pw, u.pass_hash)) {
      const n = u.failed_count + 1;
      await pool.query(
        `UPDATE app_user
            SET failed_count = $2,
                locked_until = CASE WHEN $3 >= 5 THEN now() + interval '10 minutes' ELSE NULL END
          WHERE id = $1`,
        [u.id, n >= 5 ? 0 : n, n]
      );
      await audit(
        u,
        'auth.login',
        login,
        { reason: 'неверный пароль', attempt: n },
        'denied',
        'ui',
        ip
      );
      return fail(
        req,
        res,
        401,
        n >= 5 ? 'Вход заблокирован на 10 минут' : 'Неверный логин или пароль'
      );
    }
    await audit(u, 'auth.login', login, {}, 'ok', 'ui', ip);
    await startSession(req, res, u);
  });

  route('POST', '/api/demo-login', null, async (req, res, b) => {
    if (!DEMO) return fail(req, res, 404, 'Не найдено');
    const [role, id] = String(b.as || '').split('.');
    const u = (
      await pool.query(
        `SELECT * FROM app_user
          WHERE role = $1 AND (person_id = $2 OR login = $2 OR $2 = '') AND is_active
          ORDER BY id LIMIT 1`,
        [role, id || '']
      )
    ).rows[0];
    if (!u) return fail(req, res, 404, 'Нет такой учётной записи');
    await audit(u, 'auth.demo', u.login, {}, 'ok', 'ui', clientIp(req));
    await startSession(req, res, u);
  });

  route('POST', '/api/logout', ROLE_ALL, async (req, res, b, u) => {
    await pool.query('DELETE FROM user_session WHERE token_hash = $1', [
      auth.tokenHash(cookies(req).sid),
    ]);
    await audit(u, 'auth.logout', u.login, {}, 'ok', 'ui', clientIp(req));
    send(req, res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  });

  route('POST', '/api/password', ROLE_ALL, async (req, res, b, u) => {
    const row = (await pool.query('SELECT pass_hash FROM app_user WHERE id = $1', [u.id])).rows[0];
    if (!auth.verifyPassword(String(b.old || ''), row.pass_hash)) {
      await audit(
        u,
        'auth.password',
        u.login,
        { reason: 'неверный текущий пароль' },
        'denied',
        'ui',
        clientIp(req)
      );
      return fail(req, res, 400, 'Текущий пароль неверный');
    }
    const err = auth.checkPasswordStrength(b.new, u.role);
    if (err) return fail(req, res, 400, err);
    await pool.query('UPDATE app_user SET pass_hash = $2, must_change = false WHERE id = $1', [
      u.id,
      auth.hashPassword(b.new),
    ]);
    await pool.query('DELETE FROM user_session WHERE user_id = $1 AND token_hash <> $2', [
      u.id,
      auth.tokenHash(cookies(req).sid),
    ]);
    await audit(u, 'auth.password', u.login, {}, 'ok', 'ui', clientIp(req));
    ok(req, res, { ok: true });
  });

  route('GET', '/api/me', ROLE_ALL, async (req, res, b, u) => ok(req, res, { ok: true, me: u }));

  route('GET', '/api/bootstrap', ROLE_ALL, async (req, res, b, u) => {
    const f = full();
    const v = viewFor(u, f.SRC, f.ST);
    ok(req, res, {
      ok: true,
      me: u,
      src: v.src,
      st: v.st,
      version: S.version,
      demo: DEMO,
      ai: ai.MODE,
      clock: S.E.clockInfo(),
    });
  });

  route('GET', '/api/state', ROLE_ALL, async (req, res, b, u) => {
    const f = full();
    const v = viewFor(u, f.SRC, f.ST);
    ok(req, res, { ok: true, st: v.st, version: S.version, clock: S.E.clockInfo() });
  });

  route('GET', '/api/events', ROLE_ALL, async (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`retry: 3000\nevent: hello\ndata: {"v":${S.version}}\n\n`);
    sse.add(res);
    const ping = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(ping);
        sse.delete(res);
      }
    }, 25e3);
    ping.unref();
    req.on('close', () => {
      clearInterval(ping);
      sse.delete(res);
    });
  });

  /* ---------- уборка комнат и экспорт в Excel (.xlsx) ---------- */
  route('GET', '/api/cleaning', ['kom', 'ruk'], async (req, res, b, u, m, q) => {
    const parsed = parseCleaningQuery(q);
    if (parsed.err) return fail(req, res, 400, parsed.err);
    const schedule = S.E.buildCleaningSchedule(parsed.params);
    ok(req, res, { ok: true, schedule });
  });

  route('GET', '/api/cleaning/export.xlsx', ['kom', 'ruk'], async (req, res, b, u, m, q) => {
    const parsed = parseCleaningQuery(q);
    if (parsed.err) return fail(req, res, 400, parsed.err);
    const schedule = S.E.buildCleaningSchedule(parsed.params);
    const buf = await buildCleaningWorkbook(schedule);
    const campSlug =
      schedule.summary.camp === 'П'
        ? 'Пионерский'
        : schedule.summary.camp === 'Л'
          ? 'Лагерь_2700'
          : 'Все_лагеря';
    const ruName = `Уборка_${campSlug}_${schedule.summary.date}.xlsx`;
    const asciiName = `cleaning_${schedule.summary.date}.xlsx`;
    await audit(
      u,
      'cleaning.export',
      `${schedule.summary.date} ${schedule.summary.camp}`,
      {
        date: schedule.summary.date,
        days: schedule.summary.days,
        camp: schedule.summary.camp,
        korpus: schedule.summary.korpus,
        rooms: schedule.summary.totalRooms,
        urgent: schedule.summary.urgentRooms,
        linen: schedule.summary.totalLinenSets,
      },
      'ok',
      'ui',
      clientIp(req)
    );
    send(req, res, 200, buf, {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(ruName)}`,
    });
  });

  /* ---------- действия пользователей ---------- */
  route('POST', '/api/act', ROLE_ALL, async (req, res, b, u) => {
    const name = String(b.name || '');
    const args = b.args && typeof b.args === 'object' && !Array.isArray(b.args) ? b.args : {};
    const source = b.source === 'ai' ? 'ai' : 'ui';
    const ip = clientIp(req);
    const A = ACTIONS[name];
    if (!A) return fail(req, res, 404, 'Неизвестное действие');
    if (!A.roles.includes(u.role)) {
      await audit(u, 'act.' + name, '', auditArgs(args), 'denied', source, ip);
      return fail(req, res, 403, 'Недостаточно прав для этого действия');
    }
    try {
      const result = await serial(async () => {
        let r;
        try {
          r = await A.run(S.E, u, args);
        } catch (e) {
          if (e.denied) return { ok: false, msg: e.message, denied: true };
          await boot();
          throw e;
        }
        if (r && r.ok === false) {
          if (Object.keys(diff(S.snap, snapshot(S.E))).length) await boot();
          return r;
        }
        await commit();
        return r || { ok: true };
      });
      let target = '';
      try {
        target = A.target ? A.target(args) : '';
      } catch {
        target = '';
      }
      if (!A.quiet || result.ok === false) {
        await audit(
          u,
          'act.' + name,
          target,
          { ...auditArgs(args), ...(result.ok === false ? { error: result.msg } : {}) },
          result.ok === false ? 'denied' : 'ok',
          source,
          ip
        );
      }
      const f = full();
      const v = viewFor(u, f.SRC, f.ST);
      ok(req, res, { ...result, st: v.st, version: S.version, clock: S.E.clockInfo() });
    } catch (e) {
      const msg =
        e.code === 'P0001' || e.code === '23505' || e.code === '23514' || e.code === '23503'
          ? 'База отклонила изменение: ' + e.message
          : 'Ошибка сервера, изменения не сохранены';
      console.error('act', name, e);
      await audit(
        u,
        'act.' + name,
        '',
        { ...auditArgs(args), error: e.message },
        'error',
        source,
        ip
      );
      const f = full();
      const v = viewFor(u, f.SRC, f.ST);
      send(req, res, 409, { ok: false, msg, st: v.st, version: S.version, clock: S.E.clockInfo() });
    }
  });

  /* фото заявок */
  route('GET', /^\/api\/photo\/(\d+)$/, ROLE_ALL, async (req, res, b, u, m) => {
    const r = (
      await pool.query(
        'SELECT p.mime, p.data, t.author_id, t.master_id, t.category, t.status FROM ticket_photo p JOIN ticket t ON t.id = p.ticket_id WHERE p.id = $1',
        [+m[1]]
      )
    ).rows[0];
    if (!r) return fail(req, res, 404, 'Нет фото');
    const allowed =
      u.role === 'kom' ||
      u.role === 'ruk' ||
      r.author_id === u.person_id ||
      (u.role === 'mas' && (r.master_id === u.person_id || r.status === 'new'));
    if (!allowed) return fail(req, res, 403, 'Нет доступа');
    send(req, res, 200, r.data, {
      'Content-Type': r.mime,
      'Cache-Control': 'private, max-age=86400',
    });
  });

  /* ---------- документы сотрудника ---------- */
  route('GET', '/api/docs', ['kom', 'ruk', 'vah'], async (req, res, b, u, m, q) => {
    const tab = u.role === 'vah' ? u.person_id : String(q.get('tab') || '');
    if (!/^\d{1,8}$/.test(tab)) return fail(req, res, 400, 'Нужен табельный номер');
    const rows = (
      await pool.query(
        `SELECT id, tab, kind, number, issuer, issued, expires, note, file_name, file_mime, octet_length(file_data) AS file_size,
          updated_by, to_char(updated_at, 'YYYY-MM-DD HH24:MI') AS updated_at
           FROM employee_document
          WHERE tab = $1
          ORDER BY array_position($2::text[], kind), id`,
        [tab, DOC_KINDS]
      )
    ).rows;
    if (u.role !== 'vah') await audit(u, 'docs.view', tab, {}, 'ok', 'ui', clientIp(req));
    ok(req, res, { ok: true, docs: rows, today: S.E.ST.today });
  });

  route('GET', /^\/api\/docs\/file\/(\d+)$/, ['kom', 'ruk', 'vah'], async (req, res, b, u, m) => {
    const r = (
      await pool.query(
        'SELECT tab, kind, file_name, file_mime, file_data FROM employee_document WHERE id = $1',
        [+m[1]]
      )
    ).rows[0];
    if (!r || !r.file_data) return fail(req, res, 404, 'Файла нет');
    if (u.role === 'vah' && r.tab !== u.person_id) return fail(req, res, 403, 'Нет доступа');
    await audit(
      u,
      'docs.download',
      r.tab,
      { kind: r.kind, file: r.file_name },
      'ok',
      'ui',
      clientIp(req)
    );
    const fname = safeDownloadName(r.file_name, 'document');
    send(req, res, 200, r.file_data, {
      'Content-Type': r.file_mime,
      'Content-Disposition': `inline; filename="document"; filename*=UTF-8''${encodeURIComponent(fname)}`,
      'Cache-Control': 'private, no-store',
    });
  });

  route('POST', '/api/docs', ['kom'], async (req, res, b, u) => {
    const tab = String(b.tab || '');
    if (
      !/^\d{1,8}$/.test(tab) ||
      !(await pool.query('SELECT 1 FROM employee WHERE tab = $1', [tab])).rowCount
    ) {
      return fail(req, res, 400, 'Сотрудник не найден');
    }
    if (!DOC_KINDS.includes(b.kind)) return fail(req, res, 400, 'Неизвестный вид документа');
    const parseD = v => (v ? (isValidIsoDate(String(v)) ? String(v) : null) : null);
    const issued = parseD(b.issued);
    const expires = parseD(b.expires);
    if ((b.issued && !issued) || (b.expires && !expires)) {
      return fail(req, res, 400, 'Дата в формате ГГГГ-ММ-ДД');
    }
    if (issued && expires && expires < issued) {
      return fail(req, res, 400, 'Срок действия раньше даты выдачи');
    }
    let file = null;
    if (b.file && b.file.b64) {
      const mime = String(b.file.mime || '');
      if (!/^(application\/pdf|image\/(jpeg|png))$/.test(mime)) {
        return fail(req, res, 400, 'Файл: PDF, JPEG или PNG');
      }
      const data = Buffer.from(String(b.file.b64), 'base64');
      if (data.length > 6e6) return fail(req, res, 400, 'Файл больше 6 МБ');
      file = { name: String(b.file.name || 'document').slice(0, 120), mime, data };
    }
    const vals = [
      tab,
      b.kind,
      String(b.number || '').slice(0, 60),
      String(b.issuer || '').slice(0, 120),
      issued,
      expires,
      String(b.note || '').slice(0, 300),
      u.display_name,
    ];
    let id = +b.id || 0;
    if (id) {
      const r = await pool.query(
        `UPDATE employee_document
            SET tab = $1, kind = $2, number = $3, issuer = $4, issued = $5, expires = $6, note = $7, updated_by = $8, updated_at = now()
          WHERE id = $9 AND tab = $1`,
        [...vals, id]
      );
      if (!r.rowCount) return fail(req, res, 404, 'Документ не найден');
    } else {
      id = (
        await pool.query(
          `INSERT INTO employee_document(tab, kind, number, issuer, issued, expires, note, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          vals
        )
      ).rows[0].id;
    }
    if (file) {
      await pool.query(
        'UPDATE employee_document SET file_name = $2, file_mime = $3, file_data = $4 WHERE id = $1',
        [id, file.name, file.mime, file.data]
      );
    }
    await audit(
      u,
      b.id ? 'docs.update' : 'docs.create',
      tab,
      { kind: b.kind, number: vals[2], expires, file: file ? file.name : undefined },
      'ok',
      'ui',
      clientIp(req)
    );
    ok(req, res, { ok: true, id });
  });

  route('POST', '/api/docs/delete', ['kom'], async (req, res, b, u) => {
    const r = (
      await pool.query('DELETE FROM employee_document WHERE id = $1 RETURNING tab, kind, number', [
        +b.id || 0,
      ])
    ).rows[0];
    if (!r) return fail(req, res, 404, 'Документ не найден');
    await audit(
      u,
      'docs.delete',
      r.tab,
      { kind: r.kind, number: r.number },
      'ok',
      'ui',
      clientIp(req)
    );
    ok(req, res, { ok: true });
  });

  route('GET', '/api/docs/alerts', ['kom', 'ruk'], async (req, res, b, u, m, q) => {
    const today = S.E.ST.today;
    const onlyIn = q.get('in') === '1' ? 'AND s.bed_id IS NOT NULL' : '';
    const rows = (
      await pool.query(
        `SELECT d.id, d.tab, e.full_name, d.kind, d.number, d.expires, (d.expires - $1::date) AS days, s.bed_id
           FROM employee_document d JOIN employee e ON e.tab = d.tab LEFT JOIN stay s ON s.employee_tab = d.tab
          WHERE d.expires IS NOT NULL AND d.expires <= $1::date + 30 ${onlyIn}
          ORDER BY (s.bed_id IS NULL), d.expires LIMIT 500`,
        [today]
      )
    ).rows;
    const sum = (
      await pool.query(
        `SELECT d.kind,
           count(*) FILTER (WHERE d.expires < $1::date) AS expired,
           count(*) FILTER (WHERE d.expires >= $1::date AND d.expires <= $1::date + 30) AS soon
           FROM employee_document d LEFT JOIN stay s ON s.employee_tab = d.tab
          WHERE d.expires IS NOT NULL ${onlyIn}
          GROUP BY d.kind`,
        [today]
      )
    ).rows;
    ok(req, res, { ok: true, today, rows, sum });
  });

  /* ---------- учётные записи ---------- */
  route('POST', '/api/pin', ['kom'], async (req, res, b, u) => {
    const kind = b.kind === 'gst' ? 'gst' : 'vah';
    const id = String(b.id || '');
    const person =
      kind === 'vah'
        ? (await pool.query('SELECT tab AS id, full_name FROM employee WHERE tab = $1', [id]))
            .rows[0]
        : (await pool.query('SELECT id, full_name FROM guest WHERE id = $1', [id])).rows[0];
    if (!person)
      return fail(req, res, 404, kind === 'vah' ? 'Сотрудник не найден' : 'Бронь не найдена');
    const pin = auth.genPin();
    await pool.query(
      `INSERT INTO app_user(login, role, person_id, display_name, pass_hash) VALUES ($1, $2, $1, $3, $4)
       ON CONFLICT (login) DO UPDATE SET pass_hash = EXCLUDED.pass_hash, is_active = true, failed_count = 0, locked_until = NULL`,
      [person.id, kind, person.full_name, auth.hashPassword(pin)]
    );
    await pool.query(
      'DELETE FROM user_session WHERE user_id = (SELECT id FROM app_user WHERE login = $1)',
      [person.id]
    );
    await audit(u, 'users.pin', person.id, { name: person.full_name }, 'ok', 'ui', clientIp(req));
    ok(req, res, { ok: true, login: person.id, pin, name: person.full_name });
  });

  route('GET', '/api/users', ['ruk'], async (req, res) => {
    const rows = (
      await pool.query(
        `SELECT u.id, u.login, u.role, u.person_id, u.display_name, u.is_active, u.failed_count, u.must_change,
          to_char(u.last_login, 'YYYY-MM-DD HH24:MI') AS last_login, u.locked_until > now() AS locked,
          (SELECT count(*) FROM user_session s WHERE s.user_id = u.id AND s.expires_at > now()) AS sessions
           FROM app_user u
          ORDER BY array_position(ARRAY['ruk','kom','ins','mas','vah','gst'], u.role), u.display_name`
      )
    ).rows;
    ok(req, res, { ok: true, users: rows });
  });

  route('POST', '/api/users/reset', ['ruk'], async (req, res, b, u) => {
    const t = (await pool.query('SELECT * FROM app_user WHERE id = $1', [+b.id || 0])).rows[0];
    if (!t) return fail(req, res, 404, 'Нет такой учётной записи');
    const secret = t.role === 'vah' || t.role === 'gst' ? auth.genPin() : auth.genPassword();
    await pool.query(
      'UPDATE app_user SET pass_hash = $2, must_change = $3, failed_count = 0, locked_until = NULL WHERE id = $1',
      [t.id, auth.hashPassword(secret), !(t.role === 'vah' || t.role === 'gst')]
    );
    await pool.query('DELETE FROM user_session WHERE user_id = $1', [t.id]);
    await audit(u, 'users.reset', t.login, { role: t.role }, 'ok', 'ui', clientIp(req));
    ok(req, res, { ok: true, login: t.login, secret });
  });

  route('POST', '/api/users/active', ['ruk'], async (req, res, b, u) => {
    const t = (await pool.query('SELECT * FROM app_user WHERE id = $1', [+b.id || 0])).rows[0];
    if (!t) return fail(req, res, 404, 'Нет такой учётной записи');
    if (t.id === u.id) return fail(req, res, 400, 'Нельзя заблокировать себя');
    await pool.query('UPDATE app_user SET is_active = $2 WHERE id = $1', [t.id, !!b.active]);
    if (!b.active) await pool.query('DELETE FROM user_session WHERE user_id = $1', [t.id]);
    await audit(
      u,
      b.active ? 'users.unblock' : 'users.block',
      t.login,
      {},
      'ok',
      'ui',
      clientIp(req)
    );
    ok(req, res, { ok: true });
  });

  /* ---------- аудит для руководителя ---------- */
  function auditWhere(q) {
    const w = [];
    const p = [];
    const add = (sql, v) => {
      p.push(v);
      w.push(sql.replace('?', '$' + p.length));
    };
    if (q.get('role')) add('role = ?', q.get('role'));
    if (q.get('result')) add('result = ?', q.get('result'));
    if (q.get('source')) add('source = ?', q.get('source'));
    if (q.get('action')) add('action LIKE ?', q.get('action') + '%');
    if (q.get('from')) {
      const d = q.get('from');
      if (!isValidIsoDate(d)) return { err: 'Неверная дата «с» (формат ГГГГ-ММ-ДД)' };
      add('at >= ?::date', d);
    }
    if (q.get('to')) {
      const d = q.get('to');
      if (!isValidIsoDate(d)) return { err: 'Неверная дата «по» (формат ГГГГ-ММ-ДД)' };
      add('at < ?::date + 1', d);
    }
    if (q.get('q')) {
      add(
        "(login || ' ' || display_name || ' ' || target || ' ' || details::text) ILIKE ?",
        '%' + q.get('q') + '%'
      );
    }
    return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', p };
  }

  route('GET', '/api/audit', ['ruk'], async (req, res, b, u, m, q) => {
    const aw = auditWhere(q);
    if (aw.err) return fail(req, res, 400, aw.err);
    const { where, p } = aw;
    const limit = Math.max(1, Math.min(200, Math.floor(+q.get('limit') || 50)));
    const offset = Math.max(0, Math.floor(+q.get('offset') || 0));
    const limIdx = p.length + 1;
    const offIdx = p.length + 2;
    const rows = (
      await pool.query(
        `SELECT id, to_char(at, 'YYYY-MM-DD HH24:MI:SS') AS at, login, role, display_name, action, target, details, result, source, ip
           FROM audit_log ${where} ORDER BY id DESC LIMIT $${limIdx} OFFSET $${offIdx}`,
        [...p, limit, offset]
      )
    ).rows;
    const total = +(await pool.query(`SELECT count(*) FROM audit_log ${where}`, p)).rows[0].count;
    const stats = (
      await pool.query(
        `SELECT count(*) FILTER (WHERE at > now() - interval '24 hours') AS day,
          count(*) FILTER (WHERE result = 'denied' AND at > now() - interval '24 hours') AS denied,
          count(*) FILTER (WHERE action = 'auth.login' AND result = 'denied' AND at > now() - interval '24 hours') AS bad_logins,
          count(*) FILTER (WHERE source = 'ai') AS ai,
          count(DISTINCT user_id) FILTER (WHERE at > now() - interval '24 hours') AS users
         FROM audit_log`
      )
    ).rows[0];
    ok(req, res, { ok: true, rows, total, stats });
  });

  route('GET', '/api/audit.csv', ['ruk'], async (req, res, b, u, m, q) => {
    const aw = auditWhere(q);
    if (aw.err) return fail(req, res, 400, aw.err);
    const { where, p } = aw;
    const rows = (
      await pool.query(
        `SELECT to_char(at, 'YYYY-MM-DD HH24:MI:SS') AS at, login, role, display_name, action, target, result, source, ip, details
           FROM audit_log ${where} ORDER BY id DESC LIMIT 50000`,
        p
      )
    ).rows;
    const header = 'Время;Логин;Роль;Имя;Действие;Объект;Результат;Источник;IP;Подробности';
    const csv =
      '\uFEFF' +
      [
        header,
        ...rows.map(r =>
          [
            r.at,
            r.login,
            r.role,
            r.display_name,
            r.action,
            r.target,
            r.result,
            r.source,
            r.ip,
            JSON.stringify(r.details),
          ]
            .map(safeCsvCell)
            .join(';')
        ),
      ].join('\r\n');
    await audit(u, 'audit.export', '', { rows: rows.length }, 'ok', 'ui', clientIp(req));
    send(req, res, 200, Buffer.from(csv), {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="audit-${S.E.ST.today}.csv"`,
    });
  });

  /* ---------- ИИ-помощник ---------- */
  route('GET', '/api/ai/history', ['kom', 'ruk'], async (req, res, b, u) => {
    const rows = (
      await pool.query(
        'SELECT role, body FROM ai_message WHERE user_id = $1 ORDER BY id DESC LIMIT 40',
        [u.id]
      )
    ).rows.reverse();
    ok(req, res, {
      ok: true,
      mode: ai.MODE,
      messages: rows.map(r => ({ role: r.role, ...r.body })),
    });
  });

  route('POST', '/api/ai/clear', ['kom', 'ruk'], async (req, res, b, u) => {
    await pool.query('DELETE FROM ai_message WHERE user_id = $1', [u.id]);
    ok(req, res, { ok: true });
  });

  route('POST', '/api/ai', ['kom', 'ruk'], async (req, res, b, u) => {
    const text = String(b.text || '')
      .trim()
      .slice(0, 1000);
    if (!text) return fail(req, res, 400, 'Пустой запрос');
    const hist = (
      await pool.query(
        'SELECT role, body FROM ai_message WHERE user_id = $1 ORDER BY id DESC LIMIT 12',
        [u.id]
      )
    ).rows
      .reverse()
      .map(r => ({ role: r.role, content: r.body.text || '-' }));
    const a = await ai.answer({ text, history: hist, E: S.E, role: u.role });
    await pool.query(
      'INSERT INTO ai_message(user_id, role, body) VALUES ($1, $2, $3), ($1, $4, $5)',
      [
        u.id,
        'user',
        JSON.stringify({ text }),
        'assistant',
        JSON.stringify({ text: a.reply, prop: a.prop, mode: a.mode }),
      ]
    );
    await audit(
      u,
      'ai.ask',
      '',
      { text: text.slice(0, 200), proposals: a.prop.length, mode: a.mode },
      'ok',
      'ai',
      clientIp(req)
    );
    ok(req, res, { ok: true, text: a.reply, prop: a.prop, mode: a.mode });
  });

  /* ---------- статика ---------- */
  async function serveStatic(req, res, pathname) {
    let p;
    try {
      p = decodeURIComponent(pathname);
    } catch {
      return fail(req, res, 400, 'Некорректный адрес');
    }
    if (p === '/' || p === '') p = '/index.html';
    if (p === '/data.js') return fail(req, res, 404, 'Не найдено');
    if (p.startsWith('/samples/')) {
      const u = await currentUser(req);
      if (!u || u.role !== 'kom') return fail(req, res, 403, 'Нет доступа');
    }
    const file = path.normalize(path.join(APP_DIR, p));
    if (!file.startsWith(APP_DIR + path.sep)) return fail(req, res, 403, 'Нет доступа');
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return fail(req, res, 404, 'Не найдено');
      const ext = path.extname(file).toLowerCase();
      const h = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
      };
      if (/\.(js|css|html|svg)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) {
        fs.readFile(file, (e, d) => {
          if (e) return fail(req, res, 500, 'Ошибка');
          const z = zlib.gzipSync(d);
          res.writeHead(200, {
            ...h,
            'Content-Encoding': 'gzip',
            'Content-Length': z.length,
            Vary: 'Accept-Encoding',
          });
          res.end(z);
        });
      } else {
        res.writeHead(200, { ...h, 'Content-Length': st.size });
        const stream = fs.createReadStream(file);
        stream.on('error', () => {
          if (!res.headersSent) fail(req, res, 500, 'Ошибка');
          else res.destroy();
        });
        stream.pipe(res);
      }
    });
  }

  /* ---------- обработчик HTTP ---------- */
  const server = http.createServer(async (req, res) => {
    for (const [k, v] of Object.entries(SEC_HEADERS)) res.setHeader(k, v);
    const url = new URL(req.url, 'http://x');
    try {
      if (!url.pathname.startsWith('/api/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          return fail(req, res, 405, 'Метод не поддерживается');
        }
        return serveStatic(req, res, url.pathname);
      }
      const table = R[req.method];
      if (!table) return fail(req, res, 405, 'Метод не поддерживается');
      let r = table[url.pathname];
      let m = null;
      if (!r) {
        for (const [k, v] of Object.entries(table)) {
          if (k.startsWith('/^')) {
            const re = new RegExp(k.slice(1, k.lastIndexOf('/')));
            m = re.exec(url.pathname);
            if (m) {
              r = v;
              break;
            }
          }
        }
      }
      if (!r) return fail(req, res, 404, 'Не найдено');
      if (req.method === 'POST' && req.headers['x-camp'] !== '1') {
        return fail(req, res, 403, 'Запрос отклонён');
      }
      const body = req.method === 'POST' ? await readBody(req) : {};
      let u = null;
      if (r.roles) {
        u = await currentUser(req);
        if (!u) return fail(req, res, 401, 'Нужно войти');
        if (!r.roles.includes(u.role)) {
          await audit(u, 'http.denied', url.pathname, {}, 'denied', 'ui', clientIp(req));
          return fail(req, res, 403, 'Недостаточно прав');
        }
      }
      await r.fn(req, res, body, u, m, url.searchParams);
    } catch (e) {
      if (e.code === 413 || e.code === 400) return fail(req, res, e.code, e.message);
      console.error(req.method, req.url, e);
      if (!res.headersSent) fail(req, res, 500, 'Ошибка сервера');
    }
  });

  const cleanupTimer = setInterval(
    () => pool.query('DELETE FROM user_session WHERE expires_at < now()').catch(() => {}),
    3600e3
  );
  cleanupTimer.unref();

  async function close() {
    clearInterval(cleanupTimer);
    for (const r of [...sse]) {
      try {
        r.end();
      } catch {
        // ignore
      }
    }
    sse.clear();
    await new Promise(resolve => server.close(resolve));
    await pool.end();
  }

  return { server, pool, S, boot, audit, close };
}

async function main() {
  const PORT = +process.env.PORT || 8080;
  const HOST = process.env.HOST || '0.0.0.0';
  const DEMO = process.env.DEMO === '1';
  const DB_URL = process.env.DATABASE_URL || 'postgresql:///jeruy_camp';

  try {
    if (process.env.AUTO_INIT !== '0') {
      await initSchemaAndSeed(DB_URL, { reset: false, writeDemoFile: true, silent: false });
    } else {
      await waitForConnection(DB_URL, { retries: 30, delayMs: 1000, silent: false });
    }
  } catch (e) {
    console.error('Нет связи с базой:', e.message);
    process.exit(1);
  }

  const app = createApp({ databaseUrl: DB_URL, demo: DEMO });
  try {
    await app.boot();
  } catch (e) {
    console.error('Ошибка загрузки состояния:', e.message);
    process.exit(1);
  }

  await app.pool.query('DELETE FROM user_session WHERE expires_at < now()');
  await app.audit(
    null,
    'system.start',
    '',
    { demo: DEMO, ai: ai.MODE, port: PORT },
    'ok',
    'system'
  );

  app.server.listen(PORT, HOST, () => {
    const nets = Object.values(os.networkInterfaces())
      .flat()
      .filter(n => n && n.family === 'IPv4' && !n.internal)
      .map(n => n.address);
    console.log(`Вахтовые лагеря: сервер запущен${DEMO ? ' (демо-режим)' : ''}`);
    console.log(`  на этом компьютере:  http://localhost:${PORT}`);
    nets.forEach(a => console.log(`  в сети лагеря:       http://${a}:${PORT}`));
    console.log(
      `  ИИ-помощник: ${ai.MODE === 'claude' ? 'Claude (нужен интернет)' : 'локальный, без интернета'}`
    );
  });

  const shutdown = () => {
    app.close().finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) {
  main();
}

module.exports = { createApp, safeCsvCell };
