const COS = require('C:/dev/costest/node_modules/cos-nodejs-sdk-v5');
const fs = require('fs'), path = require('path');
const cos = new COS({ SecretId: 'AKIDqV0HMNI1hJp9TCwY0S0Z3OejkaIoKtJX', SecretKey: 'QmwueUExhOyMXVHrDctAHQN7f1A6sTqB' });
const BUCKET = 'raysun-audio-1339311273', REGION = 'ap-beijing';
const ROOT = 'C:/dev/raysun/incoming/textbook';

const CONCURRENCY = 12;
let done = 0, failed = [], total = 0;

function put(key, body, type, cache) {
  return new Promise((res) => {
    cos.putObject({
      Bucket: BUCKET, Region: REGION, Key: key, Body: body,
      ContentType: type, CacheControl: cache, ACL: 'public-read'
    }, (e) => {
      done++;
      if (e) { failed.push(key + ' :: ' + e.message); }
      if (done % 200 === 0 || done === total) console.log(`进度 ${done}/${total}  失败 ${failed.length}`);
      res();
    });
  });
}

async function run(items) {
  total = items.length; done = 0;
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const it = items[i++];
      await put(it.key, it.body, it.type, it.cache);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
}

(async () => {
  const segDir = path.join(ROOT, 'segments');
  const artDir = path.join(ROOT, 'content', 'articles');
  const segs = fs.readdirSync(segDir).filter(f => f.endsWith('.mp3')).sort();
  const arts = fs.readdirSync(artDir).filter(f => f.endsWith('.json')).sort();
  console.log('待传：音频', segs.length, '文章', arts.length);

  // 1) segments
  await run(segs.map(f => ({
    key: 'segments/' + f,
    body: fs.readFileSync(path.join(segDir, f)),
    type: 'audio/mpeg',
    cache: 'public, max-age=31536000'
  })));
  console.log('音频完成，失败', failed.length);

  // 2) articles
  await run(arts.map(f => ({
    key: 'content/articles/' + f,
    body: fs.readFileSync(path.join(artDir, f)),
    type: 'application/json; charset=utf-8',
    cache: 'public, max-age=300'
  })));
  console.log('文章完成，失败', failed.length);

  // 3) textbook index
  const idx = path.join(ROOT, 'content', 'textbook', 'index.json');
  done = 0; total = 1;
  await put('content/textbook/index.json', fs.readFileSync(idx), 'application/json; charset=utf-8', 'no-cache');
  console.log('index.json 完成');

  // 4) catalog 最后
  done = 0; total = 1;
  await put('content/catalog.json', fs.readFileSync(path.join(ROOT, 'content', 'catalog.json')), 'application/json; charset=utf-8', 'no-cache');
  console.log('catalog 完成');

  if (failed.length) {
    console.log('失败清单（前 20 条）:');
    failed.slice(0, 20).forEach(x => console.log('  ' + x));
    fs.writeFileSync('C:/dev/raysun/incoming/upload_failed.txt', failed.join('\n'));
  } else {
    console.log('全部上传成功');
  }
})();
