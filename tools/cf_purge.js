// 部署后清理 Cloudflare 边缘缓存（需要 Zone.Cache Purge 权限的 Token）
const fs = require('fs');
const https = require('https');
const path = require('path');

const TOKEN = process.env.CF_TOKEN || (() => {
  try { return fs.readFileSync(path.join(__dirname, '..', '.cf_token'), 'utf8').trim(); } catch (e) { return ''; }
})();
if (!TOKEN) { console.log('缺 CF_TOKEN（或 .cf_token 文件）'); process.exit(1); }

const ZONE = 'c1d4ddc3b7653f081dd484a67dcd1bec';   // raysun.asia

function api(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = https.request({
      host: 'api.cloudflare.com', path: '/client/v4' + p, method,
      headers: Object.assign({ Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
        data ? { 'Content-Length': Buffer.byteLength(data) } : {})
    }, res => {
      let b = ''; res.on('data', d => b += d);
      res.on('end', () => { let j; try { j = JSON.parse(b); } catch { j = b.slice(0, 200); } resolve({ status: res.statusCode, body: j }); });
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}

(async () => {
  const r = await api('POST', '/zones/' + ZONE + '/purge_cache', { purge_everything: true });
  if (r.status === 200 && r.body.success) console.log('✔ 边缘缓存已清空');
  else { console.log('✖ 清缓存失败:', r.status, JSON.stringify(r.body && r.body.errors || '').slice(0, 200)); process.exit(1); }
})();
