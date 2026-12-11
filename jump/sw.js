/**
 * Service Worker — ジャンプ計測
 *
 * 1) ホーム画面に置いたあと、電波がない体育館でも開けるようにする
 *    ・ページ本体は「まずネットワーク、ダメならキャッシュ」（直したものがすぐ届くように）
 *    ・AIの部品（MediaPipe・骨格モデル）は大きいので「キャッシュがあればそれを使う」
 * 2) Android の共有シートで「ジャンプ計測」を選ぶと、manifest の share_target に従って
 *    ./share へ動画が POST される。ネットワークには出さず、ここで受け取って Cache に置き、
 *    トップページへ戻す。画面側が Cache から取り出して読み込む（動画は端末の外に出ない）。
 */

const CACHE = 'jump-v1';
const LIBS = 'jump-libs-v1';              // AIの部品
const SHARED = 'jump-shared';             // 共有された動画の一時置き場
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png'];
const LIB_HOSTS = ['cdn.jsdelivr.net', 'storage.googleapis.com'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![CACHE, LIBS, SHARED].includes(k) && k.startsWith('jump')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 共有シートからの動画を受け取る
  if (event.request.method === 'POST' && url.pathname.endsWith('/share')) {
    event.respondWith((async () => {
      try {
        const form = await event.request.formData();
        const file = form.get('video');
        if (file && file.size) {
          const cache = await caches.open(SHARED);
          await cache.put('/__shared__/file', new Response(file, { headers: { 'Content-Type': file.type || 'video/mp4' } }));
          await cache.put('/__shared__/meta', new Response(JSON.stringify({ name: file.name || '', type: file.type || '', size: file.size, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }));
        }
      } catch (err) {
        // 受け取りに失敗してもアプリは開く（画面で動画を選べる）
      }
      return Response.redirect('./?shared=1', 303);
    })());
    return;
  }

  if (event.request.method !== 'GET') return;

  // AIの部品：キャッシュがあればそれを使う
  if (LIB_HOSTS.includes(url.hostname)) {
    event.respondWith((async () => {
      const cache = await caches.open(LIBS);
      const hit = await cache.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) cache.put(event.request, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }

  // ページ本体：まずネットワーク、ダメならキャッシュ
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {}); }
          return res;
        })
        .catch(() => caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html')))
    );
  }
});
