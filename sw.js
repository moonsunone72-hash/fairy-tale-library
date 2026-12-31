/* 동화책 공방 · 명작 70권 — 오프라인 실행용 서비스워커 (GitHub Pages 정적 호스팅)
   · 앱 셸(페이지·글꼴·아이콘)은 캐시 우선으로 바로 열리고, 새 버전이 배포되면 지우고 다시 받는다.
   · 구연동화 오디오(MP3)는 첫 방문에 받지 않고 그 책을 열어 들을 때(또는 🔀 연속 듣기가 미리 예열할 때)
     한 권씩 받아 캐시한다. <audio>가 보내는 Range 요청에는 캐시된 파일에서 조각(206)을 잘라 응답한다.
   · 파일을 바꿔 배포할 때는 아래 CACHE 이름의 버전을 올린다. (MP3를 바꿔 배포할 때는 AUDIO_CACHE 버전도 함께 올려 옛 오디오 캐시를 비운다) */
const CACHE = 'fairy-tale-library-v17';
const AUDIO_CACHE = 'fairy-tale-library-v10-audio';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './favicon.svg',
  './icons/icon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './fonts/pretendard-subset.woff2',
  './fonts/hahmlet-subset.woff2',
  './fonts/jua-subset.woff2',
  './fonts/gaegu-regular-subset.woff2',
  './fonts/gaegu-bold-subset.woff2'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k =>
        k.indexOf('fairy-tale-library-') === 0 && k !== CACHE && k !== AUDIO_CACHE
      ).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* MP3: 네트워크 우선, 요청한 책을 통째로 받아 캐시.
   <audio>가 보내는 Range 요청에는 캐시된 파일에서 조각(206)을 잘라 응답한다. */
function isAudio(url) {
  return /\.mp3$/i.test(url.pathname);
}

function rangeResponse(full, buf, rangeHeader) {
  const total = buf.byteLength;
  const m = /^bytes=(\d*)-(\d*)/.exec((rangeHeader || '').trim());
  if (!m) return full.clone();
  let start, end;
  if (m[1] === '' && m[2] === '') return full.clone();
  if (m[1] === '') {
    const n = parseInt(m[2], 10);
    start = Math.max(0, total - n);
    end = total - 1;
  } else {
    start = parseInt(m[1], 10);
    end = m[2] === '' ? total - 1 : Math.min(parseInt(m[2], 10), total - 1);
  }
  if (isNaN(start) || start >= total || end < start) {
    return new Response(null, { status: 416, statusText: 'Range Not Satisfiable', headers: { 'Content-Range': 'bytes */' + total } });
  }
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    statusText: 'Partial Content',
    headers: {
      'Content-Type': full.headers.get('content-type') || 'audio/mpeg',
      'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
      'Content-Length': String(end - start + 1),
      'Accept-Ranges': 'bytes'
    }
  });
}

async function serveAudio(req) {
  const cache = await caches.open(AUDIO_CACHE);
  const url = new URL(req.url);
  const key = url.origin + url.pathname;
  let full = await cache.match(key);
  if (!full) {
    try {
      /* Range 요청이어도 통째로 받아 캐시에 넣은 뒤 조각을 돌려준다 — 다음 트랙 예열도 여기서 캐시된다 */
      const res = await fetch(key, { cache: 'no-cache' });
      if (!res || !res.ok || res.status !== 200) return res || Response.error();
      await cache.put(key, res.clone());
      full = res;
    } catch (err) {
      return Response.error();
    }
  }
  const range = req.headers.get('range');
  if (!range) return full.clone();
  const buf = await full.arrayBuffer();
  return rangeResponse(full, buf, range);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isAudio(url)) {
    e.respondWith(serveAudio(req));
    return;
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      if (hit) return hit;
      return fetch(req).then(res => {
        if (res && res.ok && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});
