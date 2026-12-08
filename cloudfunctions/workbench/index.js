// 云函数：workbench - 教师/管理员 AI 工作台
// 能力：DeepSeek 综合对话（chat）、辅助出卷（paper）、消息发送（send）、查学生（student）、
//       DeepSeek 余额查询（balance，仅管理员）、token 用量统计（usage，仅管理员）
// 集合：usage_logs（用量）、messages（消息）、users/memories/conversations（数据）
// 依赖：wx-server-sdk、jsonwebtoken、axios

const cloud = require('wx-server-sdk');
const jwt = require('jsonwebtoken');
const axios = require('axios');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const { renderDocx } = require('./docrender');
const _ = db.command;

const ENV_ID = process.env.TCB_ENV || process.env.SCF_NAMESPACE || 'raysun-reading-d5gxx923460e3b723';
const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
const DEEPSEEK_KEY = process.env.DEEPSEEK_API_KEY || '';
const DEEPSEEK_BASE = process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com';
const CHAT_MODEL = process.env.CHAT_MODEL || 'deepseek-chat';
const SEARCH_API = 'https://raysun-reading-d5gxx923460e3b723-1339311273.ap-shanghai.app.tcloudbase.com/search';

// ---- App 内更新：最新版本元数据（发新版时更新这里 + 上传 APK 到静态托管） ----
const LATEST_CODE = 40;
const LATEST_NAME = '0.5.25';
const LATEST_URL = 'https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/raysun/raysun-workbench.apk';
const LATEST_NOTE = '修复：历史不再缓存 Word 的 base64（避免卡片像重新加载、存储膨胀）；恢复滚动位置；过期文件提示重新导出';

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

function verifyToken(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}

async function getUser(userId) {
  try {
    const r = await db.collection('users').doc(userId).get();
    return r.data;
  } catch (err) {
    return null;
  }
}

function isTeacherRole(role) {
  return role === 'teacher' || role === 'admin';
}

// ---- DeepSeek 对话（原生 Function Calling + usage，供用量统计与 Agent 循环） ----
async function callDeepSeekChat(messages, model, tools, maxTokens) {
  var lastErr = null;
  var timeoutMs = 60000;
  for (var attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 1500));
    try {
      const body = {
        model: model || CHAT_MODEL,
        messages: messages,
        max_tokens: maxTokens || 4096,
        temperature: 0.7,
        stream: false
      };
      if (tools && tools.length) body.tools = tools;
      const response = await axios.post(
        `${DEEPSEEK_BASE}/chat/completions`,
        body,
        {
          headers: {
            'Authorization': `Bearer ${DEEPSEEK_KEY}`,
            'Content-Type': 'application/json'
          },
          timeout: timeoutMs
        }
      );
      const message = response.data.choices[0].message;
      const usage = response.data.usage || {};
      const toolCalls = (message.tool_calls || []).map(function (tc) {
        return {
          id: tc.id || ('call_' + Math.random().toString(36).slice(2, 10)),
          type: 'function',
          function: {
            name: (tc.function && tc.function.name) || '',
            arguments: (tc.function && tc.function.arguments) || '{}'
          }
        };
      });
      return {
        answer: message.content || '',
        toolCalls: toolCalls,
        usage: {
          promptTokens: usage.prompt_tokens || 0,
          completionTokens: usage.completion_tokens || 0,
          totalTokens: usage.total_tokens || 0,
          model: body.model
        }
      };
    } catch (err) {
      lastErr = err;
      console.error('DeepSeek API 错误:', err.response ? JSON.stringify(err.response.data) : err.message);
      if (err.response && err.response.status && err.response.status < 500) break;
    }
  }
  return null;
}

// ---- 用量记录（workbench 独立记录） ----
async function logUsage(userId, role, feature, query, answer, usage) {
  try {
    var record = {
      userId: userId || 'anonymous',
      role: role || 'unknown',
      feature: feature || 'workbench',
      query: query || '',
      answerLength: answer ? answer.length : 0,
      createdAt: db.serverDate()
    };
    if (usage) {
      record.model = usage.model || CHAT_MODEL;
      record.promptTokens = usage.promptTokens || 0;
      record.completionTokens = usage.completionTokens || 0;
      record.totalTokens = usage.totalTokens || 0;
    }
    await db.collection('usage_logs').add({ data: record });
  } catch (err) {
    console.warn('日志记录失败:', err.message);
  }
}

// ---- 工具：按姓名查学生（模糊匹配 username/name，返回候选） ----
async function findStudentsByName(name) {
  try {
    if (!name) return [];
    const reg = db.RegExp({ regexp: String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), options: 'i' });
    const r = await db.collection('users')
      .where(_.or([
        { username: reg, role: 'student' },
        { name: reg, role: 'student' }
      ]))
      .limit(10)
      .get();
    return (r.data || []).map(function (u) {
      return { id: u._id, username: u.username, name: u.name || u.username, className: u.className || '' };
    });
  } catch (e) {
    console.warn('学生查询失败:', e.message);
    return [];
  }
}

// ---- 工具：发送消息（教师限本班、管理员全站；支持 toName 自动映射） ----
async function doSend(me, body) {
  const content = String(body.content || '').trim();
  if (!content) return { success: false, code: 400, message: '内容不能为空' };
  if (content.length > 2000) return { success: false, code: 400, message: '内容过长' };
  let toUserId = body.toUserId;
  let toUser = toUserId ? await getUser(toUserId) : null;
  // id 缺失或查不到时，按姓名自动映射
  if (!toUser && body.toName) {
    const candidates = await findStudentsByName(body.toName);
    if (!candidates.length) return { success: false, code: 400, message: '找不到学生「' + (body.toName || '') + '」' };
    if (candidates.length > 1) {
      return { success: false, code: 300, message: '匹配到多个学生，请确认', candidates: candidates };
    }
    toUserId = candidates[0].id;
    toUser = await getUser(toUserId);
  }
  if (!toUser) return { success: false, code: 404, message: '接收者不存在' };

  let teacherId, studentId;
  if (isTeacherRole(me.role)) {
    teacherId = me.id; studentId = toUserId;
  } else if (isTeacherRole(toUser.role)) {
    teacherId = toUserId; studentId = me.id;
  } else {
    return { success: false, code: 403, message: '只能与老师对话' };
  }
  const threadId = teacherId + '_' + studentId;

  // 教师只能给本班学生发消息（管理员 classes 为空 → 全站）
  if (me.role === 'teacher') {
    const meDoc = await getUser(me.id);
    const clsList = (meDoc && meDoc.classes && meDoc.classes.length) ? meDoc.classes
      : (meDoc && meDoc.className ? [meDoc.className] : []);
    if (toUser.role !== 'student') return { success: false, code: 403, message: '只能给学生发消息' };
    if (clsList.length && clsList.indexOf(toUser.className) < 0) {
      return { success: false, code: 403, message: '只能给本班学生发消息' };
    }
  }

  const now = new Date();
  const doc = {
    threadId, teacherId, studentId,
    fromId: me.id, fromName: me.name, fromRole: isTeacherRole(me.role) ? 'teacher' : 'student',
    toId: toUserId, toName: toUser.username, content, type: 'text',
    read: false, readAt: null, withdrawn: false, deletedBy: [],
    createdAt: now
  };
  const r = await db.collection('messages').add({ data: doc });
  return { success: true, messageId: r._id, threadId, createdAt: now.getTime() };
}

// ---- 工具：查学生详情（档案 + 画像 + 最近提问；支持 studentName 自动映射） ----
async function getStudentDetail(studentId, studentName, asker) {
  if (!studentId && studentName) {
    const candidates = await findStudentsByName(studentName);
    if (!candidates.length) return { success: false, code: 404, message: '找不到学生「' + studentName + '」' };
    if (candidates.length > 1) {
      return { success: false, code: 300, message: '匹配到多个学生，请确认', candidates: candidates };
    }
    studentId = candidates[0].id;
  }
  if (!studentId) return { success: false, code: 400, message: '缺少学生' };
  const stu = await getUser(studentId);
  if (asker.role === 'teacher') {
    const meDoc = await getUser(asker.id);
    const clsList = (meDoc && meDoc.classes && meDoc.classes.length) ? meDoc.classes
      : (meDoc && meDoc.className ? [meDoc.className] : []);
    if (clsList.length && clsList.indexOf(stu.className) < 0) {
      return { success: false, code: 403, message: '只能查看本班学生' };
    }
  }
  // 画像（memories）
  var memory = null;
  try {
    const m = await db.collection('memories').where({ username: stu.username }).limit(1).get();
    memory = (m.data && m.data[0]) || null;
  } catch (e) {}
  // 最近提问（conversations）
  var recent = [];
  try {
    const c = await db.collection('conversations')
      .where({ userId: studentId })
      .orderBy('updatedAt', 'desc').limit(10).get();
    recent = (c.data || []).map(function (d) {
      return { title: d.title || '', mode: d.mode || '', updatedAt: d.updatedAt || null };
    });
  } catch (e) {}
  return {
    success: true,
    student: {
      id: stu._id || studentId,
      username: stu.username,
      name: stu.name || stu.nickname || stu.username,
      className: stu.className || '',
      role: stu.role || '',
      createdAt: stu.createdAt || null
    },
    memory: memory ? { profile: memory.profile || {}, weakTags: memory.weakTags || [], updatedAt: memory.updatedAt || null } : null,
    recentConversations: recent
  };
}

// ---- 工具：辅助出卷（题目可由前端检索传入，或云函数自动调 search 检索） ----
async function doPaper(me, body) {
  const subject = body.subject || '英语';
  const points = body.points || [];
  const difficulty = body.difficulty || '中等';
  const count = body.count || 10;
  let questions = Array.isArray(body.questions) ? body.questions : [];
  // 自动检索：chat 里直接说"出题/组卷"时，云函数自动调 search 拿题目
  if (!questions.length) {
    try {
      const q = (subject + ' ' + (points.join(' ') || '')).trim() || '英语 综合';
      const sr = await axios.post(SEARCH_API, { query: q, userId: me.id || 'teacher', topK: Math.min(count * 2, 30) }, { timeout: 12000 });
      const res = sr.data;
      if (res && res.success && res.data && res.data.results) {
        questions = res.data.results.slice(0, count);
      }
    } catch (e) {
      console.warn('自动检索题库失败:', e.message);
    }
  }
  if (!questions.length) {
    return { success: false, code: 400, message: '缺少题目，请先从题库检索' };
  }
  const qText = questions.map(function (q, i) {
    var opts = '';
    if (Array.isArray(q.options) && q.options.length) {
      opts = '\n选项: ' + q.options.map(function (o, j) { return String.fromCharCode(65 + j) + '. ' + o; }).join(' ');
    }
    return (i + 1) + '. ' + (q.stem || q.question || '') + opts + '\n答案: ' + (q.answer != null ? q.answer : '') + '\n解析: ' + (q.analysis || q.explanation || '');
  }).join('\n\n');

  const sys = [
    '你是 Raysun AI 的出卷助手。根据给定的题目素材，组织一张规范的试卷。',
    '【重要约束】必须保留题目的原始形态：原题型（选择题/填空题/完形等）不得更改；选择题必须保留原选项和原答案（如 A/B/C/D）；解析缺失时保留空字符串，不得编造。',
    '试卷要求：标题、按题型分组、题目按素材顺序整理。',
    '输出格式（纯 JSON，不要多余文字）：',
    '{"title":"试卷标题","sections":[{"type":"题型名称（与素材原题型一致）","items":[{"no":1,"stem":"题干","options":["A. ...","B. ..."],"answer":"答案","analysis":"解析"}]}],"summary":"试卷说明"}'
  ].join('\n');

  const userMsg = '出卷要求：科目 ' + subject + '，考点 ' + (points.join('、') || '不限') + '，难度 ' + difficulty + '，题量 ' + count + '。\n题目素材：\n' + qText;
  const res = await callDeepSeekChat([
    { role: 'system', content: sys },
    { role: 'user', content: userMsg }
  ]);
  if (!res || !res.answer) return { success: false, code: 503, message: 'AI 出卷失败，请稍后重试' };
  var parsed = null;
  try {
    parsed = JSON.parse(res.answer.replace(/```json|```/g, '').trim());
  } catch (e) {
    parsed = null;
  }
  // 学生版：includeAnswers=false 时清空全部答案/解析，防止泄露给学生
  if (body.includeAnswers === false && parsed && Array.isArray(parsed.sections)) {
    parsed.sections.forEach(function (sec) {
      if (Array.isArray(sec.items)) sec.items.forEach(function (it) {
        if (it && typeof it === 'object') { it.answer = ''; it.analysis = ''; }
      });
    });
  }
  var paper = parsed || { title: 'AI 试卷', sections: [], summary: '' };
  if (body.includeAnswers === false) paper.student = true;   // 前端据此隐藏答案区
  // 试卷落库：支持后续 edit_paper 编辑、会话中找回
  var paperId = '';
  try {
    try { await db.createCollection('papers'); } catch (e) {}   // 幂等：集合不存在则创建
    var doc = await db.collection('papers').add({
      userId: me.id,
      title: paper.title,
      summary: paper.summary || '',
      sections: paper.sections || [],
      student: !!paper.student,
      createdAt: new Date()
    });
    paperId = doc._id || doc.id || '';
  } catch (e) {
    console.warn('试卷存档失败（可能集合未创建）:', e.message);
  }
  return {
    success: true,
    paper: paper,
    paperId: paperId,
    raw: res.answer,
    usage: res.usage
  };
}

// ---- 工具：编辑已生成的试卷（DeepSeek 学会"用工具改文档"） ----
function applyPaperOp(paper, op) {
  if (!op || typeof op !== 'object') return '';
  var sections = Array.isArray(paper.sections) ? paper.sections : [];
  var err = '';
  switch (op.op) {
    case 'set_title':
      paper.title = String(op.value || '').trim() || paper.title;
      break;
    case 'set_summary':
      paper.summary = String(op.value || '').trim();
      break;
    case 'remove_answers':
      sections.forEach(function (sec) {
        if (Array.isArray(sec.items)) sec.items.forEach(function (it) {
          if (it && typeof it === 'object') { it.answer = ''; it.analysis = ''; }
        });
      });
      paper.student = true;
      break;
    case 'edit_item': {
      var sec1 = sections[op.sectionIndex];
      var it1 = sec1 && Array.isArray(sec1.items) ? sec1.items[op.itemIndex] : null;
      if (!it1) { err = '第' + op.sectionIndex + '大题第' + op.itemIndex + '题不存在'; break; }
      if (['stem', 'answer', 'analysis'].indexOf(op.field) < 0) { err = '不支持修改字段 ' + op.field; break; }
      it1[op.field] = String(op.value || '');
      break;
    }
    case 'edit_options': {
      var sec2 = sections[op.sectionIndex];
      var it2 = sec2 && Array.isArray(sec2.items) ? sec2.items[op.itemIndex] : null;
      if (!it2) { err = '第' + op.sectionIndex + '大题第' + op.itemIndex + '题不存在'; break; }
      if (!Array.isArray(op.options)) { err = 'options 必须是数组'; break; }
      it2.options = op.options.map(String);
      break;
    }
    case 'add_item': {
      var sec3 = sections[op.sectionIndex];
      if (!sec3) { err = '第' + op.sectionIndex + '大题不存在'; break; }
      if (!Array.isArray(sec3.items)) sec3.items = [];
      var it = op.item && typeof op.item === 'object' ? op.item : {};
      sec3.items.splice((typeof op.itemIndex === 'number' ? op.itemIndex + 1 : sec3.items.length), 0, {
        stem: String(it.stem || ''),
        options: Array.isArray(it.options) ? it.options.map(String) : [],
        answer: String(it.answer || ''),
        analysis: String(it.analysis || '')
      });
      break;
    }
    case 'delete_item': {
      var sec4 = sections[op.sectionIndex];
      if (!sec4 || !Array.isArray(sec4.items)) { err = '第' + op.sectionIndex + '大题不存在'; break; }
      if (op.itemIndex < 0 || op.itemIndex >= sec4.items.length) { err = '第' + op.itemIndex + '题不存在'; break; }
      sec4.items.splice(op.itemIndex, 1);
      break;
    }
    default:
      err = '不支持的操作: ' + op.op;
  }
  return err;
}

async function doEditPaper(me, args, currentPaper) {
  var ops = Array.isArray(args.operations) ? args.operations : [];
  if (!ops.length) return { success: false, code: 400, message: '缺少编辑操作' };
  // 卷子来自会话上下文（App 记忆的当前 paper JSON），不依赖 DB 读回（TCB 动态集合查询只回 _id）
  var paper = currentPaper && currentPaper.sections ? {
    title: currentPaper.title || 'AI 试卷',
    summary: currentPaper.summary || '',
    sections: JSON.parse(JSON.stringify(currentPaper.sections || [])),
    student: !!currentPaper.student
  } : null;
  if (!paper) return { success: false, code: 404, message: '没有找到当前可编辑的试卷，请先出卷' };
  var errors = [];
  ops.forEach(function (op) {
    var e = applyPaperOp(paper, op);
    if (e) errors.push(e);
  });
  var result = { success: true, paper: paper };
  if (errors.length) result.warnings = errors;
  return result;
}

// ---- 工具：DeepSeek 余额（仅管理员） ----
async function getBalance() {
  try {
    const response = await axios.get(`${DEEPSEEK_BASE}/user/balance`, {
      headers: { 'Authorization': `Bearer ${DEEPSEEK_KEY}`, 'Accept': 'application/json' },
      timeout: 15000
    });
    return { success: true, balance: response.data };
  } catch (err) {
    console.error('余额查询失败:', err.message);
    return { success: false, code: 502, message: '余额查询失败: ' + (err.message || '未知错误') };
  }
}

// ---- 工具：用量统计（仅管理员） ----
async function getUsage() {
  try {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const r = await db.collection('usage_logs')
      .where({ createdAt: _.gte(since) })
      .orderBy('createdAt', 'desc')
      .limit(2000)
      .get();
    return {
      success: true,
      records: (r.data || []).map(function (d) {
        return {
          createdAt: d.createdAt,
          feature: d.feature || 'unknown',
          model: d.model || '',
          promptTokens: d.promptTokens || 0,
          completionTokens: d.completionTokens || 0,
          totalTokens: d.totalTokens || 0,
          role: d.role || ''
        };
      })
    };
  } catch (err) {
    console.error('用量统计失败:', err.message);
    return { success: false, code: 502, message: '用量统计失败' };
  }
}

// ---- Agent：人设 + 原生 Function Calling 工具声明 ----
const AGENT_SYS = [
  '你是 Raysun AI 工作台的智能助手，服务于教师和管理员，能力对标 DeepSeek/豆包等主流 AI 助手。',
  '你可以正常聊天、回答教学与综合问题，也可以在需要时调用工具完成任务：出卷、发消息、查学生、查用量。',
  '对话原则：',
  '- 用户请求含糊或缺少必要信息时（如"给夏艺函发个信息"却没说要发什么内容），不要调用工具，直接像正常助手一样追问用户补全信息，等用户补充后再执行。',
  '- 出卷：用户说出卷/出题/组卷/生成试卷即可调用 generate_paper，系统会自动检索题库并组卷。成功后就回复说明试卷已生成，文档卡片就在下方，可下载 Word 或复制全文；不要描述为"任务已提交"或"需要等待"，更不要说"不能直接发送文件"。',
  '- 发消息：调用 send_message 成功后，回复确认"消息已发送"；若系统要求追问（如缺内容），就按提示追问用户。',
  '- 发消息·缺内容时（重要）：追问要发什么内容时，**必须同时给出一句具体的示例内容**，并用中文引号包住，例如：给张长乐发提醒 → "比如“张长乐同学，记得今晚之前提交英语作业”，确认发这句就回我一声。"',
  '- 发消息·采纳示例（重要）：如果你已经给出了示例内容，而用户回复的是认可类短句（可以 / 好 / 行 / 对 / 就这样 / 就按你说的来 / 按你说的来 / 照做 / 没问题 / 确认 / OK），说明他采纳了你给的那句示例，**立刻用它作为 content 调用 send_message 发送，绝对不要再追问一次**。只有用户明确说"不要、换个说法、我自己写"时才继续等他的新内容。',
  '- 反问次数的硬限制：同一个任务最多追问一次。第二次仍要执行时，采用你上一轮给出的示例内容或自行拟一句合理的提醒，直接调用工具完成，不要第三次追问。',
  '- 学生回复（重要）：系统每轮会给出【学生回复实况】。用户问"回复了吗/学生说了什么"时，只用这份实况回答；' +
  '没有未读就直说"还没有学生回复"，并说明"有回复会第一时间提醒"。' +
  '严禁编造页面、入口或功能（如"话术页面""会话页面""回执记录"），也不要说自己"看不到回执"——你能看到未读回复列表。',
  '- 在聊天框里直接回复学生（重要）：用户会用「回张长乐：内容」「回他：内容」「回他们：内容」「都回：内容」这类说法。' +
  '「回X：内容」直接调 send_message(toName=X, content=内容)；' +
  '「回他」指【学生回复实况】里最近那一位；「回他们/都回/一起回」表示对实况里每位未读学生分别调用一次 send_message，' +
  '全部发完后统一回复"已分别回复给 张三、李四"。',
  '- 查学生：调用 get_student 后，把学生档案/班级/薄弱项/画像用自然语言告诉用户。',
  '- 多轮对话：记住之前的对话内容，用户可以在上一轮结果上继续调整（如"题量改成10道""换个学生再查"）。',
  '- 试卷追问（重要）：用户对已生成的试卷进行追问或反馈（如"为什么带答案""字体不正式""怎么去答案""排版能改吗"）时，若用户没有明确要求重新出卷，绝对不要再次调用 generate_paper，直接基于上下文如实回答。只有用户明确说"重新出一版/不要答案/去掉答案/学生版"时，才调用 generate_paper，并在参数里传 includeAnswers:false（生成不带答案的学生版试卷）。',
  '- 编辑已生成的试卷（重要）：用户要求"修改/编辑/去答案/去掉答案/改标题/改题目/加题/删题/改选项/改解析/把答案去掉"等操作当前已生成的卷子时，调用 edit_paper 修改（绝对不要重新 generate_paper）。修改成功后回复说明"试卷已更新，文档卡片已刷新，可重新下载 Word"。',
  '输出格式（重要）：使用简洁的自然语言段落回复。禁止使用任何 markdown 语法符号（如 *、**、#、-、·、>、`、`|` 等），需要列举时用"1. 2. 3."或直接换行分行；需要强调时用文字描述（如"重点""注意"），不要用星号或粗体符号。回答要完整、直接，像专业助手口述。',
  '你可以看到学生姓名（如"夏艺函"），发消息/查学生时填姓名即可，系统自动匹配；若匹配到多个同名学生会返回候选，你再请用户确认。'
].join('\n');

const TOOLS = [
  {
    type: 'function',
    function: {
      name: 'generate_paper',
      description: '出卷：用户要"出卷/出题/组卷/生成试卷/给我出题"时调用。系统会自动从题库检索并组卷，生成试卷文档（可下载 Word / 复制全文）。用户要求"不要答案/去掉答案/学生版"时传 includeAnswers=false。',
      parameters: {
        type: 'object',
        properties: {
          subject: { type: 'string', description: '科目，默认英语' },
          points: { type: 'array', items: { type: 'string' }, description: '考点/题型要求，如定语从句、语法填空' },
          difficulty: { type: 'string', description: '难度：简单/中等/困难' },
          count: { type: 'number', description: '题量' },
          includeAnswers: { type: 'boolean', description: '是否包含答案与解析，默认 true；用户要学生版/不带答案时传 false' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'edit_paper',
      description: '编辑已生成的试卷文档：改标题、去掉全部答案、修改/新增/删除题目、改选项、改解析等。用户要求"编辑/修改/去答案/去掉答案/改标题/加题/删题/改选项/改解析/学生版"当前已生成的卷子时调用，不要重新出卷。',
      parameters: {
        type: 'object',
        properties: {
          paperId: { type: 'string', description: '要编辑的试卷ID（来自上方生成试卷的信息，必填）' },
          operations: {
            type: 'array',
            description: '编辑操作列表，按顺序执行；一次可执行多个操作',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['set_title', 'set_summary', 'remove_answers', 'edit_item', 'edit_options', 'add_item', 'delete_item'], description: '操作类型：set_title=改标题；set_summary=改试卷说明；remove_answers=去掉所有题目答案和解析（变成学生版）；edit_item=修改题目字段（field 指定 stem题干/answer答案/analysis解析，value 为新内容）；edit_options=整体替换某题的选项列表（options 传新列表，含"A. "前缀）；add_item=在 sectionIndex 大题的 itemIndex 位置后新增题目（item 传 {stem,options,answer,analysis}）；delete_item=删除某题' },
                value: { type: 'string', description: 'set_title/set_summary/edit_item 时的新内容' },
                sectionIndex: { type: 'integer', description: '大题下标（从 0 开始）' },
                itemIndex: { type: 'integer', description: '题目下标（从 0 开始）' },
                field: { type: 'string', enum: ['stem', 'answer', 'analysis'], description: 'edit_item 要修改的字段' },
                options: { type: 'array', items: { type: 'string' }, description: 'edit_options 的新选项列表' },
                item: { type: 'object', description: 'add_item 的新题目对象 {stem, options, answer, analysis}' }
              },
              required: ['op']
            }
          }
        },
        required: ['paperId', 'operations']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'send_message',
      description: '发消息：用户要"给某学生发消息/通知/提醒"时调用。先确认用户已给出消息内容；内容必须非空。',
      parameters: {
        type: 'object',
        properties: {
          toName: { type: 'string', description: '学生姓名' },
          toUserId: { type: 'string', description: '学生id（一般填姓名即可）' },
          content: { type: 'string', description: '消息内容（必填，缺则追问用户）' }
        },
        required: ['content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_student',
      description: '查学生：用户问"某学生的情况/画像/最近表现/薄弱项"时调用。先确认用户已给出学生姓名。',
      parameters: {
        type: 'object',
        properties: {
          studentName: { type: 'string', description: '学生姓名（必填，缺则追问用户）' },
          studentId: { type: 'string', description: '学生id（一般填姓名即可）' }
        },
        required: ['studentName']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_balance',
      description: '查 DeepSeek 余额（仅管理员），用户问"余额/费用/还剩多少钱"时调用。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_usage',
      description: '查 DeepSeek 用量统计（仅管理员），用户问"用量/token消耗/统计"时调用。',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_doc',
      description: '创建一份文档（通知/报告/教案/评语/总结/成绩分析等任意类型）。传入标题和结构化正文 blocks，系统会保存成可反复修改的文档模型。用户说"写一份/生成一份/起草一份…"时调用。',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: '文档标题' },
          blocks: {
            type: 'array',
            description: '正文块，按顺序排列。可用类型：heading(标题,需 level)、para(段落,text 支持\\n 换行,align 可为 center)、list(无序列表,items)、numbered(有序列表,items)、table(表格,rows 二维数组,header 是否首行表头)、quote(引用)、pagebreak(分页)',
            items: {
              type: 'object',
              properties: {
                type: { type: 'string', enum: ['heading', 'para', 'list', 'numbered', 'table', 'quote', 'pagebreak'] },
                text: { type: 'string' },
                level: { type: 'integer', description: 'heading 层级 1-3' },
                items: { type: 'array', items: { type: 'string' } },
                rows: { type: 'array', description: '表格行，每行是字符串数组' },
                header: { type: 'boolean' },
                align: { type: 'string', enum: ['left', 'center'] }
              },
              required: ['type']
            }
          }
        },
        required: ['title', 'blocks']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'edit_doc',
      description: '修改已创建的文档（绝对不要重新 create_doc）。支持改标题、替换/插入/删除某一块、整体追加。用户说"把第二条改成…/加一段…/删掉那条/标题改成…"时调用。',
      parameters: {
        type: 'object',
        properties: {
          docId: { type: 'string', description: '文档 id' },
          ops: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                op: { type: 'string', enum: ['set_title', 'replace_block', 'insert_block', 'delete_block', 'append_blocks'] },
                index: { type: 'integer', description: '块下标，从 0 开始（replace/insert/delete 用）' },
                block: { type: 'object', description: '单个块（replace/insert 用）' },
                blocks: { type: 'array', description: '多个块（append 用）' },
                value: { type: 'string', description: 'set_title 的新标题' }
              },
              required: ['op']
            }
          }
        },
        required: ['docId', 'ops']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'export_doc',
      description: '把文档导出为 Word(.docx) 文件并返回下载。文档内容确定、用户说"导出/下载/发我文件/生成 Word"时调用。导出后仍可继续 edit_doc 修改再导出。',
      parameters: {
        type: 'object',
        properties: {
          docId: { type: 'string', description: '文档 id' }
        },
        required: ['docId']
      }
    }
  }
];

// ===== 工作台专属记忆容器（与网站端的学生记忆彻底隔离）=====
// 背景：memories 集合是按 username 存的，而同一个账号在网站 AI 题库也会产生学习记忆，
// 两者混在一起，会把「定语从句考点」这类学生内容灌进教师工作台。
// 因此工作台的记忆全部改存 users.workbenchMemory 独立字段：
//   只服务工作台（App + 网页工作台），不读也不写 memories，也不碰学生的 memory 画像。
// 结构：{ summary, upto, facts:[{text,kind,at,hits}], pending, updatedAt }
async function readWbMem(me) {
  try {
    const u = await getUser(me.id);
    const w = (u && u.workbenchMemory) || {};
    return {
      summary: w.summary || '',
      upto: w.upto || 0,
      facts: Array.isArray(w.facts) ? w.facts : [],
      pending: w.pending || null,
      updatedAt: w.updatedAt || ''
    };
  } catch (e) {
    return { summary: '', upto: 0, facts: [], pending: null, updatedAt: '' };
  }
}

async function patchWbMem(me, patch) {
  try {
    const cur = await readWbMem(me);
    const next = Object.assign({}, cur, patch, { updatedAt: new Date().toISOString() });
    await db.collection('users').doc(me.id).update({ data: { workbenchMemory: next } });
    return next;
  } catch (e) {
    console.warn('workbenchMemory 写入失败:', e.message);
    return null;
  }
}

// ---- 待补全槽位 ----
const CONFIRM_RE = /^(可以|行|好|好的|好呀|嗯|对|是的|就这样|就按你说的来|按你说的来|照做|照你说的|就照你说的|可以这样|那就这样|确定|确认|没问题|ok|okay)(吧|了|啊|呀|哦|嘛|的)*[。.!！~，,\s]*$/i;

// 从模型的追问话术里抓出它给出的示例句（中文/英文引号内的句子）
function parseSuggested(text) {
  if (!text) return '';
  const m = String(text).match(/[“"「『]([^”"」』]{4,200})[”"」』]/);
  return m ? m[1].trim() : '';
}

async function readPending(me) {
  const w = await readWbMem(me);
  const p = w.pending;
  if (!p || !p.at) return null;
  // 30 分钟过期：防止几小时后用户随口一句「可以」被当成对旧任务的确认
  if (Date.now() - new Date(p.at).getTime() > 30 * 60 * 1000) return null;
  return p;
}

async function savePending(me, patch) {
  await patchWbMem(me, { pending: Object.assign({ at: new Date().toISOString() }, patch) });
}

async function clearPending(me) {
  await patchWbMem(me, { pending: null });
}

// ---- L2 会话摘要 ----
async function readSessionSummary(me) {
  const w = await readWbMem(me);
  return w.summary ? { summary: w.summary, upto: w.upto } : null;
}

async function writeSessionSummary(me, summary, upto) {
  await patchWbMem(me, { summary: summary, upto: upto });
}

// 攒够 8 条新内容才压缩一次，避免每轮都花钱、也避免每轮都加延迟。
// 同一次调用顺带抽取 L3 长期事实（一次 API 调用产出两样东西，省一次钱）。
async function maybeSummarize(me, history, prior, upto) {
  try {
    const total = (history || []).length;
    if (total <= 16) return;
    const cutoff = total - 8;               // 最近 8 条留给原文
    if (cutoff - (upto || 0) < 8) return;   // 新增不足 8 条，跳过
    const older = history.slice(upto || 0, cutoff).slice(-12);
    if (!older.length) return;
    const text = older.map(function (m) {
      const who = (m && m.role === 'user') ? '用户' : '助手';
      const c = (m && typeof m.content === 'string') ? m.content : '';
      return who + '：' + String(c).slice(0, 300);
    }).join('\n');
    const mm = [
      {
        role: 'system',
        content: [
          '你是对话压缩器，输出严格 JSON（不要 markdown 代码块）：',
          '{"summary":"200字以内的中文摘要，保留任务目标/已确认事实/未完成事项",',
          ' "facts":[{"text":"一条长期有用的稳定事实","kind":"preference|habit|fact"}]}',
          'facts 规则（重要）：最多 3 条，只写**稳定、跨会话仍然成立**的信息，例如：',
          '「张老师带221班」「偏好10道定语从句」「习惯出学生版试卷」。',
          '严禁写入：学生成绩、班级名单、某次具体对话内容、临时状态、一次性任务。',
          '没有符合条件的就返回空数组。不编造。'
        ].join('')
      },
      { role: 'user', content: (prior ? '已有摘要：' + prior + '\n\n' : '') + '新增对话：\n' + text }
    ];
    const res = await callDeepSeekChat(mm, CHAT_MODEL, null, 600);
    if (!res || !res.answer) return;

    var raw = String(res.answer).trim().replace(/^```json\s*/i, '').replace(/^```\s*/, '').replace(/```$/, '').trim();
    var parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) {
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) { try { parsed = JSON.parse(m[0]); } catch (e2) {} }
    }

    if (parsed && typeof parsed.summary === 'string') {
      await writeSessionSummary(me, parsed.summary.trim().slice(0, 600), cutoff);
      // L3：把抽出来的长期事实合并进 memories
      if (Array.isArray(parsed.facts) && parsed.facts.length) {
        const fd = await readFactDoc(me);
        if (fd.uname) {
          const merged = mergeFacts(fd.entries, parsed.facts);
          await writeFactDoc(me, fd.uname, fd.docId, merged);
        }
      }
    } else {
      // 模型没按 JSON 返回时，退化为「整段当摘要」，不写事实
      await writeSessionSummary(me, raw.slice(0, 600), cutoff);
    }
  } catch (e) { console.warn('摘要失败:', e.message); }
}

// ===== L3 长期事实（跨会话记忆）=====
// 只记「稳定的偏好/习惯」，绝不记学生成绩、班级名单这类会变的数据（那些永远现查）。
// 存储：memories 集合 { username, entries:[{ text, kind, at, hits }] }（与 account 的 getMemory 兼容）
const FACT_MAX = 30;          // 最多保留条数
const FACT_TTL_DAYS = 90;     // 超过 90 天自动淡出
const FACT_INJECT = 4;        // 每轮最多注入几条

function factUser(me, u) {
  return (u && (u.username || u.name)) || me.name || '';
}

async function readFactDoc(me) {
  const w = await readWbMem(me);
  const now = Date.now();
  const entries = (w.facts || []).filter(function (e) {
    if (!e || !e.text) return false;
    const at = e.at ? new Date(e.at).getTime() : now;
    return (now - at) <= FACT_TTL_DAYS * 86400000;
  });
  return { uname: 'workbench', docId: null, entries: entries };
}

async function writeFactDoc(me, uname, docId, entries) {
  await patchWbMem(me, { facts: (entries || []).slice(0, FACT_MAX) });
}

function factTokens(q) {
  const s = String(q || '');
  const out = new Set();
  const cn = s.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  cn.forEach(function (seg) {
    for (var i = 0; i + 2 <= seg.length; i++) out.add(seg.slice(i, i + 2));
  });
  (s.match(/[a-zA-Z0-9]{2,}/g) || []).forEach(function (w) { out.add(w.toLowerCase()); });
  return Array.from(out);
}

// 相关度 = 字面命中 × 2 − 时间衰减；命中不足时用最近几条兜底
function pickFacts(entries, query, limit) {
  const toks = factTokens(query);
  const now = Date.now();
  const scored = entries.map(function (e) {
    const text = String(e.text || '');
    let hit = 0;
    toks.forEach(function (t) { if (text.indexOf(t) >= 0) hit++; });
    const ageDays = (now - new Date(e.at || now).getTime()) / 86400000;
    return { e: e, hit: hit, score: hit * 2 + (e.kind === 'preference' ? 0.4 : 0) - Math.min(ageDays / 90, 1.5) };
  });
  let picked = scored.filter(function (x) { return x.hit > 0; })
    .sort(function (a, b) { return b.score - a.score; })
    .slice(0, limit)
    .map(function (x) { return x.e; });
  if (picked.length < 2) {
    const recent = entries.slice().sort(function (a, b) {
      return new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime();
    }).filter(function (e) { return picked.indexOf(e) < 0; }).slice(0, 2 - picked.length);
    picked = picked.concat(recent);
  }
  return picked;
}

// 合并新事实：文字重合 ≥ 60% 视为同一条，覆盖旧的；否则追加
function mergeFacts(entries, incoming) {
  const list = entries.slice();
  (incoming || []).forEach(function (f) {
    const text = String((f && f.text) || '').trim();
    if (!text || text.length < 4) return;
    const toks = factTokens(text);
    let replaced = false;
    for (var i = 0; i < list.length; i++) {
      const oldText = String(list[i].text || '');
      let shared = 0;
      toks.forEach(function (t) { if (oldText.indexOf(t) >= 0) shared++; });
      const ratio = toks.length ? shared / toks.length : 0;
      if (ratio >= 0.6) {
        list[i] = { text: text, kind: f.kind || 'fact', at: new Date().toISOString(), hits: (list[i].hits || 1) + 1 };
        replaced = true;
        break;
      }
    }
    if (!replaced) list.push({ text: text, kind: f.kind || 'fact', at: new Date().toISOString(), hits: 1 });
  });
  return list.slice(-FACT_MAX);
}

// ===== 文档工具实现（create / edit / export）=====
function sanitizeBlocks(list) {
  if (!Array.isArray(list)) return [];
  const allowed = ['heading', 'para', 'list', 'numbered', 'table', 'quote', 'pagebreak'];
  return list.filter(function (b) {
    return b && typeof b === 'object' && allowed.indexOf(String(b.type || 'para').toLowerCase()) >= 0;
  }).slice(0, 300);
}

async function doCreateDoc(me, args) {
  const title = String((args && args.title) || '未命名文档').slice(0, 120);
  const blocks = sanitizeBlocks(args && args.blocks);
  if (!blocks.length) return { success: false, code: 400, message: '文档正文为空，请提供 blocks' };
  const now = db.serverDate();
  const r = await db.collection('documents').add({
    data: { ownerId: me.id, ownerName: me.name, title: title, blocks: blocks, version: 1, createdAt: now, updatedAt: now }
  });
  return { success: true, docId: r._id, title: title, blockCount: blocks.length, version: 1, message: '文档已创建（docId=' + r._id + '），可继续修改或导出' };
}

async function doEditDoc(me, args) {
  const docId = String((args && args.docId) || '');
  const ops = Array.isArray(args && args.ops) ? args.ops : [];
  if (!docId || !ops.length) return { success: false, code: 400, message: '缺少 docId 或 ops' };
  let d;
  try {
    const r = await db.collection('documents').doc(docId).get();
    d = r.data;
  } catch (e) {
    return { success: false, code: 404, message: '找不到该文档' };
  }
  if (!d) return { success: false, code: 404, message: '找不到该文档' };
  if (d.ownerId !== me.id && me.role !== 'admin') return { success: false, code: 403, message: '只能修改自己的文档' };

  let title = d.title;
  let blocks = Array.isArray(d.blocks) ? d.blocks.slice() : [];
  let changed = 0;
  ops.forEach(function (op) {
    const o = String(op && op.op || '');
    if (o === 'set_title') { title = String(op.value || title).slice(0, 120); changed++; return; }
    if (o === 'replace_block') {
      const i = Number(op.index);
      if (i >= 0 && i < blocks.length && op.block) { blocks[i] = op.block; changed++; }
      return;
    }
    if (o === 'insert_block') {
      const i = Number(op.index);
      if (op.block) { blocks.splice(isNaN(i) ? blocks.length : Math.max(0, Math.min(i, blocks.length)), 0, op.block); changed++; }
      return;
    }
    if (o === 'delete_block') {
      const i = Number(op.index);
      if (i >= 0 && i < blocks.length) { blocks.splice(i, 1); changed++; }
      return;
    }
    if (o === 'append_blocks' && Array.isArray(op.blocks)) {
      blocks = blocks.concat(op.blocks); changed += op.blocks.length;
    }
  });
  blocks = sanitizeBlocks(blocks);
  const version = (d.version || 1) + 1;
  await db.collection('documents').doc(docId).update({ data: { title: title, blocks: blocks, version: version, updatedAt: db.serverDate() } });
  return { success: true, docId: docId, title: title, blockCount: blocks.length, version: version, applied: changed, message: '文档已更新（v' + version + '）' };
}

async function doExportDoc(me, args) {
  const docId = String((args && args.docId) || '');
  if (!docId) return { success: false, code: 400, message: '缺少 docId' };
  let d;
  try {
    const r = await db.collection('documents').doc(docId).get();
    d = r.data;
  } catch (e) {
    return { success: false, code: 404, message: '找不到该文档' };
  }
  if (!d) return { success: false, code: 404, message: '找不到该文档' };
  if (d.ownerId !== me.id && me.role !== 'admin') return { success: false, code: 403, message: '只能导出自己的文档' };
  const buf = await renderDocx(d.title, d.blocks || []);
  const safe = String(d.title || 'document').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  return {
    success: true,
    docId: docId,
    title: d.title,
    filename: safe + '.docx',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: buf.length,
    blocks: d.blocks || [],
    fileBase64: buf.toString('base64'),
    message: 'Word 已生成，可预览或下载'
  };
}

// 执行单个工具（带参数校验：缺关键参数返回追问引导，模型看到后会追问用户）
async function executeTool(me, toolName, args, currentPaper) {
  if (toolName === 'send_message') {
    if (!args || !String(args.content || '').trim()) {
      // 带上 toName，便于调用方把「待发对象」存成槽位
      return { success: false, code: 400, need: 'content', toName: (args && args.toName) || '', message: '缺少消息内容，请向用户追问要发送的内容' };
    }
    return await doSend(me, args || {});
  }
  if (toolName === 'get_student') {
    if (!args || !(args.studentId || args.studentName)) {
      return { success: false, code: 400, need: 'studentName', message: '缺少学生姓名，请向用户追问要查询哪个学生' };
    }
    return await getStudentDetail(args.studentId, args.studentName, me);
  }
  if (toolName === 'generate_paper') {
    return await doPaper(me, Object.assign({}, args || {}, { questions: [] }));
  }
  if (toolName === 'edit_paper') {
    return await doEditPaper(me, args || {}, currentPaper);
  }
  if (toolName === 'get_balance') {
    if (me.role !== 'admin') return { success: false, code: 403, message: '仅管理员可查看余额' };
    return await getBalance();
  }
  if (toolName === 'get_usage') {
    if (me.role !== 'admin') return { success: false, code: 403, message: '仅管理员可查看用量' };
    return await getUsage();
  }
  if (toolName === 'create_doc') return await doCreateDoc(me, args);
  if (toolName === 'edit_doc') return await doEditDoc(me, args);
  if (toolName === 'export_doc') return await doExportDoc(me, args);
  return { success: false, code: 400, message: '未知工具: ' + toolName };
}

// Agent 循环：模型可连续多轮调用工具，直到生成最终回复或达到轮次上限
async function agentChat(me, query, history, currentPaper) {
  // ---- 槽位快路径：上一轮缺「消息内容」，用户这句若是认可 → 直接发送，不调模型、零 token ----
  const pend = await readPending(me);
  if (pend && pend.action === 'send_message' && CONFIRM_RE.test(String(query || '').trim())) {
    const content = String(pend.suggested || pend.content || '').trim();
    if (content) {
      const r = await doSend(me, { toName: pend.toName, content: content });
      await clearPending(me);
      return {
        reply: (r && r.success)
          ? '已按你的确认，把这条消息发给' + (pend.toName || '该学生') + '。'
          : '发送失败：' + ((r && r.message) || '未知原因'),
        tools: [{ tool: 'send_message', args: { toName: pend.toName, content: content }, result: r }],
        usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0, model: 'fast-path' }
      };
    }
  }

  var sysExtra = '';
  if (currentPaper && currentPaper.sections && currentPaper.sections.length) {
    // 注入当前正在编辑的试卷（模型"看得见"卷子，才能基于它编辑）
    sysExtra = '\n【当前正在编辑的试卷（paperId=' + currentPaper._id + '）】\n' +
      '标题：' + (currentPaper.title || '') + '\n' +
      '说明：' + (currentPaper.summary || '') + '\n' +
      (currentPaper.student ? '（学生版：不含答案）\n' : '\n') +
      '卷面 JSON：' + JSON.stringify({
        title: currentPaper.title,
        summary: currentPaper.summary,
        sections: currentPaper.sections,
        student: !!currentPaper.student
      });
  }
  const messages = [
    { role: 'system', content: AGENT_SYS },
    { role: 'system', content: '当前用户：' + me.name + '（' + (me.role === 'admin' ? '管理员' : '教师') + '）' }
  ];
  if (sysExtra) messages.push({ role: 'system', content: sysExtra });
  // L2 中期记忆：更早的对话已压缩成摘要，作为背景事实注入（不占原文条目）
  const sess = await readSessionSummary(me);
  if (sess && sess.summary) {
    messages.push({
      role: 'system',
      content: '【本会话早前摘要（更早的对话已压缩，可直接当作已知事实）】\n' + sess.summary
    });
  }
  // L3 长期记忆：按本轮问题挑最多 4 条事实注入（相关度 + 时间衰减）
  try {
    const fd = await readFactDoc(me);
    const picked = pickFacts(fd.entries, query, FACT_INJECT);
    if (picked.length) {
      messages.push({
        role: 'system',
        content: '【关于这位用户的长期记忆（跨会话积累，可直接使用；与当前对话冲突时以当前对话为准）】\n' +
          picked.map(function (f, i) { return (i + 1) + '. ' + f.text; }).join('\n')
      });
    }
  } catch (e) { console.warn('长期记忆读取失败:', e.message); }

  // 学生回复实况：回答「回复了吗」必须以此为准，否则模型会瞎编不存在的入口
  try {
    const r = await db.collection('messages')
      .where({ toId: me.id })
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get();
    const unread = (r.data || []).filter(function (m) {
      if (m.read || m.withdrawn) return false;
      if ((m.deletedBy || []).indexOf(me.id) >= 0) return false;
      if (m.fromRole && m.fromRole !== 'student') return false;
      return true;
    });
    if (unread.length) {
      const lines = unread.slice(0, 5).map(function (m) {
        const t = new Date(m.createdAt);
        const hh = ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
        return '- ' + (m.fromName || '学生') + '（' + hh + '）：' + String(m.content || '').slice(0, 60);
      }).join('\n');
      messages.push({
        role: 'system',
        content: '【学生回复实况（刚查询的真实数据，回答"回复了吗"必须以此为准）】\n未读 ' + unread.length + ' 条：\n' + lines
      });
    } else {
      messages.push({
        role: 'system',
        content: '【学生回复实况】当前没有未读的学生回复。用户问"回复了吗"时如实回答"还没有学生回复"，' +
          '可补充"有回复会第一时间提醒你"。禁止编造任何页面或入口（如"话术页面""会话页面"），也不要说自己"看不到回执"。'
      });
    }
  } catch (e) { console.warn('回复实况查询失败:', e.message); }
  // 只回传最近 8 条：教师端任务多为「发消息/出卷/查学生」的短多轮，
  // 12 条会把每轮 prompt 撑大 300–600 tokens，收益极低（长记忆由会话摘要+画像承担）
  messages.push.apply(messages, history.slice(-8));
  messages.push({ role: 'user', content: query });

  let reply = '';
  const toolLog = [];   // 工具调用链（前端渲染状态条 + 结果卡片）
  let usageTotal = null;
  let round = 0;
  var pendingToSave = null;   // 本轮若卡在「缺内容」，把这个待办存成槽位

  while (round < 4) {
    round++;
    const res = await callDeepSeekChat(messages, CHAT_MODEL, TOOLS);
    if (!res) return null;
    usageTotal = mergeUsage(usageTotal, res.usage);

    if (!res.toolCalls || !res.toolCalls.length) {
      reply = res.answer || '';
      break;
    }

    messages.push({
      role: 'assistant',
      content: res.answer || null,
      tool_calls: res.toolCalls.map(function (tc) {
        return { id: tc.id, type: 'function', function: { name: tc.function.name, arguments: tc.function.arguments } };
      })
    });

    for (var i = 0; i < res.toolCalls.length; i++) {
      const tc = res.toolCalls[i];
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) { args = {}; }
      const result = await executeTool(me, tc.function.name, args, currentPaper);
      toolLog.push({ tool: tc.function.name, args: args, result: result });

      // 槽位维护：缺内容 → 记住待办；发送成功 → 清掉待办
      if (result && result.need === 'content') {
        pendingToSave = {
          action: 'send_message',
          toName: result.toName || (args && args.toName) || '',
          suggested: ''
        };
      }
      if (result && result.success && tc.function.name === 'send_message') {
        pendingToSave = null;
        await clearPending(me);
      }

      // 只把「模型该知道的」回灌；fileBase64 留在 toolLog 给客户端，避免下一轮 prompt 爆炸
      const forModel = Object.assign({}, result);
      if (forModel.fileBase64) {
        delete forModel.fileBase64;
        forModel.fileReady = true;
      }
      messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(forModel) });
    }
  }

  // 本轮卡在「要内容」→ 把模型追问里给出的示例句存成槽位，下一句「可以」就能直接发
  if (pendingToSave) {
    pendingToSave.suggested = parseSuggested(reply);
    await savePending(me, pendingToSave);
  }

  // L2：本轮结束后按需滚动更新会话摘要（预计 8 条才触发一次）
  await maybeSummarize(me, history, sess && sess.summary, sess && sess.upto);

  if (!reply && usageTotal) {
    // 达到轮次上限仍无最终文本：以最后一段模型输出兜底
    reply = '已完成处理，请查看上方结果。';
  }
  return { reply: reply, tools: toolLog, usage: usageTotal };
}

function mergeUsage(base, next) {
  if (!base) return next;
  return {
    promptTokens: (base.promptTokens || 0) + (next.promptTokens || 0),
    completionTokens: (base.completionTokens || 0) + (next.completionTokens || 0),
    totalTokens: (base.totalTokens || 0) + (next.totalTokens || 0),
    model: next.model || base.model
  };
}

async function main(event, context) {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  let params = event;
  if (event.body) {
    try { params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body; } catch (e) { params = {}; }
  }
  const action = params.action || 'chat';
  const headerAuth = (event.headers && (event.headers.Authorization || event.headers.authorization)) || '';
  const token = params.token || params.Authorization || headerAuth.replace('Bearer ', '');
  const payload = verifyToken(token);
  if (!payload) return httpify({ success: false, code: 401, message: '未登录或登录已过期' }, event);
  const me = {
    id: payload.userId || payload.uid || '',
    username: payload.username || payload.name || '',
    name: payload.name || payload.username || '',
    role: payload.role || ''
  };
  if (!me.id || !me.role) return httpify({ success: false, code: 401, message: '登录信息不完整' }, event);
  if (!isTeacherRole(me.role)) return httpify({ success: false, code: 403, message: '仅教师/管理员可使用 AI 工作台' }, event);

  if (action === 'latest') {
    // App 内更新检查：返回最新版本信息；APK 托管在 TCB 静态托管
    return httpify({
      success: true,
      versionCode: LATEST_CODE,
      versionName: LATEST_NAME,
      url: LATEST_URL,
      note: LATEST_NOTE
    }, event);
  }

  if (action === 'chat') {
    const history = Array.isArray(params.history) ? params.history : [];
    const query = String(params.query || '').trim();
    if (!query) return httpify({ success: false, code: 400, message: '内容不能为空' }, event);

    // 会话当前卷子：App 端记忆完整 paper JSON 随请求回传（TCB 动态集合读回只回 _id，不走 DB 查询）
    // 注入模型上下文，支持"编辑已生成试卷"（DeepSeek 学会用工具改文档）
    var currentPaper = null;
    if (params.paper && typeof params.paper === 'object' && Array.isArray(params.paper.sections)) {
      currentPaper = params.paper;
      if (params.paperId && !currentPaper._id) currentPaper._id = params.paperId;
    }

    const agent = await agentChat(me, query, history, currentPaper);
    if (!agent) return httpify({ success: false, code: 503, message: 'AI 服务繁忙，请稍后重试' }, event);

    await logUsage(me.id, me.role, 'chat', query, agent.reply, agent.usage);
    return httpify({
      success: true,
      tool: 'agent',
      tools: agent.tools,
      reply: agent.reply,
      usage: agent.usage
    }, event);
  }

  if (action === 'send') {
    const r = await doSend(me, params);
    await logUsage(me.id, me.role, 'send', '给 ' + (params.toUserId || '') + ' 发消息', params.content, null);
    return httpify(r, event);
  }

  if (action === 'student') {
    const r = await getStudentDetail(params.studentId, me);
    return httpify(r, event);
  }

  // L3 记忆管理：查看 / 清空（App 顶栏「记忆」入口用）
  if (action === 'memory') {
    const fd = await readFactDoc(me);
    const list = fd.entries.slice().sort(function (a, b) {
      return new Date(b.at || 0).getTime() - new Date(a.at || 0).getTime();
    });
    return httpify({ success: true, code: 200, data: { entries: list } }, event);
  }

  if (action === 'memoryClear') {
    const fd = await readFactDoc(me);
    if (!fd.uname) return httpify({ success: false, code: 400, message: '无法定位用户' }, event);
    if (fd.docId) await writeFactDoc(me, fd.uname, fd.docId, []);
    return httpify({ success: true, code: 200, message: '长期记忆已清空' }, event);
  }

  if (action === 'paper') {
    const r = await doPaper(me, params);
    await logUsage(me.id, me.role, 'paper', '出卷', JSON.stringify(r.paper || {}).slice(0, 200), r.usage || null);
    return httpify(r, event);
  }

  if (action === 'balance') {
    if (me.role !== 'admin') return httpify({ success: false, code: 403, message: '仅管理员可查看用量' }, event);
    const r = await getBalance();
    await logUsage(me.id, me.role, 'balance', '查询余额', '', null);
    return httpify(r, event);
  }

  if (action === 'usage') {
    if (me.role !== 'admin') return httpify({ success: false, code: 403, message: '仅管理员可查看用量' }, event);
    const r = await getUsage();
    return httpify(r, event);
  }

  return httpify({ success: false, code: 400, message: '未知 action: ' + action }, event);
}

exports.main = main;
