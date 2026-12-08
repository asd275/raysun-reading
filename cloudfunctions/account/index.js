// 云函数：account - 会话与记忆管理（列表/新建/详情/删除/记忆增删）+ 教师端数据接口
// 依赖：wx-server-sdk, axios, jsonwebtoken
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

// CORS 响应头
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

// 包装 HTTP 响应
function httpify(result, event) {
  if (event && event.httpMethod) {
    const statusCode = (result && result.code >= 400) ? result.code : 200;
    return {
      statusCode: statusCode,
      headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': 'application/json; charset=utf-8' }),
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

// ===== 教师端辅助 =====
function verifyToken(token) {
  try {
    const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
    return jwt.verify(token, JWT_SECRET);
  } catch (e) {
    return null;
  }
}

function normalizeEscapes(value) {
  if (typeof value === 'string') return value.replace(/\\n/g, '\n').replace(/\\r/g, '\r').replace(/\\t/g, '\t');
  if (Array.isArray(value)) return value.map(normalizeEscapes);
  if (value && typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach(k => { out[k] = normalizeEscapes(value[k]); });
    return out;
  }
  return value;
}

async function teacherReadCache(cacheKey) {
  try {
    const res = await db.collection('teacher_cache').where({ cacheKey: cacheKey }).limit(1).get();
    if (res.data && res.data.length) return res.data[0];
  } catch (e) { /* 集合可能不存在 */ }
  return null;
}

async function teacherWriteCache(cacheKey, payload) {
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

async function teacherCallDeepSeek(systemPrompt, userContent, maxTokens) {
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

function teacherParseJson(aiText) {
  if (!aiText) return null;
  try {
    const t = aiText.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
    return JSON.parse(t);
  } catch (e) {
    try {
      const s = aiText.indexOf('{'), en = aiText.lastIndexOf('}');
      if (s >= 0 && en > s) return JSON.parse(aiText.slice(s, en + 1));
    } catch (e2) { /* fallthrough */ }
  }
  return null;
}

// ===== 学生端记忆：对话摘要提取 + 用户画像合并 =====
// 把对话消息压成可读文本（供 DeepSeek 提炼）
function flattenConversation(msgs) {
  return (msgs || []).slice(-40).map(function(m) {
    var role = m.role === 'assistant' ? 'AI' : '学生';
    var parts = [role + ': ' + String(m.content || '').slice(0, 500)];
    if (m.mode) parts.push('[模式:' + m.mode + ']');
    if (m.questions && m.questions.length) parts.push('[出题' + m.questions.length + '道]');
    if (m.results) {
      var wrong = (m.results || []).filter(function(r) { return r && (r.correct === false || r.result === 'wrong' || r.correct === 'false'); }).length;
      var right = (m.results || []).filter(function(r) { return r && (r.correct === true || r.result === 'right' || r.correct === 'true'); }).length;
      parts.push('[答题:对' + right + '错' + wrong + ']');
      (m.results || []).slice(0, 8).forEach(function(r) {
        if (r && (r.correct === false || r.result === 'wrong' || r.correct === 'false')) {
          parts.push('错题:' + String(r.question || r.stem || '').slice(0, 80) + (r.analysis ? '|解析:' + String(r.analysis).slice(0, 60) : ''));
        }
      });
    }
    return parts.join(' ');
  }).join('\n');
}

// DeepSeek 提取对话摘要（结构化 JSON）；失败返回 null
async function extractSummary(messages) {
  var sys = [
    '你是 Raysun 英语学习系统的记忆提炼器。根据一段学生与 AI 的对话记录，提炼结构化摘要 JSON。',
    '只提炼有明确证据的事实，不编造；没有的内容留空数组/对象。',
    'tag 用统一的语法点/题型命名（如：非谓语-分词、虚拟语气、定语从句、名词性从句、时态语态、介词、完形填空、阅读理解、写作、词汇）。',
    '输出严格 JSON（不要 markdown 代码块）：',
    '{"topics":["话题"],"questionsAsked":数字,"mistakes":[{"tag":"语法点/题型","detail":"具体表现","count":数字}],"correct":[{"tag":"语法点/题型","count":数字}],"preferences":{},"summaryText":"一句话总结"}'
  ].join('\n');
  var user = '对话记录：\n' + flattenConversation(messages);
  var raw = await teacherCallDeepSeek(sys, user, 1500);
  var parsed = teacherParseJson(raw);
  if (!parsed) return null;
  return {
    topics: Array.isArray(parsed.topics) ? parsed.topics.slice(0, 8) : [],
    questionsAsked: Number(parsed.questionsAsked) || (messages || []).length,
    mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes.slice(0, 10) : [],
    correct: Array.isArray(parsed.correct) ? parsed.correct.slice(0, 10) : [],
    preferences: (parsed.preferences && typeof parsed.preferences === 'object') ? parsed.preferences : {},
    summaryText: String(parsed.summaryText || '').slice(0, 200),
    msgCount: (messages || []).length,
    endedAt: new Date().toISOString()
  };
}

// 机械合并（DeepSeek 失败时的兜底，保证画像仍能累积）
function mechanicalMerge(oldMemory, summary) {
  var old = oldMemory || { weakPoints: [], strengths: [], preferences: {}, sessions: 0 };
  var wp = (old.weakPoints || []).slice();
  var st = (old.strengths || []).slice();
  var endedAt = (summary && summary.endedAt) || new Date().toISOString();
  (summary && summary.mistakes || []).forEach(function(m) {
    var found = wp.find(function(w) { return w.tag === m.tag; });
    if (found) {
      found.count = (found.count || 0) + (m.count || 1);
      found.evidence = [String(m.detail || '')].concat(found.evidence || []).filter(Boolean).slice(0, 3);
      found.lastAt = endedAt;
    } else {
      wp.unshift({ tag: m.tag, count: m.count || 1, lastAt: endedAt, evidence: [String(m.detail || '')].filter(Boolean) });
    }
  });
  (summary && summary.correct || []).forEach(function(m) {
    var found = st.find(function(w) { return w.tag === m.tag; });
    if (found) { found.count = (found.count || 0) + (m.count || 1); found.lastAt = endedAt; }
    else st.unshift({ tag: m.tag, count: m.count || 1, lastAt: endedAt, evidence: [] });
  });
  var prefs = Object.assign({}, old.preferences || {}, (summary && summary.preferences) || {});
  return { weakPoints: wp.slice(0, 20), strengths: st.slice(0, 20), preferences: prefs, sessions: (old.sessions || 0) + 1, weakTrend: '', updatedAt: endedAt };
}

// DeepSeek 合并：旧画像 + 新摘要 → 新画像；失败用机械合并兜底；写回 users.memory
async function mergeMemory(username, summary) {
  if (!summary) return null;
  var oldMemory = null;
  try {
    var u = await db.collection('users').where({ username: username }).limit(1).get();
    if (u.data && u.data.length) oldMemory = u.data[0].memory || null;
  } catch (e) { /* 集合可能不存在 */ }
  var sys = [
    '你是 Raysun 英语学习系统的用户画像合并器。输入：学生的旧画像（可能为空）+ 一次新对话摘要。输出合并后的新画像 JSON。',
    '规则：',
    '1. weakPoints/strengths 按 tag 合并：同 tag 的 count 相加，evidence 保留最近 3 条（新的在前）。',
    '2. preferences 以新摘要为准，新摘要没有的字段保留旧值。',
    '3. 只累积更新，不删除旧记录；sessions 加 1。',
    '4. weakTrend 用一句话概括薄弱项趋势（如"分词错误次数上升需干预"/"虚拟语气已改善"），无法判断则空字符串。',
    '5. 输出严格 JSON（不要 markdown 代码块）：{"weakPoints":[{"tag":"...","count":n,"lastAt":"ISO时间","evidence":["..."]}],"strengths":[{"tag":"...","count":n,"lastAt":"ISO时间","evidence":[]}],"preferences":{},"sessions":n,"weakTrend":"...","updatedAt":"ISO时间"}'
  ].join('\n');
  var user = '旧画像：\n' + JSON.stringify(oldMemory || { weakPoints: [], strengths: [], preferences: {}, sessions: 0 }) + '\n\n新对话摘要：\n' + JSON.stringify(summary);
  var raw = await teacherCallDeepSeek(sys, user, 1600);
  var merged = teacherParseJson(raw);
  if (!merged || !merged.weakPoints) merged = mechanicalMerge(oldMemory, summary);
  // 保证字段完整
  merged = {
    weakPoints: Array.isArray(merged.weakPoints) ? merged.weakPoints.slice(0, 20) : [],
    strengths: Array.isArray(merged.strengths) ? merged.strengths.slice(0, 20) : [],
    preferences: (merged.preferences && typeof merged.preferences === 'object') ? merged.preferences : {},
    sessions: Number(merged.sessions) || ((oldMemory && oldMemory.sessions) || 0) + 1,
    weakTrend: String(merged.weakTrend || ''),
    updatedAt: summary.endedAt || new Date().toISOString()
  };
  try {
    var u2 = await db.collection('users').where({ username: username }).limit(1).get();
    if (u2.data && u2.data.length) {
      await db.collection('users').doc(u2.data[0]._id).update({ data: { memory: merged, updatedAt: db.serverDate() } });
    }
  } catch (e) { console.warn('画像写入失败:', e.message); }
  return merged;
}

// 教师端统一入口（JWT 强校验 + 班级隔离）
async function teacherHandler(params, auth, event) {
  const meRes = await db.collection('users').where({ username: auth.username }).limit(1).get();
  const me = (meRes.data && meRes.data[0]) || null;
  if (!me) return httpify({ success: false, code: 404, message: '账号不存在' }, event);
  const myClass = me.className || '';
  const isAdmin = auth.role === 'admin';
  // 教师可管理多个班（users.classes）；未配置时退化为单一 className
  const classList = (Array.isArray(me.classes) && me.classes.length)
    ? me.classes.filter(Boolean)
    : (myClass ? [myClass] : []);
  let className = myClass;
  if (params.className) {
    const want = String(params.className).trim();
    if (isAdmin || classList.indexOf(want) >= 0) className = want;
    else return httpify({ success: false, code: 403, message: '无权查看该班级' }, event);
  }
  const action = params.action;

  // 我带的班（教师=自己的 classes；管理员=全部班级）
  if (action === 'teacherMyClasses') {
    if (isAdmin) {
      const stuAll = await db.collection('users').where({ role: 'student' }).limit(1000).get();
      const cnt = {};
      (stuAll.data || []).forEach(function(x){ if (x.className) cnt[x.className] = (cnt[x.className] || 0) + 1; });
      return httpify({ success: true, code: 200, data: {
        classes: Object.keys(cnt).map(function(n){ return { name: n, studentCount: cnt[n] }; }),
        current: className || ''
      } }, event);
    }
    const stuRes2 = classList.length
      ? await db.collection('users').where({ role: 'student', className: db.command.in(classList) }).limit(1000).get()
      : { data: [] };
    const cnt2 = {};
    (stuRes2.data || []).forEach(function(x){ if (x.className) cnt2[x.className] = (cnt2[x.className] || 0) + 1; });
    return httpify({ success: true, code: 200, data: {
      classes: classList.map(function(n){ return { name: n, studentCount: cnt2[n] || 0 }; }),
      current: className || classList[0] || ''
    } }, event);
  }

  if (action === 'teacherOverview' || action === 'teacherStudents') {
    const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
    const students = stuRes.data || [];
    // v131 性能优化：一次批量查询全部学生的会话，替代 N+1 串行（46 次 await → 1 次）
    const _ = db.command;
    const usernames = students.map(s => s.username);
    const byUser = {};
    if (usernames.length) {
      const convRes = await db.collection('conversations')
        .where({ username: _.in(usernames) }).limit(5000).get();
      (convRes.data || []).forEach(c => {
        const un = c.username;
        if (!byUser[un]) byUser[un] = { q: 0, lastActive: 0 };
        (c.messages || []).forEach(m => { if (m.role === 'user') byUser[un].q++; });
        const lu = c.updatedAt ? new Date(c.updatedAt).getTime() : 0;
        if (lu > byUser[un].lastActive) byUser[un].lastActive = lu;
      });
    }
    let totalQuestions = 0;
    let activeCount = 0;
    const list = [];
    for (const s of students) {
      const st = byUser[s.username] || { q: 0, lastActive: 0 };
      totalQuestions += st.q;
      if (st.q > 0) activeCount++;
      list.push({ username: s.username, nickname: s.nickname || s.username, questions: st.q, lastActive: st.lastActive || null, createdAt: s.createdAt || null });
    }
    list.sort((a, b) => b.questions - a.questions);
    if (action === 'teacherStudents') {
      return httpify({ success: true, code: 200, data: { className: className, students: list } }, event);
    }
    return httpify({
      success: true, code: 200,
      data: { className: className, studentCount: students.length, totalQuestions: totalQuestions, activeStudents: activeCount, students: list }
    }, event);
  }

  if (action === 'teacherQuestions') {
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

  if (action === 'teacherSummary') {
    const targetUser = params.username || '';
    const cacheKey = 'summary_' + (targetUser || ('class_' + className));
    const cache = await teacherReadCache(cacheKey);
    if (cache && !params.force) {
      return httpify({ success: true, code: 200, data: Object.assign({ cached: true }, normalizeEscapes(cache.payload)) }, event);
    }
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
    const aiText = await teacherCallDeepSeek(sysPrompt, '学生范围：' + scopeName + '\n学生问题列表：\n' + questions.map((q, i) => (i + 1) + '. ' + q).join('\n'), 1500);
    const parsed = teacherParseJson(aiText);
    if (!parsed) {
      return httpify({ success: false, code: 502, message: 'AI 总结生成失败，请稍后重试' }, event);
    }
    const payload = { cached: false, scope: scopeName, summary: parsed.summary || '', items: (parsed.items || []).slice(0, 8), updatedAt: new Date().toISOString() };
    if (!params.force) teacherWriteCache(cacheKey, payload);
    return httpify({ success: true, code: 200, data: normalizeEscapes(payload) }, event);
  }

  if (action === 'teacherWeakness') {
    const targetUser = params.username || '';
    const cacheKey = 'weakness_' + (targetUser || ('class_' + className));
    const cache = await teacherReadCache(cacheKey);
    if (cache && !params.force) {
      return httpify({ success: true, code: 200, data: Object.assign({ cached: true }, normalizeEscapes(cache.payload)) }, event);
    }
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
    const aiText = await teacherCallDeepSeek(sysPrompt, '学生范围：' + scopeName + '\n学生问题：\n' + questions.slice(0, 150).map((q, i) => (i + 1) + '. ' + q).join('\n') + '\n\nAI 沉淀记忆：\n' + (memories.slice(0, 30).map((m, i) => (i + 1) + '. ' + m).join('\n') || '（暂无）'), 1500);
    const parsed = teacherParseJson(aiText);
    if (!parsed) {
      return httpify({ success: false, code: 502, message: '薄弱项分析生成失败，请稍后重试' }, event);
    }
    const payload = { cached: false, scope: scopeName, weakness: parsed.weakness || '', dimensions: (parsed.dimensions || []).slice(0, 6), suggestions: (parsed.suggestions || []).slice(0, 5), updatedAt: new Date().toISOString() };
    if (!params.force) teacherWriteCache(cacheKey, payload);
    return httpify({ success: true, code: 200, data: normalizeEscapes(payload) }, event);
  }

  // 班级薄弱项分布（基于用户画像实时聚合，无需 AI，秒回）
  if (action === 'teacherMemoryOverview') {
    const stuRes = await db.collection('users').where({ role: 'student', className: className }).limit(1000).get();
    const students = (stuRes.data || []);
    const agg = {}; // tag -> { count, studentCount, students: [{username, nickname, count}] }
    students.forEach(s => {
      const mem = s.memory;
      if (!mem || !Array.isArray(mem.weakPoints)) return;
      (mem.weakPoints || []).forEach(wp => {
        if (!wp || !wp.tag) return;
        const tag = String(wp.tag).trim();
        if (!agg[tag]) agg[tag] = { count: 0, studentCount: 0, students: [] };
        agg[tag].count += (Number(wp.count) || 1);
        agg[tag].studentCount += 1;
        agg[tag].students.push({ username: s.username, nickname: s.nickname || s.username, count: (Number(wp.count) || 1) });
      });
    });
    const distribution = Object.keys(agg).map(tag => ({
      tag: tag,
      count: agg[tag].count,
      studentCount: agg[tag].studentCount,
      students: agg[tag].students.slice(0, 20)
    })).sort((a, b) => b.count - a.count);
    return httpify({
      success: true, code: 200,
      data: { className: className, updatedAt: new Date().toISOString(), totalWithProfile: students.filter(s => s.memory && Array.isArray(s.memory.weakPoints) && s.memory.weakPoints.length).length, distribution: distribution.slice(0, 12) }
    }, event);
  }

  if (action === 'teacherClasses' && isAdmin) {
    const stuRes = await db.collection('users').where({ role: 'student' }).limit(1000).get();
    const classSet = {};
    (stuRes.data || []).forEach(s => { if (s.className) classSet[s.className] = (classSet[s.className] || 0) + 1; });
    return httpify({ success: true, code: 200, data: { classes: Object.keys(classSet).map(n => ({ name: n, studentCount: classSet[n] })) } }, event);
  }

  return httpify({ success: false, code: 400, message: '未知教师端操作' }, event);
}

// ===== 管理员接口（JWT admin 校验，不暴露 adminKey） =====
async function adminHandler(params, auth, event) {
  const action = params.action;
  const bcrypt = require('bcryptjs');

  // 账号列表（可按角色/班级过滤）
  if (action === 'adminListUsers') {
    const role = params.role || '';
    const className = params.className || '';
    const cond = {};
    if (role) cond.role = role;
    if (className) cond.className = className;
    let query = db.collection('users');
    if (Object.keys(cond).length) query = query.where(cond);
    const res = await query.limit(1000).get();
    const list = (res.data || []).map(function(u) {
      return { id: u._id, username: u.username, nickname: u.nickname || '', role: u.role, className: u.className || '', classes: u.classes || [], createdAt: u.createdAt ? String(u.createdAt) : '', status: u.status || 'active' };
    });
    list.sort(function(a, b) {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() || 0 : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() || 0 : 0;
      return tb - ta;
    });
    return httpify({ success: true, code: 200, data: { users: list } }, event);
  }

  // 批量创建账号（含自动生成账号：姓名拼音首字母 + 4 位随机数）
  if (action === 'adminCreateUsers') {
    const users = params.users;
    if (!users || !Array.isArray(users) || !users.length) {
      return httpify({ success: false, code: 400, message: 'users 数组不能为空' }, event);
    }
    const defaultPassword = params.password || 'awe123456';
    const pinyinMap = {
      '张':'zhang','王':'wang','李':'li','赵':'zhao','刘':'liu','陈':'chen','杨':'yang','黄':'huang',
      '周':'zhou','吴':'wu','徐':'xu','孙':'sun','胡':'hu','朱':'zhu','高':'gao','林':'lin','何':'he',
      '郭':'guo','马':'ma','罗':'luo','梁':'liang','宋':'song','郑':'zheng','谢':'xie','韩':'han',
      '唐':'tang','冯':'feng','于':'yu','董':'dong','萧':'xiao','程':'cheng','曹':'cao','袁':'yuan',
      '邓':'deng','许':'xu','傅':'fu','沈':'shen','曾':'zeng','彭':'peng','吕':'lv','苏':'su','卢':'lu',
      '蒋':'jiang','蔡':'cai','贾':'jia','丁':'ding','魏':'wei','薛':'xue','叶':'ye','阎':'yan',
      '余':'yu','潘':'pan','杜':'du','戴':'dai','夏':'xia','钟':'zhong','汪':'wang','田':'tian',
      '任':'ren','姜':'jiang','范':'fan','方':'fang','石':'shi','姚':'yao','谭':'tan','廖':'liao',
      '邹':'zou','熊':'xiong','金':'jin','陆':'lu','郝':'hao','孔':'kong','白':'bai','崔':'cui',
      '康':'kang','毛':'mao','邱':'qiu','秦':'qin','江':'jiang','史':'shi','顾':'gu','侯':'hou',
      '邵':'shao','孟':'meng','龙':'long','万':'wan','段':'duan','漕':'cao','钱':'qian','汤':'tang',
      '尹':'yin','黎':'li','易':'yi','常':'chang','武':'wu','乔':'qiao','贺':'he','赖':'lai',
      '龚':'gong','文':'wen','宋':'song','严':'yan','栗':'su','欧':'ou','温':'wen','韦':'wei',
      '花':'hua','苏':'su','连':'lian','司':'si','裘':'qiu','窦':'dou','章':'zhang','云':'yun'
    };
    const firstChar = {
      '张':'z','王':'w','李':'l','赵':'z','刘':'l','陈':'c','杨':'y','黄':'h','周':'z','吴':'w','徐':'x',
      '孙':'s','胡':'h','朱':'z','高':'g','林':'l','何':'h','郭':'g','马':'m','罗':'l','梁':'l','宋':'s',
      '郑':'z','谢':'x','韩':'h','唐':'t','冯':'f','于':'y','董':'d','萧':'x','程':'c','曹':'c','袁':'y',
      '邓':'d','许':'x','傅':'f','沈':'s','曾':'z','彭':'p','吕':'l','苏':'s','卢':'l','蒋':'j','蔡':'c',
      '贾':'j','丁':'d','魏':'w','薛':'x','叶':'y','阎':'y','余':'y','潘':'p','杜':'d','戴':'d','夏':'x',
      '钟':'z','汪':'w','田':'t','任':'r','姜':'j','范':'f','方':'f','石':'s','姚':'y','谭':'t','廖':'l',
      '邹':'z','熊':'x','金':'j','陆':'l','郝':'h','孔':'k','白':'b','崔':'c','康':'k','毛':'m','邱':'q',
      '秦':'q','江':'j','史':'s','顾':'g','侯':'h','邵':'s','孟':'m','龙':'l','万':'w','段':'d','钱':'q',
      '汤':'t','尹':'y','黎':'l','易':'y','常':'c','武':'w','乔':'q','贺':'h','赖':'l','龚':'g','文':'w',
      '严':'y','欧':'o','温':'w','韦':'w','逯':'l','瞿':'q','闫':'y','滢':'y','婳':'h','浛':'h','姝':'s',
      '垚':'y','堃':'k','涵':'h','麒':'q','鸿':'h','珂':'k','珩':'h','璐':'l','琪':'q','瑶':'y','璇':'x',
      '钰':'y','铭':'m','锋':'f','鑫':'x','森':'s','楠':'n','栋':'d','骏':'j','涛':'t','波':'b','浪':'l',
      '海':'h','洋':'y','辉':'h','耀':'y','光':'g','明':'m','亮':'l','强':'q','刚':'g','勇':'y','毅':'y',
      '杰':'j','俊':'j','帅':'s','伟':'w','华':'h','富':'f','贵':'g','荣':'r','耀':'y','晨':'c','曦':'x',
      '阳':'y','旭':'x','东':'d','南':'n','西':'x','北':'b','飞':'f','鹏':'p','鹤':'h','龙':'l','凤':'f'
    };
    const results = [];
    const usedNames = {};
    for (const u of users) {
      try {
        let username = u.username;
        let nickname = u.nickname || u.name || '';
        const cls = u.class || u.className || '';
        if (!username) {
          // 自动生成：姓名 → 首字母（姓首字母 + 名首字母，最多2个）+ 4位随机数
          const name = nickname;
          let prefix = '';
          if (name && name.length >= 2) {
            const sur = firstChar[name.charAt(0)] || '';
            const given = name.slice(1).split('').map(function(c) { return firstChar[c] || ''; }).join('') || 'x';
            prefix = (sur + given.slice(0, 1)).slice(0, 2) || 'x';
          } else {
            prefix = 'user';
          }
          let tries = 0;
          do {
            username = prefix + String(Math.floor(1000 + Math.random() * 9000));
            tries++;
          } while (usedNames[username] && tries < 20);
        }
        usedNames[username] = 1;
        // 查重
        const exist = await db.collection('users').where({ username: username }).limit(1).get();
        if (exist.data && exist.data.length) {
          results.push({ username: username, success: false, message: '用户名已存在' });
          continue;
        }
        const hashed = bcrypt.hashSync(u.password || defaultPassword, 10);
        await db.collection('users').add({
          data: {
            username: username,
            password: hashed,
            nickname: nickname || username,
            role: u.role || 'student',
            className: cls || '',
            status: 'active',
            createdAt: db.serverDate(),
            lastLoginAt: null
          }
        });
        results.push({ username: username, success: true, message: '创建成功' });
      } catch (err) {
        results.push({ username: u.username || u.nickname || '未知', success: false, message: err.message });
      }
    }
    return httpify({ success: true, code: 200, message: '批量创建完成：成功 ' + results.filter(function(r) { return r.success; }).length + ' 个，失败 ' + results.filter(function(r) { return !r.success; }).length + ' 个', results: results }, event);
  }

  // 单个创建账号（可用于创建教师/管理员）
  if (action === 'adminCreateUser') {
    const username = String(params.username || '').trim();
    const nickname = String(params.nickname || username).trim();
    const role = ['student', 'teacher', 'admin'].includes(params.role) ? params.role : 'student';
    const className = String(params.className || '').trim();
    const password = String(params.password || 'awe123456');
    if (!username) return httpify({ success: false, code: 400, message: '账号不能为空' }, event);
    if (password.length < 6) return httpify({ success: false, code: 400, message: '密码至少 6 位' }, event);
    const exist = await db.collection('users').where({ username }).limit(1).get();
    if (exist.data && exist.data.length) {
      return httpify({ success: false, code: 409, message: '账号「' + username + '」已存在' }, event);
    }
    await db.collection('users').add({
      data: {
        username,
        password: bcrypt.hashSync(password, 10),
        nickname: nickname || username,
        role,
        className,
        status: 'active',
        createdAt: db.serverDate(),
        lastLoginAt: null
      }
    });
    return httpify({ success: true, code: 200, message: '已创建' + (role === 'teacher' ? '教师' : role === 'admin' ? '管理员' : '学生') + '账号：' + username, data: { username, role, className } }, event);
  }

  // 修改账号资料（姓名/角色/班级，不动登录账号）
  if (action === 'adminUpdateUser') {
    const target = String(params.username || '').trim();
    if (!target) return httpify({ success: false, code: 400, message: '缺少账号' }, event);
    const who = await db.collection('users').where({ username: target }).limit(1).get();
    if (!who.data || !who.data.length) return httpify({ success: false, code: 404, message: '账号不存在' }, event);
    const patch = {};
    if (params.nickname !== undefined) patch.nickname = String(params.nickname || '').trim() || target;
    if (params.role !== undefined && ['student', 'teacher', 'admin'].includes(params.role)) patch.role = params.role;
    if (params.className !== undefined) patch.className = String(params.className || '').trim();
    if (!Object.keys(patch).length) return httpify({ success: false, code: 400, message: '没有要修改的内容' }, event);
    patch.updatedAt = db.serverDate();
    await db.collection('users').doc(who.data[0]._id).update({ data: patch });
    return httpify({ success: true, code: 200, message: '已保存', data: patch }, event);
  }

  // 修改账号名（级联更新该账号下的学习数据）
  if (action === 'adminRenameUser') {
    const oldName = String(params.username || '').trim();
    const newName = String(params.newUsername || '').trim();
    if (!oldName || !newName) return httpify({ success: false, code: 400, message: '账号不能为空' }, event);
    if (oldName === newName) return httpify({ success: false, code: 400, message: '新旧账号相同' }, event);
    const src = await db.collection('users').where({ username: oldName }).limit(1).get();
    if (!src.data || !src.data.length) return httpify({ success: false, code: 404, message: '账号不存在' }, event);
    const dup = await db.collection('users').where({ username: newName }).limit(1).get();
    if (dup.data && dup.data.length) return httpify({ success: false, code: 409, message: '账号「' + newName + '」已被占用' }, event);

    const doc = src.data[0];
    await db.collection('users').doc(doc._id).update({ data: { username: newName, updatedAt: db.serverDate() } });

    // 级联：把该账号的历史数据改挂到新账号名下
    const CASCADE = ['conversations', 'practice_packs', 'practice_mistakes', 'practice_done', 'practice_records'];
    const cascade = {};
    for (const col of CASCADE) {
      try {
        const r = await db.collection(col).where({ username: oldName }).limit(1000).get();
        for (const row of (r.data || [])) {
          await db.collection(col).doc(row._id).update({ data: { username: newName } });
        }
        cascade[col] = (r.data || []).length;
      } catch (e) { cascade[col] = -1; }
    }
    return httpify({ success: true, code: 200, message: '已改名：' + oldName + ' → ' + newName, data: { oldName, newName, cascade } }, event);
  }

  // 批量设置班级
  if (action === 'adminSetClass') {
    const users = params.users;
    if (!users || !Array.isArray(users) || !users.length) {
      return httpify({ success: false, code: 400, message: 'users 数组不能为空' }, event);
    }
    const results = [];
    for (const u of users) {
      try {
        const exist = await db.collection('users').where({ username: String(u.username || '').trim() }).limit(1).get();
        if (!exist.data || !exist.data.length) {
          results.push({ username: u.username, success: false, message: '用户不存在' });
          continue;
        }
        var clsArr = Array.isArray(u.classes) ? u.classes : [String(u.class || '').trim()];
        var uniq = [];
        clsArr.forEach(function(c){ c = String(c || '').trim(); if(c && uniq.indexOf(c) < 0) uniq.push(c); });
        await db.collection('users').doc(exist.data[0]._id).update({
          data: { classes: uniq, className: uniq[0] || '' }
        });
        results.push({ username: u.username, success: true, message: '班级已设置' });
      } catch (err) {
        results.push({ username: u.username, success: false, message: err.message });
      }
    }
    return httpify({ success: true, code: 200, message: '班级设置完成：成功 ' + results.filter(function(r) { return r.success; }).length + ' 个', results: results }, event);
  }

  // 删除账号
  if (action === 'adminDeleteUser') {
    const userId = params.userId;
    if (!userId) return httpify({ success: false, code: 400, message: '缺少 userId' }, event);
    await db.collection('users').doc(userId).remove();
    return httpify({ success: true, code: 200, message: '删除成功' }, event);
  }

  // 重置密码
  if (action === 'adminResetPassword') {
    const userId = params.userId;
    const newPassword = params.password || 'awe123456';
    if (!userId) return httpify({ success: false, code: 400, message: '缺少 userId' }, event);
    const hashed = bcrypt.hashSync(newPassword, 10);
    await db.collection('users').doc(userId).update({ data: { password: hashed } });
    return httpify({ success: true, code: 200, message: '密码已重置' }, event);
  }

  // 班级统计
  // 管理员上传表格识别（腾讯云 OCR，复用 generate 的 ocrImage 逻辑）
  if (action === 'adminOcr') {
    const dataUrl = params.dataUrl;
    if (!dataUrl || typeof dataUrl !== 'string') {
      return httpify({ success: false, code: 400, message: '缺少图片' }, event);
    }
    try {
      var base64 = dataUrl.indexOf('base64,') >= 0 ? dataUrl.split('base64,')[1] : dataUrl;
      var tencentcloud = require('tencentcloud-sdk-nodejs');
      var _ocrClient = new tencentcloud.ocr.v20181119.Client({
        credential: {
          secretId: process.env.TENCENTCLOUD_SECRETID,
          secretKey: process.env.TENCENTCLOUD_SECRETKEY,
          token: process.env.TENCENTCLOUD_SESSIONTOKEN || ''
        },
        region: 'ap-guangzhou'
      });
      var resp = await _ocrClient.GeneralBasicOCR({ ImageBase64: base64 });
      var dets = (resp && resp.TextDetections) || [];
      var text = dets.map(function(d){ return d.DetectedText || ''; }).filter(Boolean).join('\n');
      if (!text.trim()) return httpify({ success: false, code: 200, message: '图片未能识别出文字' }, event);
      return httpify({ success: true, code: 200, data: { text: text.trim() } }, event);
    } catch (err) {
      console.error('OCR 失败:', err);
      return httpify({ success: false, code: 500, message: '识别失败：' + (err.message || '') }, event);
    }
  }

  if (action === 'adminClassStats') {
    const res = await db.collection('users').where({ role: 'student' }).limit(1000).get();
    const classSet = {};
    (res.data || []).forEach(function(s) { if (s.className) classSet[s.className] = (classSet[s.className] || 0) + 1; });
    const list = Object.keys(classSet).map(function(n) { return { name: n, studentCount: classSet[n] }; });
    list.sort(function(a, b) { return b.studentCount - a.studentCount; });
    return httpify({ success: true, code: 200, data: { classes: list, total: (res.data || []).length } }, event);
  }

  return httpify({ success: false, code: 400, message: '未知管理员操作' }, event);
}

exports.main = async (event, context) => {
  // 处理 OPTIONS 预检请求
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  // 兼容 HTTP 调用和事件调用
  let params = event;
  if (event.body) {
    try {
      params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch (e) { params = {}; }
  }
  const { action, username, conversationId, text } = params;

  // 预热：秒回，不查库（用于前端烘热实例 / 定时保活）
  if (action === 'warmup') {
    return httpify({ success: true, code: 200, message: 'warm', data: { ts: Date.now() } }, event);
  }

  // 教师端请求：JWT 强校验
  if (action && action.indexOf('teacher') === 0) {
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
    return teacherHandler(params, auth, event);
  }

  // 管理员请求：JWT 强校验（仅 admin）
  if (action && action.indexOf('admin') === 0) {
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
    if (auth.role !== 'admin') {
      return httpify({ success: false, code: 403, message: '无权限访问管理后台' }, event);
    }
    return adminHandler(params, auth, event);
  }

  // 学生端请求：JWT 校验（防止越权读取/篡改他人会话数据）
  {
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
    if (username && auth.username !== username) {
      return httpify({ success: false, code: 403, message: '无权访问该账号数据' }, event);
    }
  }

  try {
    switch (action) {
      // ===== 会话 =====
      case 'listConversations': {
        if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
        const res = await db.collection('conversations')
          .where({ username: username })
          .orderBy('updatedAt', 'desc')
          .limit(50)
          .get();
        const list = (res.data || []).map(function(c) {
          const msgs = c.messages || [];
          const last = msgs[msgs.length - 1];
          return {
            id: c._id,
            title: c.title || '新对话',
            updatedAt: c.updatedAt || '',
            lastPreview: last ? String(last.content || last.query || '').slice(0, 60) : '',
            msgCount: msgs.length
          };
        });
        return httpify({ success: true, code: 200, message: 'ok', data: { conversations: list } }, event);
      }

      case 'createConversation': {
        if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
        const addRes = await db.collection('conversations').add({
          data: {
            username: username,
            title: '新对话',
            messages: [],
            createdAt: db.serverDate(),
            updatedAt: db.serverDate()
          }
        });
        return httpify({ success: true, code: 200, message: 'ok', data: { conversationId: addRes._id } }, event);
      }

      case 'getConversation': {
        if (!conversationId) return httpify({ success: false, code: 400, message: '缺少会话ID' }, event);
        const res = await db.collection('conversations').doc(conversationId).get();
        if (!res.data) return httpify({ success: false, code: 404, message: '会话不存在' }, event);
        return httpify({ success: true, code: 200, message: 'ok', data: { conversation: res.data } }, event);
      }

      case 'deleteConversation': {
        if (!conversationId) return httpify({ success: false, code: 400, message: '缺少会话ID' }, event);
        await db.collection('conversations').doc(conversationId).remove();
        return httpify({ success: true, code: 200, message: '已删除' }, event);
      }

      // ===== 记忆：对话摘要 + 用户画像（长期记忆） =====
      case 'getProfile': {
        if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
        const uRes = await db.collection('users').where({ username: username }).limit(1).get();
        const me = (uRes.data && uRes.data.length && uRes.data[0]) || null;
      const memory = (me && me.memory) || null;
        const convRes = await db.collection('conversations').where({ username: username }).limit(50).get();
        const summarized = (convRes.data || []).filter(c => c.summary).map(c => ({
          id: c._id, title: c.title || '新对话', msgCount: (c.messages || []).length,
          summary: c.summary
        }));
        return httpify({ success: true, code: 200, message: 'ok', data: {
        username: username,
        memory: memory,
        summarizedConversations: summarized,
        avatarId: (me && me.avatarId === 'girl') ? 'girl' : 'boy',
        avatarLines: (me && Array.isArray(me.avatarLines)) ? me.avatarLines : [],
        avatarSize: (me && me.avatarSize) ? me.avatarSize : 150,
        avatarUrl: (me && me.avatarUrl) ? me.avatarUrl : ''
      } }, event);
      }
      case 'changePassword': {
        // 自助改密码：学生/教师/管理员都可用，必须本人 token
        if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
        let cpToken = params.token || '';
        if (event.headers && (event.headers.Authorization || event.headers.authorization)) {
          cpToken = String(event.headers.Authorization || event.headers.authorization).replace(/^Bearer\s+/i, '');
        }
        const cpAuth = verifyToken(cpToken);
        if (!cpAuth) return httpify({ success: false, code: 401, message: '登录状态失效，请重新登录' }, event);
        if (cpAuth.username !== username) return httpify({ success: false, code: 403, message: '无权修改他人密码' }, event);

        const oldPwd = String(params.oldPassword || '');
        const newPwd = String(params.newPassword || '');
        if (!oldPwd) return httpify({ success: false, code: 400, message: '请输入原密码' }, event);
        if (newPwd.length < 6) return httpify({ success: false, code: 400, message: '新密码至少 6 位' }, event);
        if (newPwd === oldPwd) return httpify({ success: false, code: 400, message: '新密码不能与原密码相同' }, event);

        const cpWho = await db.collection('users').where({ username: username }).limit(1).get();
        if (!cpWho.data || !cpWho.data.length) return httpify({ success: false, code: 404, message: '用户不存在' }, event);
        const cpUser = cpWho.data[0];
        if (!bcrypt.compareSync(oldPwd, String(cpUser.password || ''))) {
          return httpify({ success: false, code: 400, message: '原密码不正确' }, event);
        }
        await db.collection('users').doc(cpUser._id).update({
          data: { password: bcrypt.hashSync(newPwd, 10), passwordChangedAt: db.serverDate() }
        });
        return httpify({ success: true, code: 200, message: '密码已修改，请用新密码重新登录' }, event);
      }
      case 'uploadAvatar': {
    if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
    const raw = String(params.image || '');
    const m = raw.match(/^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) return httpify({ success: false, code: 400, message: '图片格式不支持（仅 png/jpg/webp）' }, event);
    const ext = (m[1] === 'jpeg') ? 'jpg' : m[1];
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > 900 * 1024) return httpify({ success: false, code: 413, message: '图片太大，请压缩后再传' }, event);

    const who = await db.collection('users').where({ username: username }).limit(1).get();
    if (!who.data || !who.data.length) return httpify({ success: false, code: 404, message: '用户不存在' }, event);

    // 每日上传限额（默认 10 次），防止被当成免费图床刷
    const LIMIT = Number(process.env.AVATAR_DAILY_LIMIT || 10);
    const DAY = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const prevUsed = who.data[0].avatarUpload || {};
    const used = (prevUsed.date === DAY) ? Number(prevUsed.count || 0) : 0;
    if (used >= LIMIT) {
      return httpify({ success: false, code: 429, message: '今天改头像的次数用完了（每天 ' + LIMIT + ' 次），明天再来' }, event);
    }

    const COS = require('cos-nodejs-sdk-v5');
    const cos = new COS({
      SecretId: process.env.COS_AUDIO_SECRET_ID || process.env.COS_VECTORS_SECRET_ID,
      SecretKey: process.env.COS_AUDIO_SECRET_KEY || process.env.COS_VECTORS_SECRET_KEY
    });
    const key = 'avatars/' + encodeURIComponent(username) + '/' + Date.now() + '.' + ext;
    await new Promise(function (resolve, reject) {
      cos.putObject({
        Bucket: process.env.COS_AUDIO_BUCKET || 'raysun-audio-1339311273',
        Region: process.env.COS_AUDIO_REGION || 'ap-beijing',
        Key: key,
        Body: buf,
        ContentType: 'image/' + m[1],
        CacheControl: 'public, max-age=31536000, immutable'
      }, function (err, data) { err ? reject(err) : resolve(data); });
    });

    const url = 'https://' + (process.env.COS_AUDIO_BUCKET || 'raysun-audio-1339311273') + '.cos.' +
                (process.env.COS_AUDIO_REGION || 'ap-beijing') + '.myqcloud.com/' + key;
    const oldUrl = String(who.data[0].avatarUrl || '');
    await db.collection('users').doc(who.data[0]._id).update({
      data: { avatarUrl: url, avatarUpload: { date: DAY, count: used + 1 } }
    });

    // 顺手删掉上一张，避免桶里越堆越多
    if (oldUrl && oldUrl.indexOf('/avatars/') >= 0 && oldUrl !== url) {
      const oldKey = oldUrl.slice(oldUrl.indexOf('/avatars/') + 1);
      try {
        await new Promise(function (resolve) {
          cos.deleteObject({
            Bucket: process.env.COS_AUDIO_BUCKET || 'raysun-audio-1339311273',
            Region: process.env.COS_AUDIO_REGION || 'ap-beijing',
            Key: oldKey
          }, function () { resolve(); });
        });
      } catch (e) { /* 删旧图失败不影响本次上传 */ }
    }

    return httpify({ success: true, code: 200, message: '已上传', data: {
      url: url, bytes: buf.length, todayUsed: used + 1, dailyLimit: LIMIT
    } }, event);
  }
  case 'setAvatar': {
    if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
    const avatarId = (params.avatarId === 'girl') ? 'girl' : 'boy';
    const lines = Array.isArray(params.lines)
      ? params.lines.map(function(x){ return String(x == null ? '' : x).trim(); }).filter(Boolean).slice(0, 5)
      : [];
    const target = await db.collection('users').where({ username: username }).limit(1).get();
    if (!target.data || !target.data.length) {
      return httpify({ success: false, code: 404, message: '用户不存在' }, event);
    }
    const size = Math.min(220, Math.max(96, Number(params.size) || 150));
    const url = (typeof params.url === 'string') ? params.url.trim().slice(0, 500) : undefined;
    const patch = { avatarId: avatarId, avatarLines: lines, avatarSize: size };
    if (url !== undefined) patch.avatarUrl = url;
    await db.collection('users').doc(target.data[0]._id).update({ data: patch });
    return httpify({ success: true, code: 200, message: '已保存', data: { avatarId: avatarId, lines: lines, size: size, url: url || '' } }, event);
  }
  case 'summarize': {
        if (!username || !conversationId) return httpify({ success: false, code: 400, message: '缺少参数' }, event);
        const convRes = await db.collection('conversations').doc(conversationId).get();
        if (!convRes.data || convRes.data.username !== username) {
          return httpify({ success: false, code: 404, message: '会话不存在' }, event);
        }
        const conv = convRes.data;
        const msgs = conv.messages || [];
        const oldCnt = (conv.summary && conv.summary.msgCount) || 0;
        if (msgs.length < 3) {
          return httpify({ success: true, code: 200, message: '消息太少，跳过总结', data: { skipped: true, reason: 'too_few' } }, event);
        }
        if (conv.summary && msgs.length <= oldCnt) {
          return httpify({ success: true, code: 200, message: '已是最新，跳过总结', data: { skipped: true, reason: 'no_new' } }, event);
        }
        const summary = await extractSummary(msgs);
        if (summary) {
          await db.collection('conversations').doc(conversationId).update({
            data: { summary: summary, updatedAt: db.serverDate() }
          });
          await mergeMemory(username, summary);
        }
        return httpify({ success: true, code: 200, message: summary ? '已总结并合并画像' : '总结失败(模型异常)', data: { summary: summary || null } }, event);
      }

      // ===== 记忆 =====
      case 'listMemories': {
        if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
        const res = await db.collection('memories').where({ username: username }).limit(1).get();
        const entries = (res.data && res.data.length && res.data[0].entries) || [];
        return httpify({ success: true, code: 200, message: 'ok', data: { memories: entries } }, event);
      }

      case 'addMemory': {
        if (!username || !text || !text.trim()) return httpify({ success: false, code: 400, message: '缺少记忆内容' }, event);
        const res = await db.collection('memories').where({ username: username }).limit(1).get();
        if (res.data && res.data.length) {
          const doc = res.data[0];
          const entries = (doc.entries || []).concat([{ text: String(text).trim(), createdAt: new Date() }]).slice(-50);
          await db.collection('memories').doc(doc._id).update({ data: { entries: entries, updatedAt: db.serverDate() } });
        } else {
          await db.collection('memories').add({
            data: { username: username, entries: [{ text: String(text).trim(), createdAt: new Date() }], createdAt: db.serverDate() }
          });
        }
        return httpify({ success: true, code: 200, message: '已添加' }, event);
      }

      case 'deleteMemory': {
        if (!username || !text) return httpify({ success: false, code: 400, message: '缺少记忆内容' }, event);
        const res = await db.collection('memories').where({ username: username }).limit(1).get();
        if (res.data && res.data.length) {
          const doc = res.data[0];
          const entries = ((doc.entries || []).filter(function(e) { return e && e.text !== text; }));
          await db.collection('memories').doc(doc._id).update({ data: { entries: entries, updatedAt: db.serverDate() } });
        }
        return httpify({ success: true, code: 200, message: '已删除' }, event);
      }

      default:
        return httpify({ success: false, code: 400, message: '未知操作: ' + action }, event);
    }
  } catch (err) {
    console.error('account 错误:', err);
    return httpify({ success: false, code: 500, message: '操作失败：' + err.message }, event);
  }
};
