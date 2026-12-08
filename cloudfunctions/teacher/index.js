// 云函数：teacher - 教师端数据接口
// 依赖：wx-server-sdk, axios, jsonwebtoken
// 功能：JWT 鉴权（仅教师/管理员）→ 本班学生列表、提问统计、AI 总结问题、薄弱项分析（带缓存）
// 鉴权：请求必须携带 login 签发的 JWT（Authorization: Bearer <token>）

const cloud = require('wx-server-sdk');
const axios = require('axios');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
const CONFIG = {
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekApiBase: process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com',
  chatModel: process.env.CHAT_MODEL || 'deepseek-chat'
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
      statusCode: statusCode,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

// 验证 JWT，返回 payload 或 null
function verifyToken(token) {
  try {
    const jwt = require('jsonwebtoken');
    return jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return null;
  }
}

// 归一化转义（与 generate 一致：字面 \n \r \t → 真实字符）
function normalizeEscapes(value) {
  if (typeof value === 'string') {
    return value.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
  }
  if (Array.isArray(value)) return value.map(normalizeEscapes);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach(k => { out[k] = normalizeEscapes(value[k]); });
    return out;
  }
  return value;
}

// 读缓存：{key} 集合按 cacheKey 查询
async function readCache(cacheKey) {
  try {
    const res = await db.collection('teacher_cache').where({ cacheKey: cacheKey }).limit(1).get();
    if (res.data && res.data.length) return res.data[0];
  } catch (e) { /* 集合可能不存在 */ }
  return null;
}

// 写缓存（保留 7 天）
async function writeCache(cacheKey, payload) {
  try {
    const exist = await db.collection('teacher_cache').where({ cacheKey: cacheKey }).limit(1).get();
    if (exist.data && exist.data.length) {
      await db.collection('teacher_cache').doc(exist.data[0]._id).update({
        data: { payload: payload, updatedAt: db.serverDate() }
      });
    } else {
      await db.collection('teacher_cache').add({
        data: { cacheKey: cacheKey, payload: payload, createdAt: db.serverDate(), updatedAt: db.serverDate() }
      });
    }
  } catch (e) { console.warn('缓存写入失败:', e.message); }
}

// 调用 DeepSeek（精简，非流式）
async function callDeepSeek(systemPrompt, userContent, maxTokens) {
  if (!CONFIG.deepseekApiKey) return null;
  try {
    const resp = await axios.post(`${CONFIG.deepseekApiBase}/chat/completions`, {
      model: CONFIG.chatModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ],
      max_tokens: maxTokens || 2000,
      temperature: 0.3,
      stream: false
    }, {
      headers: { 'Authorization': `Bearer ${CONFIG.deepseekApiKey}`, 'Content-Type': 'application/json' },
      timeout: 30000
    });
    return resp.data.choices && resp.data.choices[0] ? (resp.data.choices[0].message.content || '') : null;
  } catch (err) {
    console.error('DeepSeek 错误:', err.message);
    return null;
  }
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

  // 鉴权：优先从 Authorization 头取 token，其次 body.token
  let token = params.token || '';
  if (event.headers && event.headers.Authorization) {
    token = String(event.headers.Authorization).replace(/^Bearer\s+/i, '');
  } else if (event.headers && event.headers.authorization) {
    token = String(event.headers.authorization).replace(/^Bearer\s+/i, '');
  }
  const auth = verifyToken(token);
  if (!auth) {
    return httpify({ success: false, code: 401, message: '登录状态失效，请重新登录' }, event);
  }
  if (auth.role !== 'teacher' && auth.role !== 'admin') {
    return httpify({ success: false, code: 403, message: '无权限访问教师端' }, event);
  }

  try {
    // 取当前教师/管理员信息
    const meRes = await db.collection('users').where({ username: auth.username }).limit(1).get();
    const me = (meRes.data && meRes.data[0]) || null;
    if (!me) return httpify({ success: false, code: 404, message: '账号不存在' }, event);
    const myClass = me.className || '';
    const isAdmin = auth.role === 'admin';

    // 管理员可指定班级，教师固定本班
    const className = (isAdmin && params.className) ? String(params.className) : myClass;

    const action = params.action || 'overview';

    // ===== 1. 概览：班级学生数 + 提问总数 + 班级名 =====
    if (action === 'overview') {
      const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
      const students = stuRes.data || [];
      let totalQuestions = 0;
      let activeCount = 0;
      const now = Date.now();
      const perStu = [];
      // 分批查会话数（云函数限制，逐学生查太重；改查 conversations 按班级维度聚合需联表，简化：查每个学生的提问数）
      for (const s of students) {
        const convRes = await db.collection('conversations').where({ username: s.username }).limit(100).get();
        let q = 0;
        let lastActive = 0;
        (convRes.data || []).forEach(c => {
          (c.messages || []).forEach(m => {
            if (m.role === 'user') q++;
          });
          const lu = c.updatedAt ? new Date(c.updatedAt).getTime() : 0;
          if (lu > lastActive) lastActive = lu;
        });
        totalQuestions += q;
        if (q > 0) activeCount++;
        perStu.push({ username: s.username, nickname: s.nickname || s.username, questions: q, lastActive: lastActive });
      }
      perStu.sort((a, b) => b.questions - a.questions);
      return httpify({
        success: true, code: 200,
        data: {
          className: className,
          studentCount: students.length,
          totalQuestions: totalQuestions,
          activeStudents: activeCount,
          students: perStu
        }
      }, event);
    }

    // ===== 2. 班级学生列表（含提问数） =====
    if (action === 'students') {
      const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
      const students = stuRes.data || [];
      const list = [];
      for (const s of students) {
        const convRes = await db.collection('conversations').where({ username: s.username }).limit(100).get();
        let q = 0;
        let lastActive = 0;
        (convRes.data || []).forEach(c => {
          (c.messages || []).forEach(m => { if (m.role === 'user') q++; });
          const lu = c.updatedAt ? new Date(c.updatedAt).getTime() : 0;
          if (lu > lastActive) lastActive = lu;
        });
        list.push({
          username: s.username,
          nickname: s.nickname || s.username,
          questions: q,
          lastActive: lastActive || null,
          createdAt: s.createdAt || null
        });
      }
      list.sort((a, b) => b.questions - a.questions);
      return httpify({ success: true, code: 200, data: { className: className, students: list } }, event);
    }

    // ===== 3. 学生最近提问内容（原始问题流，供 AI 总结） =====
    if (action === 'questions') {
      const targetUser = params.username || '';
      const stuRes = await db.collection('users').where({ role: 'student', className: className, username: targetUser }).limit(1).get();
      if (!targetUser || !(stuRes.data && stuRes.data.length)) {
        return httpify({ success: false, code: 404, message: '未找到该班级的学生' }, event);
      }
      const convRes = await db.collection('conversations').where({ username: targetUser }).orderBy('updatedAt', 'desc').limit(20).get();
      const questions = [];
      (convRes.data || []).forEach(c => {
        (c.messages || []).forEach(m => {
          if (m.role === 'user' && m.content && String(m.content).trim()) {
            questions.push({ text: String(m.content).trim(), time: m.createdAt || c.updatedAt || '' });
          }
        });
      });
      questions.reverse();
      return httpify({ success: true, code: 200, data: { username: targetUser, nickname: (stuRes.data[0].nickname || targetUser), questions: questions.slice(-100) } }, event);
    }

    // ===== 4. AI 总结（全班/单学生，带缓存） =====
    if (action === 'summary') {
      const targetUser = params.username || '';
      const cacheKey = 'summary_' + (targetUser || ('class_' + className)) + '_' + (params.force ? '' : '');
      const cache = await readCache(cacheKey);
      if (cache && !params.force) {
        return httpify({ success: true, code: 200, data: { cached: true, ...normalizeEscapes(cache.payload) } }, event);
      }
      // 收集问题
      let questions = [];
      let scopeName = className + ' 全班';
      if (targetUser) {
        const sRes = await db.collection('users').where({ role: 'student', className: className, username: targetUser }).limit(1).get();
        if (!(sRes.data && sRes.data.length)) return httpify({ success: false, code: 404, message: '未找到该班级的学生' }, event);
        scopeName = sRes.data[0].nickname || targetUser;
        const convRes = await db.collection('conversations').where({ username: targetUser }).orderBy('updatedAt', 'desc').limit(30).get();
        (convRes.data || []).forEach(c => {
          (c.messages || []).forEach(m => { if (m.role === 'user' && m.content) questions.push(String(m.content).trim()); });
        });
      } else {
        const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
        for (const s of (stuRes.data || [])) {
          const convRes = await db.collection('conversations').where({ username: s.username }).limit(20).get();
          (convRes.data || []).forEach(c => {
            (c.messages || []).forEach(m => { if (m.role === 'user' && m.content) questions.push(String(m.content).trim()); });
          });
          if (questions.length > 300) break;
        }
      }
      questions = questions.slice(-300).filter(Boolean);
      if (!questions.length) {
        return httpify({ success: true, code: 200, data: { cached: false, summary: '该范围暂无提问记录', items: [] } }, event);
      }
      const sysPrompt = '你是英语教学数据分析助手。根据学生向 AI 提问的原始问题，提炼教师关心的要点。输出严格 JSON：{"summary":"一段话总览（100-200字，覆盖学生问了什么主题、集中在哪些内容）","items":[{"topic":"主题/知识点名","count":出现次数,"examples":["1-2个典型问题原文"]}]}。items 按 count 降序，最多 8 项。只输出 JSON。';
      const aiText = await callDeepSeek(sysPrompt, '学生范围：' + scopeName + '\n学生问题列表：\n' + questions.map((q, i) => (i + 1) + '. ' + q).join('\n'), 1500);
      let parsed = null;
      if (aiText) {
        try {
          const t = aiText.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
          parsed = JSON.parse(t);
        } catch (e) {
          try {
            const s = aiText.indexOf('{'), en = aiText.lastIndexOf('}');
            parsed = JSON.parse(aiText.slice(s, en + 1));
          } catch (e2) { parsed = null; }
        }
      }
      if (!parsed) {
        return httpify({ success: false, code: 502, message: 'AI 总结生成失败，请稍后重试' }, event);
      }
      const payload = { cached: false, scope: scopeName, summary: parsed.summary || '', items: (parsed.items || []).slice(0, 8), updatedAt: new Date().toISOString() };
      if (!params.force) writeCache(cacheKey, payload);
      return httpify({ success: true, code: 200, data: normalizeEscapes(payload) }, event);
    }

    // ===== 5. 薄弱项分析（全班/单学生，带缓存） =====
    if (action === 'weakness') {
      const targetUser = params.username || '';
      const cacheKey = 'weakness_' + (targetUser || ('class_' + className)) + '_' + (params.force ? '' : '');
      const cache = await readCache(cacheKey);
      if (cache && !params.force) {
        return httpify({ success: true, code: 200, data: { cached: true, ...normalizeEscapes(cache.payload) } }, event);
      }
      // 收集问题 + 记忆
      let questions = [];
      let memories = [];
      let scopeName = className + ' 全班';
      if (targetUser) {
        const sRes = await db.collection('users').where({ role: 'student', className: className, username: targetUser }).limit(1).get();
        if (!(sRes.data && sRes.data.length)) return httpify({ success: false, code: 404, message: '未找到该班级的学生' }, event);
        scopeName = sRes.data[0].nickname || targetUser;
        const convRes = await db.collection('conversations').where({ username: targetUser }).orderBy('updatedAt', 'desc').limit(30).get();
        (convRes.data || []).forEach(c => {
          (c.messages || []).forEach(m => { if (m.role === 'user' && m.content) questions.push(String(m.content).trim()); });
        });
        const memRes = await db.collection('memories').where({ username: targetUser }).limit(1).get();
        if (memRes.data && memRes.data.length) memories = (memRes.data[0].entries || []).map(e => e.text || '');
      } else {
        const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
        for (const s of (stuRes.data || [])) {
          const convRes = await db.collection('conversations').where({ username: s.username }).limit(15).get();
          (convRes.data || []).forEach(c => {
            (c.messages || []).forEach(m => { if (m.role === 'user' && m.content) questions.push(String(m.content).trim()); });
          });
          if (questions.length > 250) break;
        }
      }
      questions = questions.slice(-250).filter(Boolean);
      if (!questions.length && !memories.length) {
        return httpify({ success: true, code: 200, data: { cached: false, weakness: '该范围暂无足够数据' } }, event);
      }
      const sysPrompt = '你是英语教学诊断专家。基于学生提问和 AI 沉淀的记忆，分析学生薄弱项。按英语学习维度分类：语法、词汇、阅读理解、完形填空、翻译、写作、听力、口语、学习习惯/规划。输出严格 JSON：{"weakness":"一段话诊断（100-180字）","dimensions":[{"name":"语法","level":1-5,"detail":"具体薄弱点描述","evidence":"依据（典型问题/记忆片段）"}],"suggestions":["3-5条针对性教学建议"]}。dimensions 按 level 降序，最多 6 项。只输出 JSON。';
      const aiText = await callDeepSeek(sysPrompt, '学生范围：' + scopeName + '\n学生问题：\n' + questions.slice(0, 150).map((q, i) => (i + 1) + '. ' + q).join('\n') + '\n\nAI 沉淀记忆：\n' + (memories.slice(0, 30).map((m, i) => (i + 1) + '. ' + m).join('\n') || '（暂无）'), 1500);
      let parsed = null;
      if (aiText) {
        try {
          const t = aiText.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
          parsed = JSON.parse(t);
        } catch (e) {
          try {
            const s = aiText.indexOf('{'), en = aiText.lastIndexOf('}');
            parsed = JSON.parse(aiText.slice(s, en + 1));
          } catch (e2) { parsed = null; }
        }
      }
      if (!parsed) {
        return httpify({ success: false, code: 502, message: '薄弱项分析生成失败，请稍后重试' }, event);
      }
      const payload = { cached: false, scope: scopeName, weakness: parsed.weakness || '', dimensions: (parsed.dimensions || []).slice(0, 6), suggestions: (parsed.suggestions || []).slice(0, 5), updatedAt: new Date().toISOString() };
      if (!params.force) writeCache(cacheKey, payload);
      return httpify({ success: true, code: 200, data: normalizeEscapes(payload) }, event);
    }

    // ===== 6. 教师可见班级列表（管理员专用） =====
    if (action === 'classes' && isAdmin) {
      const stuRes = await db.collection('users').where({ role: 'student' }).limit(1000).get();
      const classSet = {};
      (stuRes.data || []).forEach(s => { if (s.className) classSet[s.className] = (classSet[s.className] || 0) + 1; });
      return httpify({ success: true, code: 200, data: { classes: Object.keys(classSet).map(n => ({ name: n, studentCount: classSet[n] })) } }, event);
    }

    return httpify({ success: false, code: 400, message: '未知操作' }, event);
  } catch (err) {
    console.error('teacher 错误:', err);
    return httpify({ success: false, code: 500, message: '服务器内部错误：' + err.message }, event);
  }
};
