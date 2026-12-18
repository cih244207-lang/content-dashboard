// Vercel 서버 함수: 팀 공용 비밀번호 로그인
//   GET  /api/login            → 지금 로그인돼 있는지 알려 줘요
//   POST /api/login {password} → 비밀번호가 맞으면 로그인 쿠키를 줘요
//   POST /api/login {logout:true} → 로그아웃
const auth = require('./_auth');

function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body || '{}'); } catch (e) { return {}; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!auth.password()) {
    res.status(200).json({ ok: false, code: 'no_password', error: '아직 비밀번호가 설정되지 않았어요. Vercel 환경 변수 APP_PASSWORD를 넣고 다시 배포해 주세요.' });
    return;
  }
  if (req.method === 'GET') {
    res.status(200).json({ ok: auth.isLoggedIn(req) });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: '지원하지 않는 요청이에요.' });
    return;
  }
  const body = readBody(req);
  if (body.logout) {
    res.setHeader('Set-Cookie', auth.logoutCookie());
    res.status(200).json({ ok: false });
    return;
  }
  if (auth.checkPassword(String(body.password || '').slice(0, 200))) {
    res.setHeader('Set-Cookie', auth.loginCookie());
    res.status(200).json({ ok: true });
    return;
  }
  // 비밀번호를 여러 번 빨리 맞혀 보지 못하게 잠깐 기다렸다가 답해요
  await new Promise((r) => setTimeout(r, 800));
  res.status(401).json({ ok: false, error: '비밀번호가 맞지 않아요.' });
};
