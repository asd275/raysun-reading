/* 上传 APK / 版本清单到 COS
   用法：node tools/upload-app.cjs <本地文件> <对象Key> [contentType] */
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
const Key = process.argv[3];
const type = process.argv[4] || 'application/octet-stream';
if (!local || !Key) { console.error('用法: node upload-app.cjs <文件> <Key> [类型]'); process.exit(1); }

const Body = fs.readFileSync(local);
cos.putObject({
  Bucket: BUCKET, Region: REGION, Key, Body,
  ContentType: type,
  CacheControl: Key.endsWith('.apk') ? 'public, max-age=86400' : 'no-cache',
  ACL: 'public-read'
}, function (err) {
  if (err) { console.error('上传失败:', err.message); process.exit(1); }
  console.log('上传成功:', Key, Body.length, 'B → https://' + BUCKET + '.cos.' + REGION + '.myqcloud.com/' + Key);
});
