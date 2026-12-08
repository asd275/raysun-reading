// 把 frontend/ 同步到 COS 静态网站（备案域名接入 CDN 后即成为国内正式入口）
// 用法：node tools/mirror-cos.cjs
// 密钥来源：C:\dev\raysun-secrets\cloud-env-*.json 里的 COS_VECTORS_SECRET_ID / KEY
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..', 'frontend');
const SECRETS_DIR = 'C:/dev/raysun-secrets';
const BUCKET = process.env.COS_SITE_BUCKET || 'raysun-site-1339311273';
const REGION = process.env.COS_SITE_REGION || 'ap-beijing';

function loadSecrets() {
  if (process.env.COS_SITE_SECRET_ID && process.env.COS_SITE_SECRET_KEY) {
    return { id: process.env.COS_SITE_SECRET_ID, key: process.env.COS_SITE_SECRET_KEY };
  }
  const files = fs.readdirSync(SECRETS_DIR).filter(f => /^cloud-env-.*\.json$/.test(f)).sort();
  if (!files.length) throw new Error('未找到密钥文件：' + SECRETS_DIR);
  const env = JSON.parse(fs.readFileSync(path.join(SECRETS_DIR, files[files.length - 1]), 'utf8'));
  const pick = (k) => (env.search && env.search[k]) || (env.generate && env.generate[k]);
  const id = pick('COS_VECTORS_SECRET_ID');
  const key = pick('COS_VECTORS_SECRET_KEY');
  if (!id || !key) throw new Error('密钥文件里没有 COS_VECTORS_SECRET_ID / KEY');
  return { id, key };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf'
};
const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.txt']);
const PAGES = ['login', 'ai-quiz', 'practice', 'teacher', 'admin', 'message', 'workbench'];
const SKIP = new Set(['_headers']);

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const rel = path.relative(ROOT, full).split(path.sep).join('/');
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (!SKIP.has(name)) out.push(rel);
  }
  return out;
}

async function main() {
  let COS;
  try { COS = require('cos-nodejs-sdk-v5'); }
  catch (e) {
    // 回退到之前安装的位置
    COS = require('C:/dev/costest/node_modules/cos-nodejs-sdk-v5');
  }
  const { id, key } = loadSecrets();
  const cos = new COS({ SecretId: id, SecretKey: key });
  const call = (m, p) => new Promise((res, rej) => cos[m](p, (e, d) => (e ? rej(e) : res(d))));

  const files = walk(ROOT, []);
  let ok = 0, failed = [];

  async function put(keyName, buf, contentType, isText) {
    const p = {
      Bucket: BUCKET, Region: REGION, Key: keyName,
      Body: isText ? zlib.gzipSync(buf, { level: 9 }) : buf,
      ACL: 'public-read',
      ContentType: contentType,
      ContentDisposition: 'inline',
      CacheControl: keyName.endsWith('.html') || !path.extname(keyName) ? 'no-cache' : 'public, max-age=604800'
    };
    if (isText) p.ContentEncoding = 'gzip';
    await call('putObject', p);
  }

  // 1) 页面：同时写 login 和 login.html
  for (const page of PAGES) {
    const src = path.join(ROOT, page + '.html');
    if (!fs.existsSync(src)) continue;
    const buf = fs.readFileSync(src);
    try {
      await put(page, buf, MIME['.html'], true);
      await put(page + '.html', buf, MIME['.html'], true);
      ok += 2;
    } catch (e) { failed.push(page + ': ' + (e.code || e.message)); }
  }
  // 2) 首页
  const idx = path.join(ROOT, 'index.html');
  if (fs.existsSync(idx)) {
    try { await put('index.html', fs.readFileSync(idx), MIME['.html'], true); ok++; }
    catch (e) { failed.push('index.html: ' + (e.code || e.message)); }
  }
  // 3) 其余静态资源
  for (const rel of files) {
    if (rel.endsWith('.html') || PAGES.includes(rel) || rel === 'index.html') continue;
    const ext = path.extname(rel).toLowerCase();
    const isText = TEXT_EXT.has(ext);
    try {
      await put(rel, fs.readFileSync(path.join(ROOT, rel)), MIME[ext] || 'application/octet-stream', isText);
      ok++;
    } catch (e) { failed.push(rel + ': ' + (e.code || e.message)); }
  }

  console.log('桶: ' + BUCKET + ' (' + REGION + ')');
  console.log('成功写入: ' + ok + ' 个对象');
  if (failed.length) {
    console.log('失败: ' + failed.length);
    failed.slice(0, 8).forEach(f => console.log('  ✗ ' + f));
    process.exitCode = 1;
  } else {
    console.log('全部成功 ✓');
  }
  console.log('注：COS 默认域名对 HTML 强制下载，绑定备案域名 + CDN 后自动恢复正常网页返回。');
}

main().catch(e => { console.error('同步失败:', e.message); process.exit(1); });
