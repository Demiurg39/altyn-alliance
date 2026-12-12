'use strict';
/* =====================================================================
   Пароли и ПИН-коды: scrypt с солью. Сессии: случайный токен в
   HttpOnly-cookie, в базе хранится только его SHA-256 хэш.
   ===================================================================== */
const crypto = require('crypto');

const N = 16384;
const R = 8;
const P = 1;
const LEN = 32;

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(String(pw), salt, LEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${h.toString('base64')}`;
}

function verifyPassword(pw, stored) {
  try {
    const [alg, n, r, p, salt, hash] = String(stored).split('$');
    if (alg !== 'scrypt') return false;
    const h = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), LEN, {
      N: +n,
      r: +r,
      p: +p,
    });
    return crypto.timingSafeEqual(h, Buffer.from(hash, 'base64'));
  } catch {
    return false;
  }
}

const newToken = () => crypto.randomBytes(32).toString('base64url');
const tokenHash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

/* Пароль из 12 символов без похожих букв (без modulo bias — через crypto.randomInt) */
function genPassword(len = 12) {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: len }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join('');
}

const genPin = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');

function checkPasswordStrength(pw, role) {
  const s = String(pw || '');
  if (role === 'vah' || role === 'gst') return /^\d{6}$/.test(s) ? '' : 'ПИН-код: 6 цифр';
  if (s.length < 10) return 'Пароль не короче 10 символов';
  if (!/[a-zа-я]/i.test(s) || !/\d/.test(s)) return 'Пароль должен содержать буквы и цифры';
  return '';
}

const TR = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  ө: 'o',
  ү: 'u',
  ң: 'n',
};
const translit = s =>
  String(s)
    .toLowerCase()
    .split('')
    .map(c => TR[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '');

module.exports = {
  hashPassword,
  verifyPassword,
  newToken,
  tokenHash,
  genPassword,
  genPin,
  checkPasswordStrength,
  translit,
};
