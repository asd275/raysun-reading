const crypto = require('crypto');
const fs = require('fs');

const CFG = {
  embedBase: 'https://tokenhub.tencentmaas.com/v1',
  embedKey: 'sk-SR9PIAiAdZgi1VL0mirVAjEty2JlaNBEXp7aeNw1gcKRV1Lb',
  embedModel: 'kinfra-text-embedding-4b',
  sid: 'AKIDqV0HMNI1hJp9TCwY0S0Z3OejkaIoKtJX',
  skey: 'QmwueUExhOyMXVHrDctAHQN7f1A6sTqB',
  region: 'ap-guangzhou',
  bucket: 'raysun-tiku-vector-1339311273',
  index: 'raysun-tiku-index',
  host: 'vectors.ap-guangzhou.coslake.com'
};

function cosSign(method, path, headers, queryString, secretId, secretKey, t) {
  const start = Math.floor(t / 1000) - 60, end = start + 3600;
  const signTime = `${start};${end}`;
  const valid = ['cache-control','content-disposition','content-encoding','content-type','content-md5','content-length','expect','expires','host','if-match','if-modified-since','if-none-match','if-unmodified-since','origin','range','transfer-encoding','pic-operations'];
  const hmap = {};
  Object.keys(headers).forEach(k => {
    const lk = k.toLowerCase();
    if (valid.includes(lk) || lk.startsWith('x-cos-') || lk.startsWith('x-ci-')) hmap[encodeURIComponent(lk)] = encodeURIComponent(String(headers[k]).trim());
  });
  const hkeys = Object.keys(hmap).sort();
  const formatStr = `${method.toLowerCase()}\n${path}\n${queryString || ''}\n${hkeys.map(k => `${k}=${hmap[k]}`).join('&')}\n`;
  const sha1 = crypto.createHash('sha1').update(formatStr).digest('hex');
  const strToSign = `sha1\n${signTime}\n${sha1}\n`;
  const signKey = crypto.createHmac('sha1', secretKey).update(signTime).digest('hex');
  const sig = crypto.createHmac('sha1', signKey).update(strToSign).digest('hex');
  return `q-sign-algorithm=sha1&q-ak=${secretId}&q-sign-time=${signTime}&q-key-time=${signTime}&q-header-list=${hkeys.join(';')}&q-url-param-list=${queryString ? queryString.split('&').map(p=>p.split('=')[0]).sort().join(';') : ''}&q-signature=${sig}`;
}

async function callCos(path, body) {
  const bodyStr = JSON.stringify(body);
  const md5 = crypto.createHash('md5').update(bodyStr).digest('base64');
  const headers = {
    Host: CFG.host,
    Date: new Date().toUTCString(),
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(bodyStr),
    'Content-MD5': md5
  };
  headers.Authorization = cosSign('POST', path, headers, '', CFG.sid, CFG.skey, Date.now());
  const res = await fetch(`https://${CFG.host}${path}`, { method: 'POST', headers, body: bodyStr });
  const text = await res.text();
  return { status: res.status, text };
}

async function embed(texts) {
  const res = await fetch(`${CFG.embedBase}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${CFG.embedKey}` },
    body: JSON.stringify({ model: CFG.embedModel, input: texts })
  });
  const j = await res.json();
  if (!j.data) throw new Error('embed 失败: ' + JSON.stringify(j).slice(0, 300));
  return j.data.map(d => d.embedding);
}

(async () => {
  const bank = JSON.parse(fs.readFileSync('C:/dev/raysun/cloudfunctions/practice/tiku-lite.json', 'utf8'));
  const items = Object.values(bank).filter(q => String(q.id).startsWith('src_'));
  console.log('待建向量:', items.length);
  const q = items[0];
  const text = `${q.category} ${q.subcategory} ${q.stem} ${(q.options||[]).join(' ')}`;
  const [vec] = await embed([text]);
  console.log('向量维度:', vec.length, '| 样例:', q.id);

  // 试探 PutVectors 结构
  const body = {
    vectorBucketName: CFG.bucket,
    indexName: CFG.index,
    vectors: [{
      key: q.id,
      data: { float32: vec },
      metadata: { id: q.id, category: q.category, subcategory: q.subcategory, type: q.type }
    }]
  };
  const r = await callCos('/PutVectors', body);
  console.log('PutVectors:', r.status, r.text.slice(0, 400));
})();
