// 云函数：search - 题目向量检索（COS 向量桶版）
// 依赖：wx-server-sdk, axios, crypto
// 流程：用户问题 → embedding 向量化 → COS 向量桶 QueryVectors 检索 → 返回相关题目
// 向量桶：raysun-tiku-vector-1339311273（广州 ap-guangzhou）
// 索引：raysun-tiku-index（float32，2560 维，cosine 距离；embedding=TokenHub kinfra-text-embedding-4b）
// 题目映射：本地打包 tiku-lite.json（id → 完整题目）

const cloud = require('wx-server-sdk');
const axios = require('axios');
const crypto = require('crypto');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

// 题目映射（构建时注入，id → 题目完整信息）
const TIKU = require('./tiku-lite.json');

// 配置（全部走环境变量，生产环境由 TCB 控制台配置）
const CONFIG = {
  // embedding（OpenAI 兼容 /embeddings，可插拔：百炼/智谱/TokenHub/混元均可）
  embedApiBase: process.env.EMBED_API_BASE || '',
  embedApiKey: process.env.EMBED_API_KEY || '',
  embedModel: process.env.EMBED_MODEL || 'text-embedding-v3',
  // COS 向量桶
  cosSecretId: process.env.COS_VECTORS_SECRET_ID || '',
  cosSecretKey: process.env.COS_VECTORS_SECRET_KEY || '',
  cosRegion: process.env.COS_VECTORS_REGION || 'ap-guangzhou',
  vectorBucket: process.env.COS_VECTORS_BUCKET || 'raysun-tiku-vector-1339311273',
  vectorIndex: process.env.COS_VECTORS_INDEX || 'raysun-tiku-index',
  topK: 5
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

function httpify(result, event) {
  if (event && event.httpMethod) {
    const statusCode = (result && result.code >= 400) ? result.code : 200;
    return {
      statusCode,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

// 可选的元数据过滤（支持 subcategory / type 定向筛题）
function buildFilter(params) {
  const filter = {};
  if (params.category) filter.category = params.category;
  if (params.subcategory) filter.subcategory = params.subcategory;
  if (params.type) filter.type = params.type;
  return Object.keys(filter).length ? filter : undefined;
}

exports.main = async (event, context) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  let params = event;
  if (event.body) {
    try {
      params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch (e) { params = {}; }
  }
  const { query, topK, weakTags } = params;

  // 鉴权：与学生端一致（防止被当成免费检索 API）
  {
    const jwt = require('jsonwebtoken');
    const SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
    let tk = params.token || '';
    if (event.headers && event.headers.Authorization) tk = String(event.headers.Authorization).replace(/^Bearer\s+/i, '');
    else if (event.headers && event.headers.authorization) tk = String(event.headers.authorization).replace(/^Bearer\s+/i, '');
    let ok = false;
    try { ok = !!jwt.verify(tk, SECRET); } catch (e) { ok = false; }
    if (!ok) return httpify({ success: false, code: 401, message: '登录状态失效，请重新登录' }, event);
  }


  if (!query || !query.trim()) {
    return httpify({ success: false, code: 400, message: '查询内容不能为空' }, event);
  }

  try {
    // 1. 校验配置完整性
    if (!CONFIG.embedApiBase || !CONFIG.embedApiKey || !CONFIG.cosSecretId || !CONFIG.cosSecretKey) {
      return httpify({ success: false, code: 500, message: '检索服务未完成配置（embedding 或 COS 密钥缺失）' }, event);
    }

    // 2. embedding 向量化
    const queryVector = await getEmbedding(query.trim());
    if (!queryVector) {
      return httpify({ success: false, code: 500, message: '向量化失败' }, event);
    }

    // 3. COS 向量桶检索（薄弱标签加权：命中该生薄弱考点的题前移）
    const results = await vectorSearch(queryVector, topK || CONFIG.topK, buildFilter(params), weakTags, query);

    return httpify({
      success: true,
      code: 200,
      message: '检索成功',
      data: { query: query.trim(), results, total: results.length }
    }, event);
  } catch (err) {
    console.error('检索错误:', err);
    return httpify({ success: false, code: 500, message: '检索失败：' + err.message }, event);
  }
};

// embedding：OpenAI 兼容接口（阿里百炼 / 智谱 / TokenHub / 混元均可）
async function getEmbedding(text) {
  try {
    const response = await axios.post(
      `${CONFIG.embedApiBase}/embeddings`,
      { model: CONFIG.embedModel, input: text },
      {
        headers: { 'Authorization': `Bearer ${CONFIG.embedApiKey}`, 'Content-Type': 'application/json' },
        timeout: 15000
      }
    );
    const emb = response.data.data && response.data.data[0] && response.data.data[0].embedding;
    return Array.isArray(emb) ? emb : null;
  } catch (err) {
    console.error('Embedding API 错误:', err.response?.data || err.message);
    return null;
  }
}

// COS V5 签名（q-sign-algorithm=sha1，两层算法，与官方 SDK CosS3Auth 一致）
// formatStr → sha1 → strToSign = "sha1\n{signTime}\n{sha1}\n" → HMAC-SHA1
function cosSign(method, path, headers, queryString, secretId, secretKey, t) {
  const start = Math.floor(t / 1000) - 60;
  const end = start + 3600;
  const signTime = `${start};${end}`;
  const keyTime = signTime;

  // 只签 COS 认可的 header（值统一 URL 编码，与 SDK quote('-_.~') 一致）
  const validHeaders = [
    'cache-control', 'content-disposition', 'content-encoding', 'content-type',
    'content-md5', 'content-length', 'expect', 'expires', 'host',
    'if-match', 'if-modified-since', 'if-none-match', 'if-unmodified-since',
    'origin', 'range', 'transfer-encoding', 'pic-operations'
  ];
  const hmap = {};
  Object.keys(headers).forEach(k => {
    const lk = k.toLowerCase();
    if (validHeaders.includes(lk) || lk.startsWith('x-cos-') || lk.startsWith('x-ci-')) {
      hmap[encodeURIComponent(lk)] = encodeURIComponent(String(headers[k]).trim());
    }
  });
  const hkeys = Object.keys(hmap).sort();
  const headerList = hkeys.join(';');
  const headerStr = hkeys.map(k => `${k}=${hmap[k]}`).join('&');
  const qUrlParamList = queryString ? queryString.split('&').map(p => p.split('=')[0]).sort().join(';') : '';
  const qUrlParamStr = queryString || '';

  const formatStr = `${method.toLowerCase()}\n${path}\n${qUrlParamStr}\n${headerStr}\n`;
  const formatSha1 = crypto.createHash('sha1').update(formatStr).digest('hex');
  const strToSign = `sha1\n${signTime}\n${formatSha1}\n`;
  const signKey = crypto.createHmac('sha1', secretKey).update(keyTime).digest('hex');
  const signature = crypto.createHmac('sha1', signKey).update(strToSign).digest('hex');

  return `q-sign-algorithm=sha1&q-ak=${secretId}&q-sign-time=${signTime}&q-key-time=${keyTime}` +
    `&q-header-list=${headerList}&q-url-param-list=${qUrlParamList}&q-signature=${signature}`;
}

// COS 向量桶检索
async function vectorSearch(vector, topK, filter, weakTags, queryText) {
  const host = `vectors.${CONFIG.cosRegion}.coslake.com`;
  const path = '/QueryVectors';
  const body = {
    vectorBucketName: CONFIG.vectorBucket,
    indexName: CONFIG.vectorIndex,
    queryVector: { float32: vector },
    topK,
    returnMetaData: true,
    returnDistance: true
  };
  if (filter) body.filter = filter;
  const bodyStr = JSON.stringify(body);
  const contentMd5 = crypto.createHash('md5').update(bodyStr).digest('base64');
  const date = new Date().toUTCString();
  const t = Date.now();

  const headers = {
    Host: host,
    Date: date,
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(bodyStr),
    'Content-MD5': contentMd5
  };
  headers.Authorization = cosSign('POST', path, headers, '', CONFIG.cosSecretId, CONFIG.cosSecretKey, t);

  const response = await axios.post(`https://${host}${path}`, bodyStr, {
    headers: { ...headers, Authorization: headers.Authorization },
    timeout: 15000
  });

  const vectors = (response.data && response.data.vectors) || [];
  const results = vectors.map(v => {
    const meta = v.metadata || {};
    const question = TIKU[meta.id] || {};
    return {
      id: meta.id || v.key,
      score: v.distance !== undefined ? v.distance : null,
      source: question.source || null,
      category: question.category || meta.category || null,
      subcategory: question.subcategory || meta.subcategory || null,
      type: question.type || meta.type || null,
      stem: question.stem || null,
      options: question.options || null,
      answer: question.answer || null,
      explanation: question.explanation || null,
      tags: question.tags || null
    };
  });
  // 薄弱标签加权：命中该生薄弱考点词的题前移（稳定排序，同权重保持相似度原序）
  if (Array.isArray(weakTags) && weakTags.length) {
    // 拆词：如 "非谓语-分词" → ["非谓语","分词"]；与题 tag 做双向包含匹配
    const weakWords = [];
    weakTags.forEach(function(wt){
      if (!wt) return;
      String(wt).split(/[-/、\s]/).map(function(w){ return w.trim(); }).filter(function(w){ return w.length >= 2 && weakWords.indexOf(w) < 0; })
        .forEach(function(w){ weakWords.push(w); });
    });
    results.forEach(function(r){
      let hit = 0;
      (r.tags || []).forEach(function(t){
        if (!t) return;
        const ts = String(t);
        weakWords.forEach(function(w){ if (ts.indexOf(w) >= 0) hit++; });
      });
      if (r.subcategory) {
        const sc = String(r.subcategory);
        weakWords.forEach(function(w){ if (sc.indexOf(w) >= 0) hit++; });
      }
      r.tagBoost = hit;
    });
  }

  // ===== 统一打分：相似度为主，薄弱标签与考点关键词只做小幅加分 =====
  // 旧实现只按 tagBoost 排序，导致分数不单调（0.414 / 0.414 / 0.420 也可能乱序）
  const GRAMMAR_TERMS = ['比较级','最高级','定语从句','状语从句','名词性从句','宾语从句','主语从句','表语从句',
    '虚拟语气','非谓语','时态','被动语态','形容词','副词','介词','冠词','代词','连词','名词','动词','从句','谓语','合成词'];
  function keywordBoost(qText, r) {
    const q = String(qText || '');
    if (!q) return 0;
    const hay = [r.category, r.subcategory, r.type, r.stem, (r.tags || []).join(' ')].filter(Boolean).join(' ');
    let b = 0;
    GRAMMAR_TERMS.forEach(function(k){
      if (q.indexOf(k) >= 0 && hay.indexOf(k) >= 0) b += 0.08;
    });
    return Math.min(b, 0.24);   // 最多加 0.24，避免关键词压过相似度
  }

  results.forEach(function(r){
    r.vectorScore = r.score;                       // 原始相似度
    r.keywordBoost = keywordBoost(queryText, r);   // 考点词命中
    r.tagBoost = r.tagBoost || 0;                  // 薄弱标签命中
    r.finalScore = Number((r.score || 0) + r.tagBoost * 0.05 + r.keywordBoost);
  });
  results.sort(function(a, b){ return (b.finalScore || 0) - (a.finalScore || 0); });

  return results;
}


// 批量 embedding（OpenAI 兼容接口）

// 写入向量（PutVectors）
