// Vercel 서버 함수: 유튜브 Data API v3를 대신 불러 줍니다.
// API 키는 Vercel 환경 변수 YOUTUBE_API_KEY 에만 둡니다. 화면 코드에는 절대 넣지 않아요.
//
//   /api/youtube?mode=channel&handle=@thefncofficial&max=300
//   /api/youtube?mode=search&q=검색어&days=7
//
// 사용량(하루 무료 10,000): 채널 찾기 1, 영상 목록 50개당 1, 통계 50개당 1, 검색 1회 100.

// 로그인한 사람만 쓸 수 있어요 (api/_auth.js).
const auth = require('./_auth');
const API = 'https://www.googleapis.com/youtube/v3/';

async function yt(path, params, key) {
  const url = new URL(API + path);
  Object.entries({ ...params, key }).forEach(([k, v]) => url.searchParams.set(k, v));
  const r = await fetch(url);
  const body = await r.json();
  if (!r.ok) {
    const reason = body && body.error && body.error.errors && body.error.errors[0] && body.error.errors[0].reason;
    const err = new Error((body && body.error && body.error.message) || ('YouTube API ' + r.status));
    err.status = r.status;
    err.reason = reason || '';
    throw err;
  }
  return body;
}

function toSeconds(iso) {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  if (!m) return 0;
  return (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0);
}

function num(v) {
  return v === undefined || v === null ? null : Number(v);
}

async function videoDetails(ids, key) {
  const out = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const data = await yt('videos', { part: 'snippet,statistics,contentDetails', id: chunk.join(','), maxResults: 50 }, key);
    for (const v of data.items || []) {
      const s = v.statistics || {};
      const thumbs = (v.snippet && v.snippet.thumbnails) || {};
      out.push({
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        channelId: v.snippet.channelId,
        channelTitle: v.snippet.channelTitle,
        tags: (v.snippet.tags || []).slice(0, 15),
        seconds: toSeconds(v.contentDetails && v.contentDetails.duration),
        views: num(s.viewCount),
        likes: num(s.likeCount), // 좋아요를 숨긴 영상은 null
        comments: num(s.commentCount), // 댓글을 막은 영상은 null
        thumb: (thumbs.medium || thumbs.default || {}).url || '',
      });
    }
  }
  return out;
}

async function channelVideos(handle, max, key) {
  const h = handle.startsWith('@') ? handle : '@' + handle;
  const ch = await yt('channels', { part: 'snippet,contentDetails', forHandle: h }, key);
  const c = ch.items && ch.items[0];
  if (!c) {
    const e = new Error('채널을 찾지 못했어요: ' + h);
    e.status = 404;
    throw e;
  }
  const uploads = c.contentDetails.relatedPlaylists.uploads;
  const ids = [];
  let pageToken = '';
  do {
    const params = { part: 'contentDetails', playlistId: uploads, maxResults: 50 };
    if (pageToken) params.pageToken = pageToken;
    const page = await yt('playlistItems', params, key);
    for (const it of page.items || []) ids.push(it.contentDetails.videoId);
    pageToken = page.nextPageToken || '';
  } while (pageToken && ids.length < max);
  const videos = await videoDetails(ids.slice(0, max), key);
  return {
    channel: { id: c.id, title: c.snippet.title, handle: h },
    videos,
    units: 1 + Math.ceil(Math.min(ids.length, max) / 50) * 2,
  };
}

async function searchVideos(q, days, key) {
  const after = new Date(Date.now() - days * 86400000).toISOString();
  const data = await yt('search', { part: 'id', q, type: 'video', order: 'relevance', publishedAfter: after, maxResults: 50 }, key);
  const ids = (data.items || []).map((i) => i.id.videoId).filter(Boolean);
  const videos = await videoDetails(ids, key);
  return { q, days, videos, units: 100 + Math.ceil(ids.length / 50) };
}

// 같은 요청을 반복해도 사용량이 늘지 않게 서버 함수 안에 잠시 기억해 둬요.
// (Vercel 공용 캐시는 로그인 안 한 사람에게도 응답을 줄 수 있어서 쓰지 않아요.)
const memo = new Map();
async function cached(id, ms, fn) {
  const hit = memo.get(id);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await fn();
  memo.set(id, { at: Date.now(), value });
  if (memo.size > 100) memo.delete(memo.keys().next().value);
  return value;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!auth.isLoggedIn(req)) {
    res.status(401).json({ error: '로그인이 필요해요.', code: 'login' });
    return;
  }
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'Vercel 환경 변수 YOUTUBE_API_KEY가 없어요. 설정 후 다시 배포해 주세요.', code: 'no_key' });
    return;
  }
  const q = req.query || {};
  try {
    if (q.mode === 'channel') {
      const handle = String(q.handle || '').trim().replace(/^https?:\/\/(www\.)?youtube\.com\//, '').replace(/\/.*$/, '');
      if (!handle) {
        res.status(400).json({ error: '채널 주소(@핸들)를 넣어 주세요.' });
        return;
      }
      const max = Math.min(Math.max(parseInt(q.max, 10) || 300, 50), 500);
      const out = await cached(`ch:${handle.toLowerCase()}:${max}`, 3600e3, () => channelVideos(handle, max, key));
      res.status(200).json(out);
      return;
    }
    if (q.mode === 'search') {
      const text = String(q.q || '').trim().slice(0, 100);
      if (!text) {
        res.status(400).json({ error: '검색어를 넣어 주세요.' });
        return;
      }
      const days = Math.min(Math.max(parseInt(q.days, 10) || 7, 1), 30);
      const out = await cached(`s:${text.toLowerCase()}:${days}`, 86400e3, () => searchVideos(text, days, key));
      res.status(200).json(out);
      return;
    }
    res.status(400).json({ error: 'mode는 channel 또는 search여야 해요.' });
  } catch (e) {
    const quota = e.reason === 'quotaExceeded';
    res.status(quota ? 429 : e.status || 500).json({
      error: quota ? '오늘 유튜브 API 사용량을 다 썼어요. 내일(태평양 시간 자정 이후) 다시 시도해 주세요.' : e.message,
      code: e.reason || 'error',
    });
  }
};
