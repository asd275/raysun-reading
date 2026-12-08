// 云函数：notice - 教师↔学生消息推送与实时聊天
// 集合：messages（消息文档）
// 功能：自定义登录 ticket、发消息、会话列表、消息列表、已读、删除、撤回
// 实时：前端用 @cloudbase/js-sdk watch() 监听 messages，watch 断线时降级轮询本云函数

const cloud = require('wx-server-sdk');
const jwt = require('jsonwebtoken');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const ENV_ID = process.env.TCB_ENV || process.env.SCF_NAMESPACE || 'raysun-reading-d5gxx923460e3b723';
const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';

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

// 带私钥的 node-sdk 单例（用于签发自定义登录 ticket）
let _authApp = null;
function authApp() {
  if (!_authApp) {
    const tcb = require('@cloudbase/node-sdk');
    _authApp = tcb.init({
      env: ENV_ID,
      credentials: require('./tcb_custom_login.json')
    });
  }
  return _authApp;
}

async function verifyToken(token) {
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

exports.main = async (event, context) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  let body = event;
  if (event.httpMethod && event.body) {
    try { body = JSON.parse(event.body); } catch (err) { body = {}; }
  }

  const action = body.action;
  const headerAuth = (event.headers && (event.headers.Authorization || event.headers.authorization)) || '';
  const token = body.token || headerAuth.replace('Bearer ', '');
  const payload = await verifyToken(token);
  if (!payload) {
    return httpify({ success: false, code: 401, message: '未登录或登录已过期' }, event);
  }
  const me = { id: payload.userId, name: payload.username, role: payload.role || 'user' };

  try {
    switch (action) {
      case 'getTicket': {
        const ticket = await authApp().auth().createTicket(me.id);
        return httpify({ success: true, ticket }, event);
      }
      case 'students': {
        // 教师：多班级学生列表；管理员：可选班级过滤，否则全部学生
        const meDoc = await getUser(me.id);
        const q = { role: 'student' };
        if (body.className) {
          q.className = String(body.className);
        } else if (me.role !== 'admin') {
          const clsList = (meDoc && meDoc.classes && meDoc.classes.length) ? meDoc.classes
            : (meDoc && meDoc.className ? [meDoc.className] : []);
          if (clsList.length) q.className = _.in(clsList);
        }
        const r = await db.collection('users').where(q).limit(500).get();
        const students = r.data.map(function (u) {
          return { id: u._id, username: u.username, nickname: u.nickname || '', className: u.className || '' };
        });
        return httpify({ success: true, students: students }, event);
      }
      case 'myClasses': {
        const meDoc = await getUser(me.id);
        const clsList = (meDoc && meDoc.classes && meDoc.classes.length) ? meDoc.classes
          : (meDoc && meDoc.className ? [meDoc.className] : []);
        return httpify({ success: true, classes: clsList }, event);
      }
      case 'send':
        return httpify(await doSend(me, body), event);
      case 'threads':
        return httpify(await listThreads(me), event);
      case 'messages':
        return httpify(await listMessages(me, body), event);
      case 'markRead':
        return httpify(await markRead(me, body), event);
      case 'delete':
        return httpify(await doDelete(me, body), event);
      case 'withdraw':
        return httpify(await doWithdraw(me, body), event);
      case 'inbox':
        return httpify(await waitInbox(me, body), event);
      default:
        return httpify({ success: false, code: 400, message: '未知操作' }, event);
    }
  } catch (err) {
    console.error('notice error:', err);
    return httpify({ success: false, code: 500, message: err.message || '服务器错误' }, event);
  }
};
// 发消息（教师推送 / 学生回复）
async function doSend(me, body) {
  const content = String(body.content || '').trim();
  const toUserId = body.toUserId;
  if (!content) return { success: false, code: 400, message: '内容不能为空' };
  if (content.length > 2000) return { success: false, code: 400, message: '内容过长' };
  if (!toUserId) return { success: false, code: 400, message: '缺少接收者' };

  const toUser = await getUser(toUserId);
  if (!toUser) return { success: false, code: 404, message: '接收者不存在' };

  // 确定 teacher / student 身份
  let teacherId, studentId;
  if (isTeacherRole(me.role)) {
    teacherId = me.id; studentId = toUserId;
  } else if (isTeacherRole(toUser.role)) {
    teacherId = toUserId; studentId = me.id;
  } else {
    return { success: false, code: 403, message: '只能与老师对话' };
  }
  const threadId = teacherId + '_' + studentId;

  // 权限校验：教师只能给本班学生发消息（多班级）
  if (me.role === 'teacher') {
    const meDoc = await getUser(me.id);
    const clsList = (meDoc && meDoc.classes && meDoc.classes.length) ? meDoc.classes
      : (meDoc && meDoc.className ? [meDoc.className] : []);
    if (toUser.role !== 'student') return { success: false, code: 403, message: '只能给学生发消息' };
    if (clsList.length && clsList.indexOf(toUser.className) < 0) {
      return { success: false, code: 403, message: '只能给本班学生发消息' };
    }
  }

  // 学生不能主动发起新会话（必须老师先推送过）
  if (!isTeacherRole(me.role)) {
    const cnt = await db.collection('messages').where({ threadId }).count();
    if (cnt.total === 0) return { success: false, code: 403, message: '不能主动发起会话' };
  }

  const now = new Date();
  const doc = {
    threadId,
    teacherId,
    studentId,
    fromId: me.id,
    fromName: me.name,
    fromRole: isTeacherRole(me.role) ? 'teacher' : 'student',
    toId: toUserId,
    toName: toUser.username,
    content,
    type: 'text',
    read: false,
    readAt: null,
    withdrawn: false,
    deletedBy: [],
    createdAt: now
  };
  const r = await db.collection('messages').add({ data: doc });
  return { success: true, messageId: r._id, threadId, createdAt: now.getTime() };
}

// ===== 长轮询收件箱（老师端「学生回复我」的实时通道）=====
// 为什么长轮询：云函数做不到 WebSocket，短轮询又要 5~8 秒才反应过来。
// 这里让服务端挂住最多 15 秒（notice 函数超时 30s，留足余量），
// 一旦有新的学生消息立刻返回 → 客户端体感 ≈1 秒，而请求数只有短轮询的一半。
async function waitInbox(me, body) {
  const since = Number(body.since || 0);
  const maxWait = Math.min(Math.max(Number(body.wait || 15), 1), 15) * 1000;
  const deadline = Date.now() + maxWait;

  while (true) {
    const r = await db.collection('messages')
      .where({ toId: me.id })
      .orderBy('createdAt', 'desc')
      .limit(30)
      .get();

    const unread = (r.data || []).filter(function (m) {
      if (m.read) return false;
      if (m.withdrawn) return false;
      if ((m.deletedBy || []).indexOf(me.id) >= 0) return false;
      if (m.fromRole && m.fromRole !== 'student') return false;
      return true;
    });

    const fresh = unread.filter(function (m) {
      return new Date(m.createdAt).getTime() > since;
    });

    if (fresh.length) {
      return {
        success: true,
        timeout: false,
        serverTime: Date.now(),
        unreadCount: unread.length,
        items: fresh.map(function (m) {
          return {
            messageId: m._id,
            threadId: m.threadId,
            fromId: m.fromId,
            fromName: m.fromName || '学生',
            content: m.content || '',
            at: new Date(m.createdAt).getTime()
          };
        })
      };
    }

    if (Date.now() >= deadline) {
      return {
        success: true,
        timeout: true,
        serverTime: Date.now(),
        unreadCount: unread.length,
        items: []
      };
    }
    await new Promise(function (res) { setTimeout(res, 2000); });
  }
}

// 会话列表（含最后一条消息、未读数）
async function listThreads(me) {
  const q = _.or([{ fromId: me.id }, { toId: me.id }]);
  let all = [];
  const PAGE = 100;
  let skip = 0;
  while (true) {
    const r = await db.collection('messages').where(q).skip(skip).limit(PAGE).orderBy('createdAt', 'desc').get();
    all = all.concat(r.data);
    if (r.data.length < PAGE || skip >= 900) break;
    skip += PAGE;
  }

  const map = {};
  for (const m of all) {
    const deleted = (m.deletedBy || []).includes(me.id);
    if (deleted && !map[m.threadId]) {
      // 最新一条被我删除 → 跳过，用更早的消息做预览
      continue;
    }
    if (!map[m.threadId]) {
      const parts = m.threadId.split('_');
      map[m.threadId] = {
        threadId: m.threadId,
        teacherId: parts[0],
        studentId: parts[1],
        peerId: m.fromId === me.id ? m.toId : m.fromId,
        peerName: m.fromId === me.id ? m.toName : m.fromName,
        lastMsg: {
          content: m.withdrawn ? '撤回了一条消息' : m.content,
          createdAt: new Date(m.createdAt).getTime(),
          withdrawn: !!m.withdrawn,
          fromRole: m.fromRole
        },
        lastAt: new Date(m.createdAt).getTime(),
        unread: 0
      };
    }
    if (!m.read && m.toId === me.id && !m.withdrawn && !deleted) {
      map[m.threadId].unread++;
    }
  }
  const threads = Object.values(map).sort((a, b) => b.lastAt - a.lastAt);
  return { success: true, threads };
}

// 某会话的消息列表（分页，倒序取后转正序）
async function listMessages(me, body) {
  const threadId = body.threadId;
  if (!threadId) return { success: false, code: 400, message: '缺少 threadId' };
  const parts = threadId.split('_');
  if (me.id !== parts[0] && me.id !== parts[1]) {
    return { success: false, code: 403, message: '无权查看' };
  }
  let q = { threadId };
  if (body.before) q.createdAt = _.lt(new Date(Number(body.before)));
  const r = await db.collection('messages').where(q).orderBy('createdAt', 'desc').limit(30).get();
  const list = r.data
    .filter(m => !(m.deletedBy || []).includes(me.id))
    .map(m => ({
      _id: m._id,
      fromId: m.fromId,
      fromName: m.fromName || '',
      fromRole: m.fromRole,
      content: m.withdrawn ? '' : m.content,
      withdrawn: !!m.withdrawn,
      read: !!m.read,
      createdAt: new Date(m.createdAt).getTime()
    }));
  list.reverse();
  return { success: true, messages: list };
}

// 标记某会话中发给我的消息为已读
async function markRead(me, body) {
  const threadId = body.threadId;
  if (!threadId) return { success: false, code: 400, message: '缺少 threadId' };
  const r = await db.collection('messages').where({
    threadId, toId: me.id, read: false
  }).update({ data: { read: true, readAt: Date.now() } });
  return { success: true, updated: (r.stats && r.stats.updated) || 0 };
}

// 删除（未读不可删；可删单条或整个会话）
async function doDelete(me, body) {
  if (body.messageId) {
    const m = await getUserMessage(body.messageId);
    if (!m) return { success: false, code: 404, message: '消息不存在' };
    if (m.toId !== me.id && m.fromId !== me.id) return { success: false, code: 403, message: '无权操作' };
    if (m.toId === me.id && !m.read) return { success: false, code: 403, message: '未读消息不能删除' };
    if (!(m.deletedBy || []).includes(me.id)) {
      await db.collection('messages').doc(body.messageId).update({ data: { deletedBy: _.push(me.id) } });
    }
    return { success: true };
  }
  const threadId = body.threadId;
  if (!threadId) return { success: false, code: 400, message: '缺少 threadId' };
  // 已读的（我是接收方）
  await db.collection('messages').where({
    threadId, toId: me.id, read: true, deletedBy: _.neq(me.id)
  }).update({ data: { deletedBy: _.push(me.id) } });
  // 我自己发出的
  await db.collection('messages').where({
    threadId, fromId: me.id, deletedBy: _.neq(me.id)
  }).update({ data: { deletedBy: _.push(me.id) } });
  return { success: true };
}

async function getUserMessage(messageId) {
  try {
    const r = await db.collection('messages').doc(messageId).get();
    return r.data;
  } catch (err) {
    return null;
  }
}

// 教师撤回（仅未读可撤回）
async function doWithdraw(me, body) {
  const messageId = body.messageId;
  if (!messageId) return { success: false, code: 400, message: '缺少 messageId' };
  const m = await getUserMessage(messageId);
  if (!m) return { success: false, code: 404, message: '消息不存在' };
  if (m.fromId !== me.id) return { success: false, code: 403, message: '只能撤回自己的消息' };
  if (m.read) return { success: false, code: 400, message: '已读消息不能撤回' };
  await db.collection('messages').doc(messageId).update({ data: { withdrawn: true } });
  return { success: true };
}
