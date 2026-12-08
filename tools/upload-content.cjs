
/* 把本地文件上传到内容桶 raysun-audio 的 content/ 目录
   用法：node tools/upload-content.cjs kp.json [对象名] */
const fs = require('fs');
const path = require('path');
let COS;
try { COS = require('cos-nodejs-sdk-v5'); }
catch (e) { COS = require('C:/dev/costest/node_modules/cos-nodejs-sdk-v5'); }

const SID = process.env.COS_AUDIO_SECRET_ID || 'AKIDqV0HMNI1hJp9TCwY0S0Z3OejkaIoKtJX';
const SKEY = process.env.COS_AUDIO_SECRET_KEY || 'QmwueUExhOyMXVHrDctAHQN7f1A6sTqB';
const BUCKET = process.env.COS_AUDIO_BUCKET || 'raysun-audio-1339311273';
const REGION = process.env.COS_AUDIO_REGION || 'ap-beijing';

const cos = new COS({ SecretId: SID, SecretKey: SKEY });
const local = process.argv[2];
const name = process.argv[3] || path.basename(local);
const Key = 'content/' + name;
const Body = fs.readFileSync(path.join(__dirname, '..', local));

cos.putObject({
  Bucket: BUCKET, Region: REGION, Key, Body,
  ContentType: 'application/json; charset=utf-8',
  CacheControl: 'public, max-age=300',
  ACL: 'public-read'
}, function (err, data) {
  if (err) { console.error('上传失败:', err.message); process.exit(1); }
  console.log('上传成功:', Key, Body.length, 'B', '→ https://' + BUCKET + '.cos.' + REGION + '.myqcloud.com/' + Key);
});
