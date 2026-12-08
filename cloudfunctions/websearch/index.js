// 云函数：websearch - 联网搜索
// 主方案：DeepSeek 自研搜索（POST /v1/tools/search，用 DEEPSEEK_API_KEY，5 元/千次）
// 兜底：Tavily（有 TAVILY_API_KEY 时）→ Wikipedia（免 key）
const axios = require('axios');
const jwt = require('jsonwebtoken');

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
      statusCode: statusCode,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

async function verifyToken(token) {
  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

// Wikipedia 搜索（免 key）
async function wikiSearch(query, topK) {
  const params = {
    action: 'query',
    list: 'search',
    srsearch: query,
    srlimit: topK || 5,
    srprop: 'snippet',
    format: 'json',
    origin: '*'
  };
  const resp = await axios.get('https://en.wikipedia.org/w/api.php', { params, timeout: 12000 });
  const hits = (resp.data && resp.data.query && resp.data.query.search) || [];
  return hits.map(function(h){
    return {
      title: h.title || '',
      snippet: String(h.snippet || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim(),
      url: 'https://en.wikipedia.org/?curid=' + (h.pageid || '')
    };
  });
}

// DeepSeek 自研搜索（主方案）
// 文档：POST https://api.deepseek.com/v1/tools/search
// 计费：5 元 / 1000 次成功请求；QPS 100
async function deepseekSearch(query, topK, oriQuestion) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return null;
  const base = (process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com').replace(/\/$/, '');
  const body = {
    query: String(query).slice(0, 128),
    count: Math.min(Math.max(Number(topK) || 6, 1), 50),
    need_content: false
  };
  if (oriQuestion) body.ori_question = String(oriQuestion).slice(0, 128);
  const resp = await axios.post(base + '/v1/tools/search', body, {
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    timeout: 15000
  });
  const list = (resp.data && resp.data.results) || [];
  return list
    .filter(function(r){ return r && r.url; })
    .map(function(r){
      return {
        title: r.title || '',
        // summary 更适合给模型读（600~800 字），snippet 只有 100~200 字
        snippet: String(r.summary || r.snippet || '').trim(),
        url: r.url,
        site: r.site_name || '',
        date: r.date || '',
        score: typeof r.rerank_score === 'number' ? r.rerank_score : null,
        authority: typeof r.authority === 'number' ? r.authority : null
      };
    });
}

// Tavily 通用网页搜索（可选增强）
async function tavilySearch(query, topK) {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return null;
  const resp = await axios.post('https://api.tavily.com/search', {
    api_key: key,
    query: query,
    max_results: topK || 5,
    include_answer: false
  }, { timeout: 12000 });
  const results = (resp.data && resp.data.results) || [];
  return results.map(function(r){
    return { title: r.title || '', snippet: r.content || '', url: r.url || '' };
  });
}

exports.main = async (event, context) => {
  // 处理 OPTIONS 预检
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  // 兼容 HTTP / 事件调用
  let params = event;
  if (event.body) {
    try {
      params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch (e) { params = {}; }
  }
  const { query, topK, userId } = params;
  try {
    // 登录校验
    let token = params.token || '';
    if (event.headers && event.headers.Authorization) token = String(event.headers.Authorization).replace(/^Bearer\s+/i, '');
    else if (event.headers && event.headers.authorization) token = String(event.headers.authorization).replace(/^Bearer\s+/i, '');
    const userInfo = await verifyToken(token);
    if (!userInfo) return httpify({ success: false, code: 401, message: '登录状态失效，请重新登录' }, event);
    if (!query || !query.trim()) return httpify({ success: false, code: 400, message: '搜索内容不能为空' }, event);

    let results = null;
    let provider = '';
    // 1) DeepSeek 自研搜索（主方案）
    try {
      results = await deepseekSearch(query.trim(), topK, params.oriQuestion);
      if (results && results.length) provider = 'deepseek';
    } catch (e) { console.warn('deepseek 搜索失败:', e.message); }
    // 2) Tavily 兜底
    if (!results || !results.length) {
      try {
        results = await tavilySearch(query.trim(), topK);
        if (results && results.length) provider = 'tavily';
      } catch (e) { console.warn('tavily 失败:', e.message); }
    }
    // 3) Wikipedia 兜底
    if (!results || !results.length) {
      results = await wikiSearch(query.trim(), topK);
      provider = 'wiki';
    }

    return httpify({ success: true, code: 200, message: '搜索成功', data: { query: query.trim(), provider: provider, results: results || [] } }, event);
  } catch (err) {
    console.error('搜索错误:', err);
    return httpify({ success: false, code: 500, message: '搜索失败：' + (err.message || '') }, event);
  }
};
