// 账号管理脚本：批量创建用户
// 使用方法：
// 1. 在 TCB 云开发控制台创建云函数 createUsers
// 2. 将此代码部署为云函数
// 3. 调用时传入 users 数组
//
// 调用示例：
// {
//   "users": [
//     {"username": "user1", "password": "123456", "nickname": "张三"},
//     {"username": "user2", "password": "123456", "nickname": "李四"}
//   ]
// }

const cloud = require('wx-server-sdk');
const bcrypt = require('bcryptjs');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 管理员密钥（调用此函数需要传入正确的 adminKey）
const ADMIN_KEY = process.env.ADMIN_KEY || 'raysun-admin-key-change-in-production';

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

  // 验证管理员密钥
  if (params.adminKey !== ADMIN_KEY) {
    return httpify({
      success: false,
      code: 403,
      message: '无权限操作'
    }, event);
  }

  const { users, action, userId, newPassword } = params;

  try {
    if (action === 'list') {
      // 列出所有用户
      const res = await db.collection('users').get();
      return httpify({
        success: true,
        code: 200,
        data: res.data.map(u => ({
          id: u._id,
          username: u.username,
          nickname: u.nickname,
          role: u.role,
          className: u.className || '',
          status: u.status,
          createdAt: u.createdAt,
          lastLoginAt: u.lastLoginAt
        }))
      }, event);
    }

    if (action === 'delete') {
      // 删除用户
      if (!userId) {
        return httpify({ success: false, code: 400, message: '缺少 userId' }, event);
      }
      await db.collection('users').doc(userId).remove();
      return httpify({ success: true, code: 200, message: '删除成功' }, event);
    }

    if (action === 'resetPassword') {
      // 重置密码
      if (!userId || !newPassword) {
        return httpify({ success: false, code: 400, message: '缺少参数' }, event);
      }
      const hashedPassword = await bcrypt.hash(newPassword, 10);
      await db.collection('users').doc(userId).update({
        data: { password: hashedPassword }
      });
      return httpify({ success: true, code: 200, message: '密码重置成功' }, event);
    }

    if (action === 'setClass') {
      // 批量设置班级：users 数组 [{username, class}]
      if (!users || !Array.isArray(users) || users.length === 0) {
        return httpify({ success: false, code: 400, message: 'users 数组不能为空' }, event);
      }
      const results = [];
      for (const u of users) {
        try {
          const exist = await db.collection('users').where({ username: String(u.username || '').trim() }).get();
          if (!exist.data || exist.data.length === 0) {
            results.push({ username: u.username, success: false, message: '用户不存在' });
            continue;
          }
          await db.collection('users').doc(exist.data[0]._id).update({
            data: { className: String(u.class || '') }
          });
          results.push({ username: u.username, success: true, message: '班级已设置' });
        } catch (err) {
          results.push({ username: u.username, success: false, message: err.message });
        }
      }
      return httpify({
        success: true,
        code: 200,
        message: `班级设置完成：成功 ${results.filter(r => r.success).length} 个`,
        results: results
      }, event);
    }

    // 默认：批量创建用户
    if (!users || !Array.isArray(users) || users.length === 0) {
      return httpify({
        success: false,
        code: 400,
        message: 'users 数组不能为空'
      }, event);
    }

    const results = [];
    for (const user of users) {
      try {
        // 检查用户名是否已存在
        const exist = await db.collection('users')
          .where({ username: user.username.trim() })
          .count();

        if (exist.total > 0) {
          results.push({
            username: user.username,
            success: false,
            message: '用户名已存在'
          });
          continue;
        }

        // bcrypt 加密密码
        const hashedPassword = await bcrypt.hash(user.password || '123456', 10);

        // 创建用户
        await db.collection('users').add({
          data: {
            username: user.username.trim(),
            password: hashedPassword,
            nickname: user.nickname || user.username,
            role: user.role || 'user',
            className: user.class || user.className || '',
            status: 'active',
            createdAt: db.serverDate(),
            lastLoginAt: null
          }
        });

        results.push({
          username: user.username,
          success: true,
          message: '创建成功'
        });
      } catch (err) {
        results.push({
          username: user.username,
          success: false,
          message: err.message
        });
      }
    }

    return httpify({
      success: true,
      code: 200,
      message: `批量创建完成：成功 ${results.filter(r => r.success).length} 个，失败 ${results.filter(r => !r.success).length} 个`,
      results: results
    }, event);
  } catch (err) {
    console.error('操作错误:', err);
    return httpify({
      success: false,
      code: 500,
      message: '服务器内部错误：' + err.message
    }, event);
  }
};
