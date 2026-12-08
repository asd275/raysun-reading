// 云函数：login - 用户登录验证
// 依赖：wx-server-sdk, bcryptjs, jsonwebtoken
// 数据库集合：users

const cloud = require('wx-server-sdk');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// JWT 密钥（生产环境请使用环境变量或云函数配置）
const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
const JWT_EXPIRES_IN = '7d'; // token 有效期 7 天

// CORS 响应头
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400'
};

// 包装 HTTP 响应（网关调用时返回 statusCode/headers/body，事件调用时原样返回）
function httpify(result, event) {
  if (event && event.httpMethod) {
    const statusCode = (result && result.code >= 400) ? result.code : 200;
    return {
      statusCode: statusCode,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

exports.main = async (event, context) => {
  // 处理 OPTIONS 预检请求
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: ''
    };
  }

  // 兼容 HTTP 调用和事件调用
  let params = event;
  if (event.body) {
    try {
      params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body;
    } catch (e) {
      params = {};
    }
  }
  const { username, password } = params;
  const action = params.action || 'login';

  // ===== 游客体验：签发一个受限 token，不写 users 表 =====
  if (action === 'guest') {
    const gid = 'guest_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    const gtoken = jwt.sign(
      { userId: gid, username: gid, role: 'guest', guest: true },
      JWT_SECRET,
      { expiresIn: '1d' }
    );
    return httpify({
      success: true, code: 200, message: '游客体验', token: gtoken,
      user: { id: gid, username: gid, role: 'guest', nickname: '游客', className: '' }
    }, event);
  }


  // 参数校验
  if (!username || !password) {
    return httpify({
      success: false,
      code: 400,
      message: '账号和密码不能为空'
    }, event);
  }

  try {
    // 查询用户
    const userRes = await db.collection('users')
      .where({ username: username.trim() })
      .limit(1)
      .get();

    if (userRes.data.length === 0) {
      return httpify({
        success: false,
        code: 401,
        message: '账号或密码错误'
      }, event);
    }

    const user = userRes.data[0];

    // 验证密码（bcrypt 比对）
    const passwordValid = await bcrypt.compare(password, user.password);
    if (!passwordValid) {
      return httpify({
        success: false,
        code: 401,
        message: '账号或密码错误'
      }, event);
    }

    // 检查账号状态
    if (user.status === 'disabled') {
      return httpify({
        success: false,
        code: 403,
        message: '账号已被禁用，请联系管理员'
      }, event);
    }

    // 生成 JWT token
    const token = jwt.sign(
      {
        userId: user._id,
        username: user.username,
        role: user.role || 'user'
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    // 更新最后登录时间
    await db.collection('users').doc(user._id).update({
      data: {
        lastLoginAt: db.serverDate(),
        lastLoginIp: context.clientIP || ''
      }
    });

    return httpify({
      success: true,
      code: 200,
      message: '登录成功',
      token: token,
      user: {
        id: user._id,
        username: user.username,
        role: user.role || 'user',
        nickname: user.nickname || user.username,
        className: user.className || ''
      }
    }, event);
  } catch (err) {
    console.error('登录错误:', err);
    return httpify({
      success: false,
      code: 500,
      message: '服务器内部错误'
    }, event);
  }
};
