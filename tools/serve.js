// 本地预览服务器：模拟 Cloudflare Pages 的行为
// - 无扩展名路由：/ai-quiz → ai-quiz.html
// - 目录：/ → index.html
// - 未知路径 → 回落 index.html（与线上一致，这点很重要，否则你会以为 404 是 bug）
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'frontend');
const PORT = Number(process.env.PORT || 8787);
const FALLBACK = 'index.html';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function resolveFile(urlPath) {
  let p = decodeURIComponent(urlPath.split('?')[0]);
  if (p === '/') p = '/index.html';
  const abs = path.join(ROOT, p);
  // 防目录穿越
  if (!abs.startsWith(ROOT)) return null;
  if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return abs;
  // 无扩展名 → 补 .html
  if (!path.extname(p) && fs.existsSync(abs + '.html')) return abs + '.html';
  return null;
}

http.createServer((req, res) => {
  const file = resolveFile(req.url);
  if (!file) {
    const fb = path.join(ROOT, FALLBACK);
    if (fs.existsSync(fb)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(fb));
      return;
    }
    res.writeHead(404); res.end('not found'); return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'   // 本地关缓存，改完刷新即生效
  });
  res.end(fs.readFileSync(file));
}).listen(PORT, '127.0.0.1', () => {
  console.log('本地预览: http://127.0.0.1:' + PORT + '/');
  console.log('  /            → index.html');
  console.log('  /ai-quiz     → ai-quiz.html');
  console.log('  /teacher     → teacher.html   … 以此类推');
});
