/* ============================================================
 * Raysun Message UI  v1
 * 教师→学生消息推送 + 双向实时聊天
 * 实时：CloudBase js-sdk watch()；断线/未配规则：3s 轮询兜底
 * 用法：
 *   RaysunMsg.init({env, apiBase, role:'student'|'teacher', user, getToken})
 *   教师端：RaysunMsg.onUnread(n=>...)  RaysunMsg.openCenter()
 * ============================================================ */
(function(){
'use strict';

var ENV_ID = '';
var API_BASE = '';
var NOTICE_API = '';
var ROLE = 'student';      // 'student' | 'teacher' | 'admin'
function isTeacher(){ return ROLE==='teacher' || ROLE==='admin'; }
var curClassFilter = '';     // 选择学生面板的班级过滤，''=全部
var ME = null;             // {id, username, role}
var getToken = function(){ return ''; };

var threads = [];          // 会话列表
var msgsByThread = {};     // threadId -> [msg]
var unreadTotal = 0;
var unreadCb = null;
var bannerCollapsed = false;
var PAGE_MODE = false;   // v131：独立页模式（message.html），返回键走 history.back()
var sdkReady = false;
var watcher = null;
var pollTimer = null;
var watchAlive = false;
var activeThread = null;   // 当前打开的 threadId
var msgInput = '';
var loadingMore = false;
var initDone = false;

/* ================= 样式注入 ================= */
var CSS = [
':root{--glass-blur:40px;--glass-alpha:.66;--glass-sat:2.50;--glass-bri:1.28;--glass-bw:.5px;--glass-ba:1.00;--glass-radius:29px;--glass-shadow:5px;--glass-sha:.26;--bg-alpha:.35;--bg-blur:47px;--bg-sat:1.99;--bg-bri:1.00;--bg-bw:1px;--bg-ba:.66;--bg-radius:29px;--bubble-blur:27px;--bubble-alpha:.77;--banner-w:480px;--win-w:438px;}',
'#rsBanner{position:fixed;top:calc(env(safe-area-inset-top,0px) + 10px);left:50%;width:var(--banner-w);max-width:calc(100vw - 24px);z-index:9900;',
'background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));',
'border-radius:var(--glass-radius);padding:12px 15px;display:flex;align-items:center;gap:12px;cursor:pointer;',
'box-shadow:0 var(--glass-shadow) calc(var(--glass-shadow)*1.3) rgba(70,50,140,var(--glass-sha));border:var(--glass-bw) solid rgba(255,255,255,var(--glass-ba));',
'transform:translate(-50%,-150%);transition:transform .4s cubic-bezier(.22,1.1,.36,1);user-select:none;touch-action:pan-y;}',
'#rsBanner.show{transform:translate(-50%,0);}',
'#rsBanner .rs-av{width:42px;height:42px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:16px;}',
'#rsBanner .rs-mid{flex:1;min-width:0;}',
'#rsBanner .rs-who{font-size:13px;font-weight:700;color:#0f172a;display:flex;align-items:center;gap:6px;}',
'#rsBanner .rs-who .rs-dot{width:7px;height:7px;border-radius:50%;background:#3390EC;flex:none;}',
'#rsBanner .rs-txt{font-size:14px;color:#707579;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'#rsBanner .rs-time{font-size:11px;color:#98a0a5;flex:none;align-self:flex-start;margin-top:2px;}',
'#rsBanner .rs-close{position:absolute;right:12px;bottom:8px;font-size:10px;color:#98a0a5;}',
'#rsOverlay{position:fixed;inset:12px;z-index:9950;background:rgba(255,255,255,var(--bg-alpha));backdrop-filter:blur(var(--bg-blur)) saturate(var(--bg-sat)) brightness(var(--bg-bri));-webkit-backdrop-filter:blur(var(--bg-blur)) saturate(var(--bg-sat)) brightness(var(--bg-bri));border:var(--bg-bw) solid rgba(255,255,255,var(--bg-ba));border-radius:var(--bg-radius);box-shadow:0 18px 50px rgba(90,80,150,.16);display:flex;flex-direction:column;overflow:hidden;}',
'transform:translateX(100%);transition:transform .28s cubic-bezier(.32,.72,0,1);}',
'#rsOverlay.show{transform:translateX(0);}',
'#rsOverlay .rs-top{position:absolute;top:calc(env(safe-area-inset-top,0px) + 10px);left:0;right:0;height:0;z-index:3;pointer-events:none;}',
'#rsOverlay .rs-back{position:absolute;left:12px;top:0;width:38px;height:38px;border-radius:50%;border:none;color:#3390EC;font-size:22px;cursor:pointer;display:flex;align-items:center;justify-content:center;pointer-events:auto;',
'background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));',
'border:var(--glass-bw) solid rgba(255,255,255,var(--glass-ba));box-shadow:0 4px 16px rgba(70,50,140,var(--glass-sha));}',
'#rsOverlay .rs-back:active{background:rgba(51,144,236,.15);}',
'#rsOverlay .rs-topmid{position:absolute;left:50%;transform:translateX(-50%);top:0;width:45%;max-width:260px;min-width:150px;text-align:center;pointer-events:auto;cursor:pointer;',
'background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));',
'border-radius:26px;padding:9px 20px;border:var(--glass-bw) solid rgba(255,255,255,var(--glass-ba));box-shadow:0 var(--glass-shadow) calc(var(--glass-shadow)*1.3) rgba(70,50,140,var(--glass-sha)),inset 0 1px 0 rgba(255,255,255,.9);}',
'#rsOverlay .rs-topmid h3{font-size:18px;font-weight:700;color:#111;line-height:1.25;display:flex;align-items:center;justify-content:center;gap:7px;}',
'#rsOverlay .rs-topmid h3::before{content:"";width:8px;height:8px;border-radius:50%;background:linear-gradient(135deg,#5AC8FA,#3390EC);flex:none;box-shadow:0 0 6px rgba(51,144,236,.45);}',
'#rsOverlay .rs-topmid .rs-topsub{font-size:12px;color:#8e8e93;line-height:1.4;}',
'#rsOverlay .rs-topmid:active{background:rgba(0,0,0,.06);}',
'#rsOverlay .rs-right{position:absolute;right:12px;top:0;width:38px;display:flex;align-items:center;justify-content:center;pointer-events:auto;}',
'#rsOverlay .rs-back{width:38px;height:38px;border-radius:50%;border:none;background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));border:var(--glass-bw) solid rgba(255,255,255,var(--glass-ba));box-shadow:0 4px 16px rgba(70,50,140,var(--glass-sha));color:#3390EC;font-size:22px;flex:none;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:6;}',
'#rsOverlay .rs-back:active{background:rgba(51,144,236,.12);}',
'#rsOverlay .rs-topmid:active{background:rgba(0,0,0,.06);}',
'#rsOverlay .rs-top h3{font-size:16px;font-weight:600;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
'#rsOverlay .rs-top .rs-topsub{font-size:12px;color:#707579;margin-top:1px;}',
'#rsOverlay .rs-top .rs-right{width:38px;flex:none;display:flex;align-items:center;justify-content:center;}',
'#rsOverlay .rs-rhead{width:38px;height:38px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 2px 12px rgba(0,0,0,.1);}',
'#rsProfile{position:fixed;inset:12px;z-index:9960;background:rgba(255,255,255,var(--bg-alpha));backdrop-filter:blur(var(--bg-blur)) saturate(var(--bg-sat)) brightness(var(--bg-bri));-webkit-backdrop-filter:blur(var(--bg-blur)) saturate(var(--bg-sat)) brightness(var(--bg-bri));border:var(--bg-bw) solid rgba(255,255,255,var(--bg-ba));border-radius:var(--bg-radius);box-shadow:0 18px 50px rgba(90,80,150,.16);display:flex;flex-direction:column;',
'transform:translateX(100%);transition:transform .28s cubic-bezier(.32,.72,0,1);}',
'#rsProfile.show{transform:translateX(0);}',
'#rsProfile .rs-ptop{flex:none;padding:calc(env(safe-area-inset-top,0px) + 8px) 6px 4px;display:flex;align-items:center;background:transparent;}',
'#rsProfile .rs-pback{width:38px;height:38px;border-radius:50%;border:none;background:rgba(0,0,0,.05);color:#3390EC;font-size:20px;flex:none;cursor:pointer;display:flex;align-items:center;justify-content:center;}',
'#rsProfile .rs-pbody{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:20px 24px calc(env(safe-area-inset-bottom,0px) + 24px);display:flex;flex-direction:column;align-items:center;text-align:center;}',
'#rsProfile .rs-pav{width:118px;height:118px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:42px;font-weight:700;box-shadow:0 6px 24px rgba(0,0,0,.14);}',
'#rsProfile .rs-pname{font-size:22px;font-weight:700;color:#0f172a;margin-top:16px;}',
'#rsProfile .rs-pstatus{font-size:14px;color:#3390EC;margin-top:5px;}',
'#rsProfile .rs-pinfo{width:100%;margin-top:22px;background:rgba(0,0,0,.045);border-radius:16px;padding:2px 0;overflow:hidden;}',
'#rsProfile .rs-prow{display:flex;justify-content:space-between;align-items:center;padding:13px 16px;font-size:14px;color:#0f172a;border-bottom:1px solid rgba(0,0,0,.04);}',
'#rsProfile .rs-prow:last-child{border-bottom:none;}',
'#rsProfile .rs-prow .rs-pk{color:#8e969c;}',
'#rsOverlay .rs-body{flex:1;display:flex;overflow:hidden;}',
'#rsOverlay .rs-left{flex:1;display:flex;flex-direction:column;min-width:0;background:rgba(255,255,255,0);}',
'#rsOverlay .rs-right2{display:none;flex:1;flex-direction:column;min-width:0;background:rgba(255,255,255,0);}',
'#rsOverlay .rs-left.hide{display:none;}',

'#rsOverlay .rs-right2.show{display:flex;}',
'#rsOverlay .rs-scroll{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:64px 10px 6px;display:flex;flex-direction:column;gap:4px;}',
'@media(min-width:768px){',
'#rsOverlay .rs-top{left:330px;}',
'#rsOverlay .rs-left{width:330px;flex:none;border-right:1px solid rgba(0,0,0,.05);}',
'#rsOverlay .rs-left .rs-scroll{padding-top:14px;}',
'#rsOverlay .rs-left.hide{display:flex;}',
'#rsOverlay .rs-right2{display:flex;}',
'#rsOverlay .rs-right2.show{display:flex;}',
'}',
'#rsOverlay .rs-row{display:flex;gap:9px;align-items:flex-end;max-width:88%;margin:3px 0;}',
'#rsOverlay .rs-row.me{align-self:flex-end;flex-direction:row-reverse;}',
'#rsOverlay .rs-bav{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700;}',
'.rs-bubble{position:relative;padding:7px 12px 6px;font-size:15px;line-height:1.55;word-break:break-word;white-space:pre-wrap;max-width:100%;min-width:52px;display:flex;flex-direction:column;}',
'#rsOverlay .rs-bubble .rs-msg{width:100%;}',
'.rs-row:not(.me) .rs-bubble{background:rgba(255,255,255,var(--bubble-alpha));backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));-webkit-backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));color:#111111;border-radius:17px;border-bottom-left-radius:4px;box-shadow:0 0 0 .5px rgba(0,0,0,.045),0 1px 2px rgba(0,0,0,.02);}',
'.rs-row.me .rs-bubble{background:rgba(239,253,222,var(--bubble-alpha));backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));-webkit-backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));color:#111111;border-radius:17px;border-bottom-right-radius:4px;box-shadow:0 0 0 .5px rgba(0,0,0,.045),0 1px 2px rgba(0,0,0,.02);}',
'#rsOverlay .rs-bubble .rs-meta{display:flex;align-items:center;justify-content:flex-end;gap:4px;margin-top:4px;align-self:flex-end;flex:none;}',
'#rsOverlay .rs-bubble .rs-meta .rs-tt{font-size:11px;color:#707579;line-height:1;}',
'#rsOverlay .rs-bubble .rs-meta .rs-tick{display:inline-flex;align-items:center;flex:none;}',
'#rsOverlay .rs-sys{align-self:center;font-size:12px;color:#8e969c;background:rgba(255,255,255,.65);box-shadow:0 1px 2px rgba(0,0,0,.04);padding:3px 12px;border-radius:8px;margin:6px 0;}',
'#rsOverlay .rs-date{align-self:center;font-size:11px;color:#8e969c;background:rgba(255,255,255,.65);box-shadow:0 1px 2px rgba(0,0,0,.04);padding:2px 10px;border-radius:10px;margin:6px 0;}',
'#rsOverlay .rs-foot{flex:none;background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));',
'border-top:1px solid rgba(0,0,0,.04);padding:8px 10px calc(env(safe-area-inset-bottom,0px) + 8px);display:flex;gap:8px;align-items:flex-end;}',
'#rsOverlay .rs-input{flex:1;border:none;background:rgba(0,0,0,.05);border-radius:20px;padding:9px 16px;font-size:15px;line-height:1.4;max-height:96px;resize:none;outline:none;color:#111;}',
'#rsOverlay .rs-input:focus{background:rgba(0,0,0,.07);}',
'#rsOverlay .rs-send{width:42px;height:42px;border-radius:50%;border:none;flex:none;cursor:pointer;color:#fff;background:#3390EC;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(51,144,236,.35);}',
'#rsOverlay .rs-send:disabled{opacity:.4;box-shadow:none;}',
'.rs-li{display:flex;align-items:center;gap:12px;padding:10px 6px;cursor:pointer;border-radius:14px;transition:background .12s;}',
'.rs-li:active{background:rgba(0,0,0,.04);}',
'.rs-li .rs-lav{width:46px;height:46px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:17px;}',
'.rs-li .rs-lmid{flex:1;min-width:0;}',
'.rs-li .rs-ltop{display:flex;justify-content:space-between;align-items:baseline;gap:8px;}',
'.rs-li .rs-lname{font-size:15px;font-weight:600;color:#111;}',
'.rs-li .rs-ltime{font-size:11px;color:#98a0a5;flex:none;}',
'.rs-li .rs-lbot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:2px;}',
'.rs-li .rs-lmsg{font-size:13.5px;color:#707579;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;}',
'.rs-badge{background:#3390EC;color:#fff;font-size:11px;font-weight:700;min-width:20px;height:20px;border-radius:10px;display:flex;align-items:center;justify-content:center;padding:0 6px;flex:none;}',
'.rs-empty{text-align:center;color:#8e969c;font-size:14px;padding:60px 20px;}',
'.rs-lsearch{margin:4px 6px 10px;display:flex;gap:8px;align-items:center;background:rgba(0,0,0,.05);border-radius:20px;padding:9px 14px;flex:none;}',
'.rs-lsearch input{border:none;background:transparent;outline:none;font-size:14px;flex:1;color:#111;}',
'.rs-clsbar{display:flex;gap:8px;overflow-x:auto;padding:0 12px 12px;-webkit-overflow-scrolling:touch;scrollbar-width:none;flex:none;}',
'.rs-clsbar::-webkit-scrollbar{display:none;}',
'.rs-chip{flex:none;padding:6px 16px;border-radius:18px;font-size:13px;color:#3390EC;background:rgba(51,144,236,.08);cursor:pointer;border:1px solid rgba(51,144,236,.15);transition:all .15s;}',
'.rs-chip:active{transform:scale(.96);}',
'.rs-chip.on{background:#3390EC;color:#fff;font-weight:600;border-color:#3390EC;box-shadow:0 2px 8px rgba(51,144,236,.3);}',
'#rsMsgMenu{position:fixed;z-index:9990;background:rgba(30,41,59,.95);border-radius:12px;padding:5px;display:none;box-shadow:0 8px 28px rgba(0,0,0,.3);}',
'#rsMsgMenu button{display:block;width:100%;border:none;background:transparent;color:#fff;font-size:14px;padding:9px 18px;border-radius:8px;cursor:pointer;white-space:nowrap;}',
'#rsMsgMenu button:active{background:rgba(255,255,255,.15);}',
'#rsToast{position:fixed;left:50%;bottom:18%;transform:translateX(-50%);background:rgba(15,23,42,.88);color:#fff;font-size:13.5px;padding:9px 18px;border-radius:20px;z-index:9995;pointer-events:none;opacity:0;transition:opacity .25s;}',
'#rsToast.show{opacity:1;}',
'#rsOverlay .rs-spin{text-align:center;color:#98a0a5;padding:30px;}',
/* v131：顶栏班级胶囊（去掉"学生"副标题，班级移到右侧） */
'#rsOverlay .rs-cls{flex:none;padding:3px 10px;border-radius:12px;font-size:12px;color:#3390EC;background:rgba(51,144,236,.09);border:1px solid rgba(51,144,236,.16);white-space:nowrap;}',
'#rsOverlay .rs-rhead{position:relative;}',
'#rsOverlay .rs-rhead .rs-cls{position:absolute;right:-4px;bottom:-6px;box-shadow:0 2px 6px rgba(0,0,0,.06);}',
/* v131：学生端悬浮聊天窗（弹窗，右下角向下延伸放大动画） */
'#rsChatWin{position:fixed;right:21px;bottom:calc(env(safe-area-inset-bottom,0px) + 25px);z-index:9965;width:var(--win-w);max-width:calc(100vw - 24px);height:min(560px,calc(100vh - 140px));display:flex;flex-direction:column;overflow:hidden;border-radius:var(--glass-radius);background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));box-shadow:0 var(--glass-shadow) calc(var(--glass-shadow)*1.3) rgba(70,50,140,var(--glass-sha));transform-origin:100% 100%;transform:scale(.62) translateY(44px);opacity:0;pointer-events:none;transition:transform .34s cubic-bezier(.16,1,.3,1),opacity .26s ease;}',
'#rsChatWin.show{transform:scale(1) translateY(0);opacity:1;pointer-events:auto;}',
'#rsChatWin .cw-top{flex:none;display:flex;align-items:center;gap:8px;padding:10px 12px;background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));border-bottom:1px solid rgba(0,0,0,.05);}',
'#rsChatWin .cw-who{flex:1;display:flex;align-items:center;gap:9px;min-width:0;padding:3px 12px 3px 4px;border-radius:20px;background:rgba(255,255,255,var(--bubble-alpha));box-shadow:0 1px 6px rgba(0,0,0,.05),0 0 0 .5px rgba(0,0,0,.04);backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));-webkit-backdrop-filter:blur(var(--bubble-blur)) saturate(var(--glass-sat));}',
'#rsChatWin .cw-wav{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:14px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,.12);}',
'#rsChatWin .cw-nm{font-size:14.5px;font-weight:600;color:#0f172a;line-height:1.2;}',
'#rsChatWin .cw-tag{font-size:11px;color:#8e969c;line-height:1.1;margin-top:1px;}',
'#rsChatWin .cw-close{width:32px;height:32px;border-radius:50%;border:none;flex:none;cursor:pointer;background:rgba(0,0,0,.05);color:#5b6268;font-size:16px;display:flex;align-items:center;justify-content:center;transition:background .15s;}',
'#rsChatWin .cw-close:active{background:rgba(0,0,0,.12);}',
'#rsChatWin .cw-body{flex:1;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:8px 12px;display:flex;flex-direction:column;gap:0;}',
'#rsChatWin .cw-foot{flex:none;display:flex;align-items:flex-end;gap:8px;padding:10px 12px calc(env(safe-area-inset-bottom,0px) + 10px);background:rgba(255,255,255,var(--glass-alpha));backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));-webkit-backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat)) brightness(var(--glass-bri));}',
'#rsChatWin .cw-input{flex:1;border:none;background:rgba(0,0,0,.05);border-radius:20px;padding:9px 14px;font-size:14.5px;line-height:1.4;max-height:88px;resize:none;outline:none;color:#111;}',
'#rsChatWin .cw-input:focus{background:rgba(0,0,0,.07);}',
'#rsChatWin .cw-send{width:40px;height:40px;border-radius:50%;border:none;flex:none;cursor:pointer;color:#fff;background:#3390EC;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(51,144,236,.35);}',
'#rsChatWin .rs-row{display:flex;align-items:flex-end;gap:8px;margin:4px 0;max-width:100%;}',
'#rsChatWin .rs-bubble{max-width:78%;}',
'#rsChatWin .cw-body .rs-date,#rsChatWin .cw-body .rs-sys{margin:6px auto;}',
'#rsChatMask{position:fixed;inset:0;background:rgba(15,23,42,.42);z-index:9960;opacity:0;pointer-events:none;transition:opacity .22s ease;}',
'#rsChatMask.show{opacity:1;pointer-events:auto;}',
'#rsChatWin{left:0;right:0;bottom:0;top:auto;width:100%;max-width:100%;height:78vh;border-radius:22px 22px 0 0;transform:translateY(100%);opacity:1;box-shadow:0 -12px 44px rgba(15,23,42,.2);overflow:hidden;transition:transform .3s cubic-bezier(.22,.9,.3,1);}',
'#rsChatWin.show{transform:translateY(0);opacity:1;}',
'#rsChatWin .cw-top{padding:14px 16px 10px;border-bottom:1px solid rgba(15,23,42,.06);}',
'#rsChatWin .cw-body{padding:10px 16px;}',
'#rsChatWin .cw-foot{flex-direction:column;align-items:stretch;gap:8px;padding:8px 12px calc(env(safe-area-inset-bottom,0px) + 10px);border-top:1px solid rgba(15,23,42,.06);}',
'#rsChatWin .cw-inputrow{display:flex;align-items:flex-end;gap:8px;}',
'#rsChatWin .cw-quick{display:flex;gap:8px;overflow-x:auto;padding:2px 2px 0;-webkit-overflow-scrolling:touch;}',
'#rsChatWin .cw-quick::-webkit-scrollbar{display:none;}',
'#rsChatWin .cw-quick button{flex:none;border:1px solid rgba(51,144,236,.28);background:rgba(51,144,236,.08);color:#2F83EA;border-radius:999px;padding:7px 13px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;}',
'#rsChatWin .cw-quick button:active{background:rgba(51,144,236,.18);}',
'#rsChatWin .rs-bav{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700;}',
'#rsChatWin .rs-row.me .rs-bav{display:none;}',
'#rsChatWin .rs-row.me{justify-content:flex-end;}',
'#rsChatWin .rs-row.me .rs-bubble{background:#3390EC;}',
'#rsChatWin .rs-row.me .rs-bubble .rs-msg{color:#fff;}',
'#rsChatWin .rs-row.me .rs-bubble .rs-tt{color:rgba(255,255,255,.82);}',
'#rsBanner{top:calc(env(safe-area-inset-top,0px) + 8px);width:calc(100vw - 24px);max-width:520px;height:58px;border-radius:16px;padding:0 12px;display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.95);box-shadow:0 8px 26px rgba(15,23,42,.14);transition:transform .3s cubic-bezier(.22,.9,.3,1),width .25s ease,height .25s ease,padding .25s ease;}',
'#rsBanner.show{transform:translate(-50%,0);}',
'#rsBanner.mini{width:auto;max-width:calc(100vw - 24px);height:44px;padding:0 14px 0 8px;}',
'#rsBanner.mini .rs-txt,#rsBanner.mini .rs-time{display:none;}',
'#rsBanner .rs-badge{min-width:18px;height:18px;border-radius:9px;background:#ef4444;color:#fff;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 5px;}',
'#rsBanner .rs-badge:empty{display:none;}',' @media (min-width: 768px){','   #rsChatWin{left:50%;right:auto;bottom:auto;top:50%;width:min(600px,88vw);height:min(700px,74vh);border-radius:24px;transform:translate(-50%,-46%) scale(.96);opacity:0;box-shadow:0 24px 70px rgba(15,23,42,.3);}','   #rsChatWin.show{transform:translate(-50%,-50%) scale(1);opacity:1;}','   #rsChatWin .cw-top{padding:16px 20px 12px;}','   #rsChatWin .cw-body{padding:12px 20px;}','   #rsChatWin .cw-foot{padding:10px 16px 14px;}','   #rsChatWin .cw-quick button{padding:9px 16px;font-size:13px;}','   #rsChatWin .cw-close{width:38px;height:38px;font-size:17px;}','   #rsChatWin .cw-input{padding:12px 16px;font-size:15px;}','   #rsChatWin .cw-send{width:44px;height:44px;}','   #rsBanner{max-width:600px;height:60px;}','   #rsBanner.mini{height:48px;}','}',
].join('');

var styleEl = document.createElement('style');
styleEl.textContent = CSS;
document.head.appendChild(styleEl);

/* ================= 工具 ================= */
function $(id){ return document.getElementById(id); }
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }
var AVATAR_GRADS = [
  ['#FF885E','#FF516A'],['#FFCD6A','#FFA85C'],['#82C1FF','#477BFF'],
  ['#7BC86C','#30A163'],['#FECA57','#FF9F43'],['#54A0FF','#5F27CD'],
  ['#F368E0','#FF9FF3'],['#FF6B6B','#EE5A24'],['#7ED6DF','#341F97'],
  ['#A29BFE','#6C5CE7'],['#00CEC9','#0984E3'],['#FD79A8','#E84393']
];
function avHash(name){
  var h = 0; var s = String(name||'?');
  for(var i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) >>> 0;
  return h;
}
function avColor(name){ return AVATAR_GRADS[avHash(name) % AVATAR_GRADS.length][0]; }
function avGrad(name){
  var g = AVATAR_GRADS[avHash(name) % AVATAR_GRADS.length];
  return 'linear-gradient(135deg,'+g[0]+','+g[1]+')';
}
function fmtTime(ts){
  if(!ts) return '';
  var d = new Date(ts);
  var now = new Date();
  var hm = ('0'+d.getHours()).slice(-2)+':'+('0'+d.getMinutes()).slice(-2);
  if(d.toDateString()===now.toDateString()) return hm;
  if(now - d < 86400000*2) return '昨天';
  return (d.getMonth()+1)+'/'+d.getDate();
}
function toast(msg){
  var t = $('rsToast');
  if(!t){ t = document.createElement('div'); t.id='rsToast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(function(){ t.classList.remove('show'); }, 1800);
}

/* ================= API 封装 ================= */
function notice(action, data){
  data = data || {};
  data.action = action;
  data.token = getToken();
  return fetch(NOTICE_API, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify(data)
  }).then(function(r){ return r.json(); });
}

/* ================= 状态计算 ================= */
function refreshThreads(data){
  threads = (data && data.threads) || [];
  var n = 0;
  threads.forEach(function(t){
    n += (t.unread || 0);
    if(t.messages && t.messages.length){
      // threads 接口可能带最新消息
      var ex = msgsByThread[t.threadId] || [];
      t.messages.forEach(function(m){
        if(ex.every(function(x){ return x._id !== m._id; })) ex.push(m);
      });
      msgsByThread[t.threadId] = ex;
    }
  });
  unreadTotal = n;
  lastUpdateAt = Date.now();
  if(unreadCb) unreadCb(n);
  if(ROLE==='student') renderBanner();
  if($('rsList') && $('rsOverlay').classList.contains('show') && !activeThread) renderList();
  // 抽屉开着时，把最新消息渲染进去（否则只能重新打开才看得到）
  if(chatWinThread && $('rsChatWin') && $('rsChatWin').classList.contains('show') && $('cwBody')){
    var _list = msgsByThread[chatWinThread] || [];
    var _last = _list.length ? _list[_list.length - 1]._id : '';
    if(renderedLastId[chatWinThread] !== _last){
      renderedLastId[chatWinThread] = _last;
      renderThreadMsgs(chatWinThread, $('cwBody'));
    }
  }
}

function applyIncomingMsgs(threadId, msgs){
  var ex = msgsByThread[threadId] || [];
  var changed = false;
  msgs.forEach(function(m){
    var idx = ex.findIndex(function(x){ return x._id === m._id; });
    if(idx>=0){
      if(ex[idx].read !== m.read || ex[idx].withdrawn !== m.withdrawn || ex[idx].content !== m.content){
        ex[idx] = m; changed = true;
      }
    } else {
      ex.push(m); changed = true;
    }
  });
  if(changed){
    ex.sort(function(a,b){ return new Date(a.createdAt) - new Date(b.createdAt); });
    msgsByThread[threadId] = ex;
    if(activeThread===threadId){
      if(ROLE==='student' && chatWinThread===threadId){
        renderThreadMsgs(threadId, $('cwBody'));
      } else {
        renderThreadMsgs(threadId);
      }
    }
  }
}

/* ================= 学生端横幅 ================= */
function buildBanner(){
  if($('rsBanner')) return;
  var b = document.createElement('div');
  b.id = 'rsBanner';
  b.innerHTML = '<div class="rs-av" id="rsBannerAv"></div>'+
    '<div class="rs-mid"><div class="rs-who"><span class="rs-dot"></span><span id="rsBannerWho"></span>'+
    '<span class="rs-badge" id="rsBannerBadge"></span></div>'+
    '<div class="rs-txt" id="rsBannerTxt"></div></div>'+
    '<div class="rs-time" id="rsBannerTime"></div>';
  document.body.appendChild(b);
  b.addEventListener('click', function(){
    if(b.classList.contains('mini')){
      b.classList.remove('mini');
      scheduleMini();
      return;
    }
    if(bannerCollapsed) return;
    var unread = threads.filter(function(t){ return t.unread>0; });
    if(!unread.length) return;
    unread.sort(function(a,b2){
      var ta = a.lastMsg ? new Date(a.lastMsg.createdAt) : 0;
      var tb = b2.lastMsg ? new Date(b2.lastMsg.createdAt) : 0;
      return tb - ta;
    });
    openChatWin(unread[0].threadId);
  });
}

var bannerMiniTimer = null;
var bannerSuppressed = false;
var lastUpdateAt = 0;
var chatPollTimer = null;
var inboxTimer = null;
var inboxSince = 0;
var inboxBusy = false;
var INBOX_ENABLED = true;    // v188：跨标签页单例已就位，可开启
var renderedLastId = {};
function scheduleMini(){
  if(bannerMiniTimer) clearTimeout(bannerMiniTimer);
  bannerMiniTimer = setTimeout(function(){
    var b = $('rsBanner');
    if(b && b.classList.contains('show')) b.classList.add('mini');
  }, 3500);
}
function collapseBanner(){
  bannerCollapsed = true;
  var b = $('rsBanner');
  if(b) b.classList.remove('show');
}
function renderBanner(){
  if(ROLE!=='student' || !ME) return;
  buildBanner();
  if(bannerSuppressed){ $('rsBanner').classList.remove('show'); $('rsBanner').classList.remove('mini'); return; }
  var unread = threads.filter(function(t){ return t.unread>0; });
  if(!unread.length || bannerCollapsed){
    $('rsBanner').classList.remove('show');
    $('rsBanner').classList.remove('mini');
    return;
  }
  unread.sort(function(a,b2){
    var ta = a.lastMsg ? new Date(a.lastMsg.createdAt) : 0;
    var tb = b2.lastMsg ? new Date(b2.lastMsg.createdAt) : 0;
    return tb - ta;
  });
  var t = unread[0];
  var name = t.peerName || '老师';
  var total = 0;
  unread.forEach(function(x){ total += (x.unread || 0); });
  $('rsBannerAv').textContent = name.charAt(0);
  $('rsBannerAv').style.background = 'linear-gradient(135deg,'+avColor(name)+','+avColor(name+'x')+')';
  $('rsBannerWho').textContent = name;
  $('rsBannerBadge').textContent = total > 0 ? String(total) : '';
  $('rsBannerTxt').textContent = (t.lastMsg ? t.lastMsg.content : '你有新消息');
  $('rsBannerTime').textContent = t.lastMsg ? fmtTime(t.lastMsg.createdAt) : '';
  var el = $('rsBanner');
  el.classList.remove('mini');
  el.classList.add('show');
  scheduleMini();
}

/* ================= 全屏覆盖层 ================= */
function buildOverlay(){
  if($('rsOverlay')) return;
  var o = document.createElement('div');
  o.id = 'rsOverlay';
  o.innerHTML =
    '<div class="rs-top">'+
      '<button class="rs-back" id="rsBack" aria-label="返回">‹</button>'+
      '<div class="rs-topmid"><h3 id="rsTitle"></h3><div class="rs-topsub" id="rsTopSub"></div></div>'+
      '<div class="rs-right" id="rsRight"></div>'+
    '</div>'+
    '<div class="rs-body">'+
      '<div class="rs-left" id="rsLeft"><div class="rs-scroll" id="rsScroll"></div></div>'+
      '<div class="rs-right2" id="rsRight2">'+
        '<div class="rs-scroll" id="rsScroll2"></div>'+
        '<div class="rs-foot" id="rsFoot" style="display:none">'+
          '<textarea class="rs-input" id="rsInput" rows="1" placeholder="输入消息…"></textarea>'+
          '<button class="rs-send" id="rsSend" aria-label="发送"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.7 10.9l17.3-7.4c.8-.3 1.6.5 1.3 1.3l-7.4 17.3c-.3.7-1.3.8-1.7.1l-3.2-5.4-5.4-3.2c-.7-.4-.6-1.4.1-1.7z"/></svg></button>'+
        '</div>'+
      '</div>'+
    '</div>';
  document.body.appendChild(o);
  // Telegram：点击顶栏姓名/状态区 → 资料面板
  var topmid = o.querySelector('.rs-topmid');
  if(topmid) topmid.addEventListener('click', function(){
    if(activeThread){
      var t = threads.find(function(x){ return x.threadId===activeThread; });
      if(t) buildProfile(t);
    }
  });
  $('rsBack').addEventListener('click', function(){
    // v131：独立页模式返回上一页（从哪里进就从哪里回）
    if(PAGE_MODE){
      if(window.raysunNav){
        raysunNav(location.protocol==='file:' ? (isTeacher()?'teacher.html':'admin.html') : (isTeacher()?'teacher':'admin'));
        return;
      }
      if(history.length>1){ history.back(); } else { location.href = (isTeacher() ? 'teacher.html' : 'admin.html'); }
      return;
    }
    var wide = window.matchMedia('(min-width:768px)').matches;
    if(activeThread && !wide){
      // 手机：从聊天返回列表
      if(isTeacher() && threads.length){
        activeThread = null;
        renderList();
      } else {
        closeOverlay();
      }
    } else {
      closeOverlay();
    }
  });
  var input = $('rsInput');
  input.addEventListener('input', function(){
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 96) + 'px';
  });
  input.addEventListener('keydown', function(e){
    if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); doSend(); }
  });
  $('rsSend').addEventListener('click', doSend);
}
/* 全局快捷键：M 打开/关闭消息中心，N 发起新消息，Esc 关闭/返回 */
document.addEventListener('keydown', function(e){
  var tag = (document.activeElement && (document.activeElement.tagName==='INPUT' || document.activeElement.tagName==='TEXTAREA'));
  if(e.key==='Escape'){
    var ov = $('rsOverlay');
    if(!ov || !ov.classList.contains('show')) return;
    if(PAGE_MODE){
      if(window.raysunNav){ raysunNav(location.protocol==='file:' ? (isTeacher()?'teacher.html':'admin.html') : (isTeacher()?'teacher':'admin')); return; }
      if(history.length>1){ history.back(); } return;
    }
    var wide = window.matchMedia('(min-width:768px)').matches;
    if(activeThread && !wide){
      activeThread = null; renderList();
    } else {
      closeOverlay();
    }
    return;
  }
  if(tag) return;
  if(e.key==='m' || e.key==='M'){
    e.preventDefault();
    var ov2 = $('rsOverlay');
    if(ov2 && ov2.classList.contains('show')) closeOverlay();
    else openCenter();
  }
  if(e.key==='n' || e.key==='N'){
    e.preventDefault();
    var ov3 = $('rsOverlay');
    if(ov3 && ov3.classList.contains('show') && isTeacher()) renderStudentPicker();
  }
});
function closeOverlay(){
  var o = $('rsOverlay');
  o.classList.remove('show');
  activeThread = null;
  // 关闭后刷新未读（聊天里已读的同步）
  loadThreads();
}


/* ---------- 聊天顶栏（v131：去掉"学生"副标题，班级移到右侧胶囊） ---------- */
var activePeer = null;
function refreshTopSub(t, threadId){
  var subEl = $('rsTopSub');
  if(!subEl) return;
  // v131：教师端不再显示"学生 · X班"副标题（顶栏恢复单行紧凑），班级胶囊显示在右侧
  subEl.textContent = '';
}

function buildProfile(peer){
  activePeer = peer || {};
  var p = document.getElementById('rsProfile');
  if(!p){
    p = document.createElement('div');
    p.id = 'rsProfile';
    document.body.appendChild(p);
  }
  var nm = activePeer.peerName || '?';
  var roleLabel = isTeacher() ? '学生' : '教师';
  var className = activePeer.className || (isTeacher() ? '' : '教师');
  p.innerHTML =
    '<div class="rs-ptop"><button class="rs-pback" id="rsPBack" aria-label="返回">‹</button></div>'+
    '<div class="rs-pbody">'+
      '<div class="rs-pav" style="background:'+avGrad(nm)+'">'+esc(nm.charAt(0))+'</div>'+
      '<div class="rs-pname">'+esc(nm)+'</div>'+
      '<div class="rs-pstatus">'+esc(roleLabel)+'</div>'+
      '<div class="rs-pinfo">'+
        '<div class="rs-prow"><span class="rs-pk">班级</span><span>'+esc(className)+'</span></div>'+
        '<div class="rs-prow"><span class="rs-pk">身份</span><span>'+esc(roleLabel)+'</span></div>'+
        '<div class="rs-prow"><span class="rs-pk">会话</span><span>'+esc(activePeer.threadId||'')+'</span></div>'+
      '</div>'+
    '</div>';
  p.classList.add('show');
  $('rsPBack').addEventListener('click', closeProfile);
}
function closeProfile(){
  var p = $('rsProfile');
  if(p) p.classList.remove('show');
}

/* ---------- 会话列表 ---------- */
function renderList(){
  activeThread = null;
  $('rsTitle').textContent = isTeacher() ? '消息' : '我的消息';
  var subEl = $('rsTopSub'); if(subEl) subEl.textContent = '';
  var rh = $('rsRight'); if(rh) rh.innerHTML = '';
  $('rsFoot').style.display = 'none';
  $('rsLeft').classList.remove('hide');
  $('rsRight2').classList.remove('show');
  var sc = $('rsScroll');
  var newBtn = isTeacher()
    ? '<button id="rsNewBtn" style="width:100%;border:1px dashed rgba(59,130,246,.5);background:rgba(59,130,246,.07);color:#2563eb;font-size:14px;font-weight:600;padding:11px;border-radius:14px;cursor:pointer;margin-bottom:10px">＋ 发起新消息</button>'
    : '';
  if(!threads.length){
    // v137：空态也预置 #rsList 容器 → threads 加载完成后 refreshThreads 条件成立 → 自动渲染会话列表
    sc.innerHTML = '<div id="rsList" style="display:flex;flex-direction:column;gap:9px;padding:2px 2px 14px">' + newBtn + '<div class="rs-empty">'+(isTeacher()?'选择学生开始对话':'暂无消息')+'</div></div>';
    bindNewBtn();
    return;
  }
  var list = threads.slice().sort(function(a,b){
    var ta = a.lastMsg ? new Date(a.lastMsg.createdAt) : 0;
    var tb = b.lastMsg ? new Date(b.lastMsg.createdAt) : 0;
    return tb - ta;
  });
  sc.innerHTML = '<div id="rsList" style="display:flex;flex-direction:column;gap:9px;padding:2px 2px 14px">' + newBtn +
    list.map(function(t){
      var name = t.peerName || '未知';
      var m = t.lastMsg || {};
      var preview = m.withdrawn ? '撤回了一条消息' : (m.content || '');
      if(ROLE==='teacher' && m.fromRole==='student') preview = name + ': ' + preview;
      return '<div class="rs-li" data-tid="'+t.threadId+'">'+
        '<div class="rs-lav" style="background:'+avGrad(name)+'">'+esc(name.charAt(0))+'</div>'+
        '<div class="rs-lmid"><div class="rs-ltop"><span class="rs-lname">'+esc(name)+'</span>'+
        '<span class="rs-ltime">'+fmtTime(m.createdAt)+'</span></div>'+
        '<div class="rs-lbot"><span class="rs-lmsg">'+esc(preview)+'</span>'+
        (t.unread>0 ? '<span class="rs-badge">'+t.unread+'</span>' : '')+
        '</div></div></div>';
    }).join('') + '</div>';
  sc.querySelectorAll('.rs-li').forEach(function(li){
    li.addEventListener('click', function(){
      openThread(li.getAttribute('data-tid'));
    });
  });
  bindNewBtn();
}
function bindNewBtn(){
  var btn = $('rsNewBtn');
  if(btn) btn.addEventListener('click', renderStudentPicker);
}

/* ---------- 教师：选择学生发起新消息 ---------- */
var cachedStudents = null;
function renderStudentPicker(){
  activeThread = null;
  $('rsTitle').textContent = '选择学生';
  $('rsFoot').style.display = 'none';
  $('rsLeft').classList.remove('hide');
  $('rsRight2').classList.remove('show');
  var sc = $('rsScroll');
  sc.innerHTML = '<div class="rs-lsearch"><span style="color:#94a3b8">🔍</span><input id="rsStuSearch" placeholder="搜索学生姓名…"></div>'+
    '<div class="rs-clsbar" id="rsClsBar"></div>'+
    '<div id="rsStuList" style="display:flex;flex-direction:column;gap:9px;padding:0 12px 14px;flex:1;overflow-y:auto"><div class="rs-empty">加载中…</div></div>';
  function buildClsBar(all){
    var bar = $('rsClsBar');
    if(!bar) return;
    var clsSet = {};
    all.forEach(function(s){ if(s.className) clsSet[s.className] = 1; });
    var clsList = Object.keys(clsSet);
    var html = '<div class="rs-chip' + (!curClassFilter ? ' on' : '') + '" data-cls="">全部</div>';
    clsList.forEach(function(c){
      html += '<div class="rs-chip' + (curClassFilter===c ? ' on' : '') + '" data-cls="'+esc(c)+'">'+esc(c)+'班</div>';
    });
    bar.innerHTML = html;
    bar.querySelectorAll('.rs-chip').forEach(function(ch){
      ch.addEventListener('click', function(){
        curClassFilter = ch.getAttribute('data-cls');
        buildClsBar(all);
        var f = all;
        if(curClassFilter) f = f.filter(function(s){ return s.className===curClassFilter; });
        var q = ($('rsStuSearch')||{}).value ? $('rsStuSearch').value.trim() : '';
        if(q) f = f.filter(function(s){ return (s.nickname||s.username).indexOf(q)>=0; });
        draw(f);
      });
    });
  }
  function draw(list){
    var box = $('rsStuList');
    if(!list.length){ box.innerHTML = '<div class="rs-empty">没有匹配的学生</div>'; return; }
    if(!list.length){ box.innerHTML = '<div class="rs-empty">没有匹配的学生</div>'; return; }
    box.innerHTML = list.map(function(s){
      var name = s.nickname || s.username;
      return '<div class="rs-li" data-sid="'+s.id+'" data-sname="'+esc(s.username)+'">'+
        '<div class="rs-lav" style="background:'+avGrad(name)+'">'+esc(name.charAt(0))+'</div>'+
        '<div class="rs-lmid"><div class="rs-ltop"><span class="rs-lname">'+esc(name)+'</span></div>'+
        '<div class="rs-lbot"><span class="rs-lmsg">'+esc(s.className||'')+'</span></div></div></div>';
    }).join('');
    box.querySelectorAll('.rs-li').forEach(function(li){
      li.addEventListener('click', function(){
        var sid = li.getAttribute('data-sid');
        var sname = li.getAttribute('data-sname');
        startNewThread(sid, sname);
      });
    });
  }
  function setupSearch(){
    $('rsStuSearch').addEventListener('input', function(e){
      var q = e.target.value.trim();
      var all = cachedStudents || [];
      var filtered = all;
      if(curClassFilter) filtered = filtered.filter(function(s){ return s.className===curClassFilter; });
      draw(q ? filtered.filter(function(s){ return (s.nickname||s.username).indexOf(q)>=0; }) : filtered);
    });
  }
  function drawAll(){
    var all = cachedStudents || [];
    buildClsBar(all);
    var filtered = all;
    if(curClassFilter) filtered = filtered.filter(function(s){ return s.className===curClassFilter; });
    draw(filtered);
  }
  if(cachedStudents){ drawAll(); setupSearch(); return; }
  notice('students').then(function(d){
    if(d.success){
      cachedStudents = d.students || [];
      drawAll(); setupSearch();
    } else {
      $('rsStuList').innerHTML = '<div class="rs-empty">'+esc(d.message||'加载失败')+'</div>';
    }
  });
}
function startNewThread(sid, sname){
  var threadId = ME.id + '_' + sid;
  var t = threads.find(function(x){ return x.threadId===threadId; });
  if(!t){
    t = {threadId:threadId, peerId:sid, peerName:sname, unread:0};
    threads.push(t);
  }
  openThread(threadId);
}

/* ---------- 单会话聊天 ---------- */
function openThread(threadId){
  buildOverlay();
  var t = threads.find(function(x){ return x.threadId===threadId; });
  if(!t){
    // 学生端可能从 watch 直接进入
    t = {threadId:threadId, peerName:'聊天'};
  }
  activeThread = threadId;
  $('rsTitle').textContent = t.peerName || '聊天';
  refreshTopSub(t, threadId);
  // Telegram 顶栏右侧：班级胶囊 + 对方头像（点击弹出资料面板）
  var rh = $('rsRight');
  if(rh){
    var nm = t.peerName || '?';
    rh.innerHTML = '<div class="rs-rhead" id="rsRHead" style="background:'+avGrad(nm)+'">'+esc(nm.charAt(0))+'</div>';
    if(isTeacher()){
      var sid2 = t.peerId || (threadId.indexOf('_')>=0 ? threadId.split('_')[1] : '');
      var st0 = (cachedStudents||[]).find(function(s){ return s.id===sid2 || s.username===sid2; });
      if(st0 && st0.className){
        var rh0 = $('rsRHead');
        if(rh0) rh0.insertAdjacentHTML('beforeend', '<span class="rs-cls">'+esc(st0.className)+'班</span>');
      } else if(!cachedStudents){
        notice('students').then(function(d){
          if(d.success){
            cachedStudents = d.students || [];
            var st3 = cachedStudents.find(function(s){ return s.id===sid2 || s.username===sid2; });
            var rh3 = $('rsRHead');
            if(rh3 && st3 && st3.className && !rh3.querySelector('.rs-cls')){
              rh3.insertAdjacentHTML('beforeend', '<span class="rs-cls">'+esc(st3.className)+'班</span>');
            }
          }
        });
      }
    }
    var rhEl = $('rsRHead');
    rhEl.onclick = function(){ buildProfile(t); };
  }
  $('rsFoot').style.display = 'flex';
  $('rsLeft').classList.add('hide');
  $('rsRight2').classList.add('show');
  var sc = $('rsScroll2');
  sc.innerHTML = '<div class="rs-spin" style="text-align:center;color:#94a3b8;padding:30px">加载中…</div>';
  // 拉历史
  notice('messages', {threadId:threadId}).then(function(d){
    if(d.success){
      msgsByThread[threadId] = (d.messages||[]).slice().sort(function(a,b){
        return new Date(a.createdAt)-new Date(b.createdAt);
      });
      renderThreadMsgs(threadId);
      // 有未读 → 标记已读
      if((t.unread||0)>0){
        notice('markRead', {threadId:threadId}).then(function(){
          loadThreads();
        });
      }
    } else {
      sc.innerHTML = '<div class="rs-empty">'+esc(d.message||'加载失败')+'</div>';
    }
  }).catch(function(){
    sc.innerHTML = '<div class="rs-empty">网络错误</div>';
  });
  $('rsOverlay').classList.add('show');
}

function renderThreadMsgs(threadId, container){
  var list = msgsByThread[threadId] || [];
  var sc = container || $('rsScroll2');
  if(!list.length){
    sc.innerHTML = '<div style="flex:1;display:flex;align-items:center;justify-content:center;padding:40px 24px"><div style="text-align:center"><div style="width:52px;height:52px;border-radius:50%;margin:0 auto 12px;background:linear-gradient(135deg,#5AC8FA,#3390EC);display:flex;align-items:center;justify-content:center;color:#fff;font-size:22px;font-weight:700;box-shadow:0 6px 18px rgba(51,144,236,.3)">💬</div><div style="font-size:15px;color:#111;font-weight:600">还没有消息</div><div style="font-size:13px;color:#8e969c;margin-top:5px">在下方输入框发送第一条消息</div></div></div>';
    return;
  }
  var html = '';
  var lastDate = '';
  list.forEach(function(m){
    var d = new Date(m.createdAt);
    var ds = d.toDateString();
    if(ds !== lastDate){
      lastDate = ds;
      var now = new Date();
      var label = ds===now.toDateString() ? '今天' :
        (new Date(now-86400000).toDateString()===ds ? '昨天' : (d.getMonth()+1)+'月'+d.getDate()+'日');
      html += '<div class="rs-date">'+label+'</div>';
    }
    var mine = m.fromId === (ME && ME.id);
    if(m.withdrawn){
      html += '<div class="rs-sys">'+(mine?'你':'对方')+'撤回了一条消息</div>';
      return;
    }
    var peerName = m.fromName || '';
    var meta = '<span class="rs-meta"><span class="rs-tt">'+fmtTime(m.createdAt)+'</span>'+
      (mine ? '<span class="rs-tick">'+(m.read
        ? '<svg width="18" height="12" viewBox="0 0 18 12" fill="none"><path d="M1 6.5l4 3.5L15 1" stroke="#3390EC" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.5 9.5l2 1.5L18 1.5" stroke="#3390EC" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg width="10" height="12" viewBox="0 0 10 12" fill="none"><path d="M1 6l3 3L9 1.5" stroke="#98a0a5" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>')+'</span>' : '')+
      '</span>';
    html += '<div class="rs-row'+(mine?' me':'')+'">'+
      '<div class="rs-bav" style="background:'+avGrad(peerName)+'">'+esc(peerName.charAt(0)||'?')+'</div>'+
      '<div class="rs-bubble" data-mid="'+m._id+'"><div class="rs-msg">'+esc(m.content)+'</div>'+meta+'</div></div>';
  });
  sc.innerHTML = html;
  sc.scrollTop = sc.scrollHeight;
  // 长按自己消息 → 撤回菜单（仅未读可撤回，云函数判定）
  sc.querySelectorAll('.rs-row.me .rs-bubble').forEach(function(b){
    var timer=null;
    b.addEventListener('touchstart', function(){
      var mid = b.getAttribute('data-mid');
      timer = setTimeout(function(){ showMsgMenu(b, mid); }, 520);
    }, {passive:true});
    b.addEventListener('touchend', function(){ clearTimeout(timer); });
    b.addEventListener('touchmove', function(){ clearTimeout(timer); }, {passive:true});
  });
}

function showMsgMenu(el, mid){
  var menu = document.createElement('div');
  menu.id = 'rsMsgMenu';
  menu.innerHTML = '<button>撤回</button>';
  document.body.appendChild(menu);
  var r = el.getBoundingClientRect();
  menu.style.left = Math.min(r.left, window.innerWidth-120) + 'px';
  menu.style.top = Math.max(r.top - 48, 8) + 'px';
  menu.style.display = 'block';
  function hide(){
    menu.style.display='none';
    if(menu.parentNode) menu.parentNode.removeChild(menu);
    document.removeEventListener('touchstart', hide, true);
    document.removeEventListener('click', hide, true);
  }
  setTimeout(function(){
    document.addEventListener('touchstart', hide, true);
    document.addEventListener('click', hide, true);
  }, 10);
  menu.querySelector('button').addEventListener('click', function(){
    hide();
    notice('withdraw', {messageId:mid}).then(function(d){
      if(d.success){
        toast('已撤回');
        loadThreads();
        if(activeThread) openThread(activeThread);
      } else {
        toast(d.message || '撤回失败（已读消息不可撤回）');
      }
    });
  });
}

/* ---------- 发送 ---------- */
function doSend(){
  var input = $('rsInput');
  var content = input.value.trim();
  if(!content || !activeThread) return;
  var threadId = activeThread;
  input.value = '';
  input.style.height = 'auto';
  var payload = {threadId:threadId, content:content, type:'text'};
  // 接收者信息从会话对象获取（师生都需要 toUserId）
  var t = threads.find(function(x){return x.threadId===threadId;});
  if(t){ payload.toUserId = t.peerId; payload.toName = t.peerName; }
  notice('send', payload).then(function(d){
    if(!d.success){
      input.value = content;
      toast(d.message || '发送失败');
      return;
    }
    // 无论 watch 是否在线，主动拉取保证 UI 立即更新（watch 是增量优化）
    notice('messages', {threadId:threadId}).then(function(r){
      if(r.success) applyIncomingMsgs(threadId, r.messages||[]);
    });
  }).catch(function(){
    input.value = content;
    toast('网络错误');
  });
}

/* ---------- 打开消息中心 ---------- */
function openCenter(){
  buildOverlay();
  renderList();
  $('rsOverlay').classList.add('show');
  loadThreads();
}

/* ================= 学生端悬浮聊天窗（v131：弹窗形式，向下延伸放大动画） ================= */
var chatWin = null;
var chatWinThread = null;   // 悬浮窗当前打开的 threadId
function buildChatWin(){
  if($('rsChatWin')) return;

  var mask = document.createElement('div');
  mask.id = 'rsChatMask';
  mask.addEventListener('click', closeChatWin);
  document.body.appendChild(mask);

  var w = document.createElement('div');
  w.id = 'rsChatWin';
  w.innerHTML =
    '<div class="cw-top">'+
      '<div class="cw-who"><div class="cw-wav" id="cwAv"></div><div><div class="cw-nm" id="cwNm"></div><div class="cw-tag" id="cwTag"></div></div></div>'+
      '<button class="cw-close" id="cwClose" aria-label="关闭">✕</button>'+
    '</div>'+
    '<div class="cw-body" id="cwBody"></div>'+
    '<div class="cw-foot">'+
      '<div class="cw-quick" id="cwQuick">'+
        '<button type="button" data-q="收到">收到</button>'+
        '<button type="button" data-q="好的老师">好的老师</button>'+
        '<button type="button" data-q="我马上改">我马上改</button>'+
      '</div>'+
      '<div class="cw-inputrow">'+
        '<textarea class="cw-input" id="cwInput" rows="1" placeholder="输入消息…"></textarea>'+
        '<button class="cw-send" id="cwSend" aria-label="发送"><svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor"><path d="M2.7 10.9l17.3-7.4c.8-.3 1.6.5 1.3 1.3l-7.4 17.3c-.3.7-1.3.8-1.7.1l-3.2-5.4-5.4-3.2c-.7-.4-.6-1.4.1-1.7z"/></svg></button>'+
      '</div>'+
    '</div>';
  document.body.appendChild(w);

  $('cwClose').addEventListener('click', closeChatWin);

  var input = $('cwInput');
  input.addEventListener('input', function(){
    input.style.height='auto';
    input.style.height=Math.min(input.scrollHeight,96)+'px';
  });
  input.addEventListener('keydown', function(e){
    if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); sendWin(); }
  });
  $('cwSend').addEventListener('click', sendWin);

  $('cwQuick').addEventListener('click', function(e){
    var btn = e.target && e.target.closest ? e.target.closest('button[data-q]') : null;
    if(!btn) return;
    input.value = btn.getAttribute('data-q') || '';
    sendWin();
  });

  // 键盘弹起时把抽屉顶上去（安卓/iOS 通用）
  if(window.visualViewport){
    window.visualViewport.addEventListener('resize', function(){
      if(window.innerWidth >= 768) return;
      var box = $('rsChatWin');
      if(!box || !box.classList.contains('show')) return;
      var vv = window.visualViewport;
      var gap = Math.max(0, window.innerHeight - (vv.height + vv.offsetTop));
      box.style.bottom = gap + 'px';
      var body = $('cwBody');
      if(body) body.scrollTop = body.scrollHeight;
    });
  }
}
function openChatWin(threadId){
  buildChatWin();
  var t = threads.find(function(x){ return x.threadId===threadId; });
  if(!t) t = {threadId:threadId, peerName:'老师'};
  chatWinThread = threadId;
  activeThread = threadId;
  var nm = t.peerName || '老师';
  $('cwAv').textContent = nm.charAt(0);
  $('cwAv').style.background = avGrad(nm);
  $('cwNm').textContent = nm;
  $('cwTag').textContent = 'Raysun 老师';
  var body = $('cwBody');
  body.innerHTML = '<div style="text-align:center;color:#98a0a5;padding:30px">加载中…</div>';
  bannerSuppressed = true;
  if($('rsChatMask')) $('rsChatMask').classList.add('show');
  if(chatPollTimer) clearInterval(chatPollTimer);
  chatPollTimer = setInterval(function(){
    if(!chatWinThread) return;
    notice('messages', { threadId: chatWinThread }).then(function(d){
      if(d && d.success) applyIncomingMsgs(chatWinThread, d.messages || []);
      lastUpdateAt = Date.now();
    }).catch(function(){});
  }, 2000);
  var _bn = $('rsBanner'); if(_bn){ _bn.classList.remove('show'); _bn.classList.remove('mini'); }
  $('rsChatWin').classList.add('show');
  notice('messages', {threadId:threadId}).then(function(d){
    if(d.success){
      applyIncomingMsgs(threadId, d.messages||[]);
      // 点开悬浮窗 → 标记已读（横幅消失、未读清零）
      if((t.unread||0)>0){
        notice('markRead', {threadId:threadId}).then(function(){
          loadThreads();
        });
      }
    }
  });
}
function closeChatWin(){
  var w = $('rsChatWin');
  if(w){ w.classList.remove('show'); w.style.bottom = ''; }
  var m = $('rsChatMask');
  if(m) m.classList.remove('show');
  bannerSuppressed = false;
  if(chatPollTimer){ clearInterval(chatPollTimer); chatPollTimer = null; }
  setTimeout(function(){ try{ loadThreads(); renderBanner(); }catch(e){} }, 400);
  chatWinThread = null;
  activeThread = null;
}
function sendWin(){
  var input = $('cwInput');
  var content = input.value.trim();
  if(!content || !chatWinThread) return;
  var threadId = chatWinThread;
  input.value = '';
  input.style.height = 'auto';
  var payload = {threadId:threadId, content:content, type:'text'};
  var t = threads.find(function(x){ return x.threadId===threadId; });
  if(t){ payload.toUserId = t.peerId; payload.toName = t.peerName; }
  notice('send', payload).then(function(d){
    if(!d.success){
      input.value = content;
      toast(d.message || '发送失败');
      return;
    }
    notice('messages', {threadId:threadId}).then(function(r){
      if(r.success) applyIncomingMsgs(threadId, r.messages||[]);
    });
  }).catch(function(){
    input.value = content;
    toast('网络错误');
  });
}

/* ================= 轮询 ================= */
function loadThreads(){
  return notice('threads').then(function(d){
    if(d.success){ refreshThreads(d); }
  }).catch(function(){});
}
function startPolling(interval){
  stopPolling();
  pollTimer = setInterval(loadThreads, interval || 3000);
}
function stopPolling(){
  if(pollTimer){ clearInterval(pollTimer); pollTimer=null; }
}

/* ================= SDK 实时 watch ================= */
function loadScript(src){
  return new Promise(function(resolve, reject){
    var s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}
function initSdk(){
  if(sdkReady) return Promise.resolve();
  // v108：SDK 建立期间先用轮询兜底，保证数据始终是新的（watch 建立后自动停）
  if(!pollTimer) startPolling();
  // SDK 从国内 TCB 静态托管加载（947KB 大文件，国内节点秒下；script 标签跨域无需 CORS）
  var sdkUrl = (function(){
    var BASE = 'https://raysun-reading-d5gxx923460e3b723-1339311273.tcloudbaseapp.com/cdn/';
    return BASE + 'cloudbase.full.js?v=4';
  })();
  return loadScript(sdkUrl).then(function(){
    var app = window.cloudbase.init({env:ENV_ID});
    var auth = app.auth();
    return notice('getTicket').then(function(d){
      if(!d.success || !d.ticket) throw new Error('no ticket');
      var login = auth.signInWithCustomTicket ? auth.signInWithCustomTicket(d.ticket)
        : auth.signInWithTicket(d.ticket);
      return Promise.resolve(login).then(function(){
        var db = app.database();
        var query = ROLE==='teacher'
          ? db.collection('messages').where({teacherId: ME.id})
          : db.collection('messages').where({studentId: ME.id});
        watcher = query.watch({
          onChange: function(snapshot){
            watchAlive = true;
            var changes = snapshot.docChanges || [];
            // 按 threadId 分组
            var byThread = {};
            changes.forEach(function(c){
              var doc = c.doc;
              if(!doc || !doc.threadId) return;
              (byThread[doc.threadId] = byThread[doc.threadId] || []).push(doc);
            });
            Object.keys(byThread).forEach(function(tid){
              applyIncomingMsgs(tid, byThread[tid]);
            });
            // 刷新会话列表状态（未读数）
            loadThreads();
          },
          onError: function(err){
            watchAlive = false;
            startPolling();
          }
        });
        sdkReady = true;
        watchAlive = true;
        startPolling(4000);   // 保留心跳轮询：watch 可能"假活"，不能只靠它
      });
    });
  }).catch(function(){
    // SDK 加载/登录失败 → 轮询兜底
    watchAlive = false;
    startPolling();
  });
}

/* ============ v185 学生端长轮询（微信式实时） ============
   服务端 notice 的 inbox 动作会挂起最多 15 秒，老师一发消息立即返回。
   不依赖数据库安全规则，比 watch 可靠。 */
function stopInboxPoll(){
  if(inboxTimer){ clearTimeout(inboxTimer); inboxTimer = null; }
  inboxBusy = false;
}

/* ---------- 跨标签页选主：同一浏览器只跑一条长轮询 ---------- */
var TAB_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
var LEADER_KEY = 'rs_inbox_leader';
var LEADER_TTL = 9000;          // 9 秒没续期视为失效
var leaderTimer = null;
var inboxChannel = null;
try{ if('BroadcastChannel' in window) inboxChannel = new BroadcastChannel('raysun_msg'); }catch(e){ inboxChannel = null; }

function readLeader(){
  try{
    var raw = localStorage.getItem(LEADER_KEY);
    if(!raw) return null;
    var o = JSON.parse(raw);
    if(!o || !o.id) return null;
    if(Date.now() - (o.ts || 0) > LEADER_TTL) return null;
    return o;
  }catch(e){ return null; }
}
function writeLeader(){
  try{ localStorage.setItem(LEADER_KEY, JSON.stringify({ id:TAB_ID, ts:Date.now() })); }catch(e){}
}
function clearLeader(){
  try{
    var o = readLeader();
    if(o && o.id === TAB_ID) localStorage.removeItem(LEADER_KEY);
  }catch(e){}
}
function amLeader(){
  var o = readLeader();
  return !!(o && o.id === TAB_ID);
}
// 尝试成为主标签（多个标签同时抢时，写后重读，只有读到自己才算成功）
function tryClaim(){
  var o = readLeader();
  if(o && o.id !== TAB_ID) return false;
  writeLeader();
  var again = readLeader();
  return !!(again && again.id === TAB_ID);
}
function startLeaderHeartbeat(){
  if(leaderTimer) clearInterval(leaderTimer);
  leaderTimer = setInterval(function(){
    if(amLeader()){
      writeLeader();                       // 续期
    }else if(!readLeader() && !document.hidden){
      if(tryClaim()) startInboxPoll();     // 主标签挂了，接管
    }
  }, 4000);
}
window.addEventListener('beforeunload', function(){ clearLeader(); });
window.addEventListener('pagehide', function(){ clearLeader(); });

function startInboxPoll(){
  if(!INBOX_ENABLED) return;
  if(ROLE !== 'student' || !ME) return;
  if(document.hidden) return;

  // 只有主标签发请求；非主标签等广播
  if(!amLeader() && !tryClaim()){
    if(inboxTimer){ clearTimeout(inboxTimer); inboxTimer = null; }
    return;
  }
  writeLeader();
  startLeaderHeartbeat();

  if(inboxTimer) clearTimeout(inboxTimer);
  if(!inboxSince) inboxSince = Date.now();

  function arm(delay){
    if(inboxTimer) clearTimeout(inboxTimer);
    inboxTimer = setTimeout(tick, delay || 0);
  }
  function applyItems(items){
    var byThread = {};
    (items || []).forEach(function(it){
      var msg = {
        _id: it.messageId, threadId: it.threadId, fromId: it.fromId,
        fromName: it.fromName, content: it.content,
        createdAt: new Date(it.at).toISOString()
      };
      (byThread[it.threadId] = byThread[it.threadId] || []).push(msg);
    });
    Object.keys(byThread).forEach(function(tid){ applyIncomingMsgs(tid, byThread[tid]); });
    lastUpdateAt = Date.now();
  }
  function tick(){
    if(document.hidden){
      // 主标签切到后台 → 让出主位，交给其他可见标签
      clearLeader();
      if(inboxTimer){ clearTimeout(inboxTimer); inboxTimer = null; }
      return;
    }
    if(!amLeader()){                     // 被别人接管了
      if(inboxTimer){ clearTimeout(inboxTimer); inboxTimer = null; }
      return;
    }
    writeLeader();
    inboxBusy = true;
    var guard = setTimeout(function(){ inboxBusy = false; arm(600); }, 22000);
    notice('inbox', { since: inboxSince, wait: 15 }).then(function(d){
      clearTimeout(guard);
      inboxBusy = false;
      if(!d || !d.success){ arm(3000); return; }
      if(d.serverTime) inboxSince = d.serverTime;
      var items = d.items || [];
      if(items.length){
        applyItems(items);
        if(inboxChannel){ try{ inboxChannel.postMessage({ type:'msgs', items: items, unreadCount: d.unreadCount || 0, serverTime: d.serverTime }); }catch(e){} }
        loadThreads();
      }
      arm(items.length ? 150 : 300 + Math.floor(Math.random()*250));   // 轻微抖动，避免同时打
    }).catch(function(){
      clearTimeout(guard);
      inboxBusy = false;
      arm(4000 + Math.floor(Math.random()*1000));
    });
  }
  arm(0);
}

// 接收主标签广播：其他标签直接应用消息，不再各自请求
if(inboxChannel){
  inboxChannel.onmessage = function(ev){
    var d = ev && ev.data;
    if(!d || d.type !== 'msgs' || !d.items || !d.items.length) return;
    var byThread = {};
    d.items.forEach(function(it){
      var msg = {
        _id: it.messageId, threadId: it.threadId, fromId: it.fromId,
        fromName: it.fromName, content: it.content,
        createdAt: new Date(it.at).toISOString()
      };
      (byThread[it.threadId] = byThread[it.threadId] || []).push(msg);
    });
    Object.keys(byThread).forEach(function(tid){ applyIncomingMsgs(tid, byThread[tid]); });
    lastUpdateAt = Date.now();
    loadThreads();
  };
}

/* v185 看门狗：实时通道可能"连上了但收不到消息"，20 秒没有更新就自动回到轮询 */
setInterval(function(){
  if(!initDone) return;
  var stale = (Date.now() - (lastUpdateAt || 0)) > 20000;
  if(stale && !pollTimer){
    watchAlive = false;
    startPolling(3000);
    loadThreads();
  }
}, 8000);

/* 页面可见性：后台时保持 watch（自动重连），回前台立即拉一次 */
document.addEventListener('visibilitychange', function(){
  if(!document.hidden){
    loadThreads();
    if(sdkReady && (!watcher)) initSdk();
    if(!pollTimer) startPolling(3000);
    if(ROLE === 'student' && !PAGE_MODE && !inboxTimer) startInboxPoll();
  } else {
    stopInboxPoll();
    stopPolling();          // 后台不轮询，省请求
  }
});

/* ================= 初始化 ================= */
window.RaysunMsg = {
  init: function(opts){
    if(initDone) return;
    ENV_ID = opts.env;
    API_BASE = opts.apiBase;
    NOTICE_API = opts.apiBase + '/notice';
    ROLE = opts.role || 'student';
    ME = opts.user;
    getToken = opts.getToken || getToken;
    if(!ME || !ME.id) return;
    initDone = true;
    PAGE_MODE = !!opts.pageMode;
    // v131：独立页模式初始化即打开消息中心
    if(PAGE_MODE) openCenter();
    // v108：先拉一次基线（立即出横幅/列表），同时后台预建实时通道
    loadThreads().then(function(){
      if(ROLE==='student' && !PAGE_MODE) renderBanner();
    });
    // v108：预加载 SDK + 预建 watch（微信式秒开）。用 setTimeout 确保所有浏览器可靠触发
    //（requestIdleCallback 在部分移动端/WebView 下可能永不触发，会导致实时通道一直不建立）
    setTimeout(function(){ initSdk(); }, 300);
    // 长轮询：暂时关闭（疑似打满云函数并发导致整站不可用）
    if(ROLE === 'student' && !PAGE_MODE) setTimeout(startInboxPoll, 300);
  },
  onUnread: function(cb){ unreadCb = cb; },
  openCenter: openCenter,
  openThread: openThread,
  refresh: loadThreads
};

})();
