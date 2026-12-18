// 로그인 확인 도우미. 파일 이름이 _로 시작해서 Vercel이 주소(/api/_auth)로 열지 않아요.
// 비밀번호는 Vercel 환경 변수 APP_PASSWORD 에만 둡니다. 코드와 GitHub에는 넣지 않아요.
const crypto = require('crypto');

const COOKIE = 'cd_auth';
const MAX_AGE = 7 * 24 * 60 * 60; // 7일 동안 로그인 유지

function password() {
  return process.env.APP_PASSWORD || '';
}

// 비밀번호에서 만든 서명값. 비밀번호를 바꾸면 기존 로그인은 모두 풀려요.
function token() {
  return crypto.createHmac('sha256', password()).update('content-dashboard-login-v1').digest('hex');
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readCookie(req, name) {
  const raw = (req.headers && req.headers.cookie) || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}

function isLoggedIn(req) {
  if (!password()) return false; // 비밀번호를 설정하지 않았으면 아무도 못 들어와요
  return same(readCookie(req, COOKIE), token());
}

function checkPassword(input) {
  return !!password() && same(input, password());
}

function loginCookie() {
  return `${COOKIE}=${token()}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; Secure; SameSite=Lax`;
}

function logoutCookie() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

module.exports = { password, isLoggedIn, checkPassword, loginCookie, logoutCookie };
