/* ===== Raysun Reading · Service Worker v235 =====
 * 策略（全站本地化根治版）：
 *  - 导航请求（HTML）：stale-while-revalidate——缓存命中即返回（0ms 本地秒开），后台静默更新；
 *    新版本由版本号递增+清旧缓存+页面端 controllerchange 智能刷新（加载初期未交互时自动刷一次）
 *  - 预热（空闲执行）：6 页 HTML；大资源（echarts/SDK/marked/css）已改走国内 TCB 静态托管
 *  - 同源静态资源（含本地化的 marked/css/echarts）：stale-while-revalidate，?v=NN 参与缓存 key
 *    （版本参数一变即缓存失效，彻底告别"部署了还是旧版"）
 *  - API（POST）与其余跨源：放行
 *  - install 只预缓存小文件（图标 + 遮罩 + marked + css）→ 秒装完立即接管
 *  - activate 后【立即串行】预缓存 echarts（1MB 大文件）+ 6 个页面 HTML：一次一个、间隔 1s、不并发抢带宽
 *    ——部署后 1 分钟内全站进入本地缓存，任何页面跳转 = 本地秒开（找回 v44 体验，避开 v45 并发坑）
 * 版本更新时 install 新 SW 并立即接管；旧缓存 activate 清理。
 */
const VERSION = 'v342';
const CACHE = 'raysun-' + VERSION;
const LIBS_CACHE = 'raysun-libs-v1'; // 大库独立缓存：升级不清、永不重复下载
// install 阶段预缓存（全部小文件，~150KB，秒装完）
const CORE_ASSETS = [
  './mask-char.webp',
  './favicon-64.png', './apple-touch-icon.png', './icon-192.png', './icon-512.png',
  './logo-256.png', './logo-topbar.png'
];
// activate 后串行预缓存：大文件 + 6 页（一次一个，不抢带宽）
const WARM_ASSETS = [
  '/', '/login', '/ai-quiz', '/practice', '/teacher', '/admin', '/workbench', '/message'
];
// 大库预热：SDK 是每个页面消息功能必需，闲置时预取一次（opaque 也入缓存）
const OSS_WARM = 'https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/cdn/cloudbase.full.js?v=4';
const CDN_PREFIX = 'https://cdn.jsdelivr.net';
const OSS_PREFIX = 'https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/cdn';

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.allSettled(CORE_ASSETS.map(function (u) {
        return c.add(u).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== LIBS_CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
  // activate 后立即串行预热（不阻塞 activate、不并发抢带宽）
  // 空闲时预热，不抢首屏带宽；无 requestIdleCallback 时延迟 2s 兜底
  if ('requestIdleCallback' in self) { self.requestIdleCallback(function () { warmUp(); }, { timeout: 4000 }); }
  else { setTimeout(function () { warmUp(); }, 2000); }
});

function warmUp() {
  var i = 0;
  var assets = WARM_ASSETS.concat(OSS_WARM ? [OSS_WARM] : []);
  // 并发 2 预热：原来串行 + 1s 间隔，7~8 页要 8 秒；现在约 3~4 秒完成
  var CONCURRENCY = 2;
  var running = 0;
  function pick() {
    if (i >= assets.length) return null;
    return assets[i++];
  }
  function worker() {
    var asset = pick();
    if (!asset) return;
    running++;
    var url = new URL(asset, self.location.origin).href;
    var cacheName = url.indexOf(OSS_PREFIX) === 0 ? LIBS_CACHE : CACHE;
    caches.open(cacheName).then(function (c) {
      return c.match(url).then(function (hit) {
        if (hit) return;
        return fetch(url, { cache: 'no-cache' }).then(function (res) {
          if (res && (res.status === 200 || res.type === 'opaque')) c.put(url, res.clone());
        }).catch(function () {});
      });
    }).then(function () {
      running--;
      setTimeout(worker, 250);
    });
  }
  setTimeout(function () {
    for (var k = 0; k < CONCURRENCY; k++) worker();
  }, 800);
}

function isNavigate(req) { return req.mode === 'navigate'; }
function isSameOrigin(req) {
  try { return new URL(req.url).origin === self.location.origin; } catch (e) { return false; }
}
function isCDN(req) { return req.url.indexOf(CDN_PREFIX) === 0; }
function isOSS(req) { return req.url.indexOf(OSS_PREFIX) === 0; }


function offlineFallback(req) {
  // 导航请求断网兜底：返回内置提示页，绝不白屏卡死
  if (req.mode === 'navigate') {
    return new Response('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Raysun Reading</title><style>body{font-family:-apple-system,sans-serif;background:#f6f9fd;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;color:#4a6a8f;text-align:center}button{margin-top:22px;padding:12px 28px;border:0;border-radius:22px;background:#3b82f6;color:#fff;font-size:15px;cursor:pointer}</style></head><body><h2 style="font-weight:600">网络连接中断</h2><p style="color:#8ea5c4">请检查网络后重试</p><button onclick="location.reload()">重新加载</button></body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  return undefined;
}

function cacheFirstWithRefresh(req, cache) {
  // 命中缓存立即返回（秒开），后台用 no-cache 拿最新版更新缓存；
  // 未命中走网络；网络失败回缓存兜底，绝不让用户拿到失败/空白页
  return cache.match(req).then(function (hit) {
    var network = fetch(req, { cache: 'no-cache' }).then(function (res) {
      // opaque（no-cors 跨域，如 TCB 托管资源）也可缓存；正常 200 同样缓存
      if (res && (res.status === 200 || res.type === 'opaque')) {
        var copy = res.clone();
        cache.put(req, copy);
      }
      return res;
    }).catch(function () { return hit || offlineFallback(req); });
    return hit || network;
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;            // POST(API) 一律放行
  if (isNavigate(req)) {
    // 导航：联网优先（1.2s 超时回退缓存）
    // 之前是缓存优先，导致部署后旧 HTML 一直不更新；改为联网优先后每次打开都是最新版，
    // 只有离线或网络极慢时才用缓存兜底。
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        // 只认网络：绝不回退旧 HTML（旧版页面比慢几百毫秒更糟）
        return fetch(req, { cache: 'no-store' }).then(function (res) {
          try { c.put(req, res.clone()); } catch (err) {}
          return res;
        }).catch(function () {
          return c.match(req).then(function (hit) { return hit || offlineFallback(req); });
        });
      })
    );
    return;
  }
  if (isCDN(req) || isOSS(req)) {
    // 大库（echarts/SDK/marked/css）独立缓存：升级版本不重下
    e.respondWith(
      caches.open(LIBS_CACHE).then(function (c) { return cacheFirstWithRefresh(req, c); })
    );
    return;
  }
  if (isSameOrigin(req)) {
    var _u = req.url.split('?')[0];
    var isHtml = /\.html$/.test(_u) || /\/(practice|login|ai-quiz|teacher|admin|message|workbench)$/.test(_u) || /\/$/.test(_u);
    e.respondWith(
      caches.open(CACHE).then(function (c) {
        if (isHtml) {
          return fetch(req, { cache: 'no-store' }).then(function (res) {
            try { c.put(req, res.clone()); } catch (err) {}
            return res;
          }).catch(function () { return c.match(req); });
        }
        return cacheFirstWithRefresh(req, c);
      })
    );
    return;
  }
  // 其余跨源：直接放行（浏览器默认处理）
});
