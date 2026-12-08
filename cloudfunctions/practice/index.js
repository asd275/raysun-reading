// 云函数：practice - 每日刷题
// 智能组卷（主线9 + 保温4 + 错题复习2）、题库标准答案判分、错题间隔重刷、打卡、升降级弹窗、错题本
// 依赖：wx-server-sdk, jsonwebtoken（教师端）
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;
const jwt = require('jsonwebtoken');

const TIKU = require('./tiku-lite.json');
const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';

const PACK_SIZE = 15;
const MAIN_N = 9;
const WARM_N = 4;
const REVIEW_N = 2;
const REVIEW_INTERVALS = [1, 3, 7]; // 错题重刷间隔（天）
const COLLECTIONS = ['practice_packs', 'practice_records', 'practice_mistakes', 'practice_done'];

let _ensurePromise = null;
function ensureCollections() {
  if (!_ensurePromise) {
    _ensurePromise = (async () => {
      for (const c of COLLECTIONS) {
        try { await db.createCollection(c); } catch (e) { /* 已存在 */ }
      }
    })();
  }
  return _ensurePromise;
}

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
      headers: Object.assign({}, CORS_HEADERS, { 'Content-Type': 'application/json; charset=utf-8' }),
      body: JSON.stringify(result || {})
    };
  }
  return result;
}

function verifyToken(token) {
  try { return jwt.verify(token, JWT_SECRET); } catch (e) { return null; }
}

function bjDate(d) {
  const x = new Date(d.getTime() + 8 * 3600 * 1000);
  return x.toISOString().slice(0, 10);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function subKey(q) {
  return (q.subcategory || '').trim() || q.category || '未分类';
}

// ===== 题库索引 =====
const QUESTIONS = {};
const BY_STAGE = { 1: [], 2: [], 3: [], 4: [], 5: [] };
const BY_STAGE_CHOICE = { 1: [], 2: [], 3: [], 4: [], 5: [] };
const BY_SUB = {};          // sub(=subcategory||category) -> qid[]
const CATEGORY_OF_SUB = {}; // sub -> category
Object.keys(TIKU).forEach(qid => {
  const q = TIKU[qid];
  q.id = q.id || qid;
  QUESTIONS[qid] = q;
  const key = (q.subcategory || '').trim() || q.category || '未分类';
  (BY_SUB[key] = BY_SUB[key] || []).push(qid);
  if (q.category) CATEGORY_OF_SUB[key] = q.category;
  const s = q.stage || 3;
  BY_STAGE[s].push(qid);
  if (q.type === 'choice') BY_STAGE_CHOICE[s].push(qid);
});

function publicQuestion(qid) {
  const q = QUESTIONS[qid];
  if (!q) return null;
  // 不下发答案/解析
  return {
    id: q.id,
    type: q.type,
    stem: q.stem,
    options: q.options || null,
    category: q.category,
    subcategory: q.subcategory || null,
    stage: q.stage
  };
}

// ===== 数据访问 =====
async function getUser(username) {
  const res = await db.collection('users').where({ username }).limit(1).get();
  return res.data && res.data[0] ? res.data[0] : null;
}

async function getDoneSet(username) {
  try {
    const res = await db.collection('practice_done').where({ username }).limit(1).get();
    if (res.data && res.data[0]) return new Set(res.data[0].qids || []);
  } catch (e) { /* 集合首次访问尚未创建，按空处理 */ }
  return new Set();
}

async function addDone(username, qids) {
  if (!qids.length) return;
  let doc = null;
  try {
    const res = await db.collection('practice_done').where({ username }).limit(1).get();
    doc = res.data && res.data[0] ? res.data[0] : null;
  } catch (e) { doc = null; }
  if (doc) {
    const set = new Set(doc.qids || []);
    qids.forEach(q => set.add(q));
    await db.collection('practice_done').doc(doc._id).update({
      data: { qids: Array.from(set), updatedAt: db.serverDate() }
    });
  } else {
    await db.collection('practice_done').add({
      data: { username, qids: qids, createdAt: db.serverDate(), updatedAt: db.serverDate() }
    });
  }
}

async function getMistakes(username) {
  try {
    const res = await db.collection('practice_mistakes').where({ username }).limit(1000).get();
    return res.data || [];
  } catch (e) { return []; }
}

async function upsertMistakeWrong(username, qid, stage, sub) {
  const now = Date.now();
  const res = await db.collection('practice_mistakes').where({ username, qid }).limit(1).get();
  if (res.data && res.data[0]) {
    const sch = fsrsSchedule(res.data[0], false);
    await db.collection('practice_mistakes').doc(res.data[0]._id).update({
      data: {
        nextReviewAt: sch.nextReviewAt, lastResult: 'wrong', streak: 0,
        S: sch.S, D: sch.D, reps: sch.reps, lapses: sch.lapses,
        lastReviewAt: sch.lastReviewAt, intervalDays: sch.intervalDays,
        updatedAt: db.serverDate()
      }
    });
  } else {
    const sch = fsrsSchedule({ intervalIdx: 0 }, false);
    await db.collection('practice_mistakes').add({
      data: {
        username, qid, stage: stage, sub: sub,
        nextReviewAt: sch.nextReviewAt,
        S: sch.S, D: sch.D, reps: sch.reps, lapses: sch.lapses,
        intervalIdx: 0, streak: 0, lastResult: 'wrong',
        lastReviewAt: sch.lastReviewAt, intervalDays: sch.intervalDays,
        createdAt: db.serverDate(), updatedAt: db.serverDate()
      }
    });
  }
}

// 复习答对：推进间隔；连续 2 次复习答对 → 移除

/* ================= FSRS 记忆调度（默认参数，自实现） =================
   参考 open-spaced-repetition/ts-fsrs（FSRS-4.5 默认权重）
   S: 记忆稳定度（天）  D: 难度（1-10）  R: 可回忆概率 */
const FSRS_W = [0.4872,1.4003,3.7145,13.8206,5.1618,1.2298,0.8975,0.031,1.6474,0.1367,1.0461,2.1072,0.0793,0.3246,1.587,0.2272,2.8755];
const FSRS_DECAY = -0.5;
const FSRS_FACTOR = 19 / 81;
const FSRS_RETENTION = 0.9;      // 目标记忆保持率
const FSRS_MASTER_S = 21;        // 稳定度 >= 21 天视为掌握，可移出错题本

function fsrsInitS(g){ return Math.max(0.1, FSRS_W[g - 1]); }
function fsrsInitD(g){ return Math.min(10, Math.max(1, FSRS_W[4] - (g - 3) * FSRS_W[5])); }
function fsrsR(t, S){ return Math.pow(1 + FSRS_FACTOR * Math.max(t, 0) / Math.max(S, 0.1), FSRS_DECAY); }
function fsrsInterval(S){
  const days = (S / FSRS_FACTOR) * (Math.pow(FSRS_RETENTION, 1 / FSRS_DECAY) - 1);
  return Math.min(365, Math.max(1, Math.round(days)));
}
function fsrsNextD(D, g){
  const nd = D - FSRS_W[6] * (g - 3);
  return Math.min(10, Math.max(1, FSRS_W[7] * fsrsInitD(4) + (1 - FSRS_W[7]) * nd));
}
function fsrsNextS(D, S, R, g){
  if (g === 1){
    const s = FSRS_W[11] * Math.pow(Math.max(D,1), -FSRS_W[12]) * (Math.pow(S + 1, FSRS_W[13]) - 1) * Math.exp((1 - R) * FSRS_W[14]);
    return Math.min(365, Math.max(0.1, s));
  }
  const s = S * (1 + Math.exp(FSRS_W[8]) * (11 - D) * Math.pow(Math.max(S,0.1), -FSRS_W[9]) * (Math.exp((1 - R) * FSRS_W[10]) - 1));
  return Math.min(365, Math.max(0.1, s));
}
/* 由旧数据迁移：用 intervalIdx 估一个初始稳定度 */
function fsrsMigrate(doc){
  const idx = Number(doc.intervalIdx || 0);
  const guess = [1, 3, 7, 14][Math.min(idx, 3)] || 1;
  return { S: Number(doc.S || guess), D: Number(doc.D || 5), reps: Number(doc.reps || 0), lapses: Number(doc.lapses || 0) };
}
/* 一次作答后的新排期 */
function fsrsSchedule(doc, correct){
  const now = Date.now();
  const base = fsrsMigrate(doc);
  const last = Number(doc.lastReviewAt || doc.updatedAtMs || now);
  const elapsedDays = Math.max(0, (now - last) / 86400000);
  let { S, D, reps, lapses } = base;
  const R = fsrsR(elapsedDays, S);
  const g = correct ? 3 : 1;          // 答对=Good，答错=Again
  if (reps === 0){
    S = fsrsInitS(g);
    D = fsrsInitD(g);
  } else {
    S = fsrsNextS(D, S, R, g);
    D = fsrsNextD(D, g);
  }
  if (!correct) lapses++;
  reps++;
  const intervalDays = correct ? fsrsInterval(S) : 1;
  return {
    S: Math.round(S * 100) / 100,
    D: Math.round(D * 100) / 100,
    reps, lapses,
    lastReviewAt: now,
    updatedAtMs: now,
    nextReviewAt: now + intervalDays * 86400000,
    intervalDays,
    mastered: correct && S >= FSRS_MASTER_S
  };
}

async function resolveMistakeRight(username, qid) {
  const res = await db.collection('practice_mistakes').where({ username, qid }).limit(1).get();
  if (!res.data || !res.data[0]) return;
  const doc = res.data[0];
  const sch = fsrsSchedule(doc, true);
  if (sch.mastered) {
    await db.collection('practice_mistakes').doc(doc._id).remove();
    await addDone(username, [qid]);
    return;
  }
  await db.collection('practice_mistakes').doc(doc._id).update({
    data: {
      streak: (doc.streak || 0) + 1, lastResult: 'right',
      S: sch.S, D: sch.D, reps: sch.reps, lapses: sch.lapses,
      lastReviewAt: sch.lastReviewAt, nextReviewAt: sch.nextReviewAt,
      intervalDays: sch.intervalDays, updatedAt: db.serverDate()
    }
  });
}

// 按考点轮转抽题：pool 为 qid 数组，按 sub 分组，每个 sub 依次出 1 题
function rotateBySub(pool, need, excludeSet) {
  const buckets = {};
  pool.forEach(qid => {
    if (excludeSet && excludeSet.has(qid)) return;
    const s = subKey(QUESTIONS[qid]);
    (buckets[s] = buckets[s] || []).push(qid);
  });
  Object.keys(buckets).forEach(k => { buckets[k] = shuffle(buckets[k]); });
  const out = [];
  const subs = shuffle(Object.keys(buckets));
  let progressed = true;
  while (out.length < need && progressed) {
    progressed = false;
    for (const s of subs) {
      if (buckets[s].length) {
        out.push(buckets[s].pop());
        progressed = true;
        if (out.length >= need) break;
      }
    }
  }
  return out;
}

// ===== 画像机械合并（错题 → users.memory.weakPoints）=====
async function mergeWrongToProfile(user, wrongs) {
  if (!wrongs.length) return;
  const mem = user.memory || {};
  const wps = (mem.weakPoints || []).slice();
  wrongs.forEach(({ qid, sub }) => {
    const q = QUESTIONS[qid];
    const tag = sub || subKey(q);
    const evidence = q.stem.slice(0, 60);
    const idx = wps.findIndex(w => w.tag === tag);
    if (idx >= 0) {
      wps[idx] = Object.assign({}, wps[idx], {
        count: (wps[idx].count || 1) + 1,
        lastAt: new Date().toISOString(),
        evidence: [evidence].concat(wps[idx].evidence || []).slice(0, 3)
      });
    } else {
      wps.push({ tag, count: 1, lastAt: new Date().toISOString(), evidence: [evidence] });
    }
  });
  wps.sort((a, b) => (b.count || 0) - (a.count || 0));
  await db.collection('users').doc(user._id).update({ data: { memory: Object.assign({}, mem, { weakPoints: wps }) } });
}

// ===== 组卷 =====

/* ================= 向量检索选同类题 =================
   优先：语义检索（search 云函数）→ 过滤已做/已在错题池/非选择题
   兜底：本地按 sub 过滤 */
async function vectorPickQids(sub, need, exclude){
  const out = [];
  const category = CATEGORY_OF_SUB[sub] || sub;
  try {
    const token = jwt.sign({ username: '__system__', role: 'admin' }, JWT_SECRET, { expiresIn: 300 });
    const r = await cloud.callFunction({
      name: 'search',
      data: { query: sub + ' 常见错误 典型题', topK: 20, category: category, token: token }
    });
    const list = (r && r.result && r.result.data && r.result.data.results) || [];
    list.forEach(it => {
      if (out.length >= need) return;
      const qid = it && it.id;
      if (!qid || !QUESTIONS[qid]) return;
      if (exclude.has(qid) || out.indexOf(qid) >= 0) return;
      const q = QUESTIONS[qid];
      if (q.type !== 'choice') return;
      const key = (q.subcategory || '').trim() || q.category || '未分类';
      if (key !== sub && q.category !== category) return;
      out.push(qid);
    });
  } catch (e) {
    console.warn('向量检索失败，回落本地选题:', e && e.message);
  }
  if (out.length < need){
    const pool = (BY_SUB[sub] || []).filter(qid =>
      !exclude.has(qid) && out.indexOf(qid) < 0 && QUESTIONS[qid] && QUESTIONS[qid].type === 'choice');
    const more = rotateBySub(pool, need - out.length, new Set([...exclude, ...out]));
    more.forEach(q => out.push(q));
  }
  return out.slice(0, need);
}


/* ================= AI 组卷：按薄弱点组一张针对性卷子 ================= */
const AUTO_WEAK_N = 6;   // 薄弱点题数
const AUTO_REVIEW_N = 4; // 错题复习
async function buildAutoPaper(user){
  const username = user.username;
  const now = Date.now();
  const done = await getDoneSet(username);
  const mistakes = await getMistakes(username);
  const mistakeSet = new Set(mistakes.map(m => m.qid));
  const diag = await diagnose(user);
  const weak = (diag.weak || []).slice(0, 2);

  const used = new Set();
  const items = [];

  // 1) 薄弱点：向量检索同类题，优先未做过
  const weakSubs = weak.length ? weak.map(w => w.sub) : [];
  const per = weakSubs.length === 2 ? Math.ceil(AUTO_WEAK_N / 2) : AUTO_WEAK_N;
  for (const sub of weakSubs){
    const picked = await vectorPickQids(sub, per, new Set([...done, ...mistakeSet, ...used]));
    picked.forEach(qid => {
      if (items.length >= AUTO_WEAK_N) return;
      used.add(qid);
      items.push({ qid, role: 'main', why: '薄弱考点：' + sub });
    });
  }

  // 2) 到期错题
  const due = mistakes.filter(m => (m.nextReviewAt || 0) <= now)
    .sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0))
    .slice(0, AUTO_REVIEW_N);
  due.forEach(m => {
    if (items.length >= AUTO_WEAK_N + AUTO_REVIEW_N) return;
    if (used.has(m.qid)) return;
    used.add(m.qid);
    items.push({ qid: m.qid, role: 'review', why: '到期复习' });
  });

  // 3) 保温：用当前档补齐
  const stage = Number(user.practiceStage) || 3;
  const warmNeed = Math.max(0, PACK_SIZE - items.length);
  if (warmNeed){
    const pool = BY_STAGE_CHOICE[stage].filter(q =>
      !done.has(q) && !mistakeSet.has(q) && !used.has(q));
    const warm = rotateBySub(pool, warmNeed, used);
    warm.forEach(qid => { used.add(qid); items.push({ qid, role: 'warm', why: '保温' }); });
  }

  const shuffled = shuffle(items).map((it, i) => Object.assign({ order: i }, it));
  const packId = 'ap_' + username + '_' + now + '_' + Math.floor(Math.random() * 100000);
  const date = bjDate(new Date());
  await db.collection('practice_packs').add({
    data: {
      packId, username, date, stage, auto: true,
      items: shuffled.map(it => ({ qid: it.qid, role: it.role })),
      submitted: false, createdAt: db.serverDate()
    }
  });
  return {
    packId, date, stage, auto: true,
    weak: weak.map(w => ({ sub: w.sub, accuracy: w.accuracy, mistakes: w.mistakes, due: w.due })),
    questions: shuffled.map(it => Object.assign({ role: it.role, why: it.why, order: it.order }, publicQuestion(it.qid)))
  };
}


/* ================= Elo 难度 / 能力 =================
   题目 elo 越高越难；学生 elo 越高越强
   预期正确率 p = 1 / (1 + 10^((题目elo - 学生elo)/400)) */
const ELO_BASE = 1500, ELO_K = 24;

function eloP(qElo, uElo){ return 1 / (1 + Math.pow(10, ((qElo || ELO_BASE) - (uElo || ELO_BASE)) / 400)); }

let __eloCache = null, __eloCacheAt = 0;
async function getEloMap(force){
  if (!force && __eloCache && Date.now() - __eloCacheAt < 60000) return __eloCache;
  const map = {};
  try {
    const r = await db.collection('question_stats').limit(1000).get();
    (r.data || []).forEach(d => { if (d.qid) map[d.qid] = d; });
  } catch (e) { /* 首次无集合 */ }
  __eloCache = map; __eloCacheAt = Date.now();
  return map;
}
function getUserElo(user){ return Number((user.practiceStats || {}).elo) || ELO_BASE; }
function nextUserElo(userElo, qElo, correct){
  const exp = eloP(qElo, userElo);
  return Math.round(userElo + ELO_K * ((correct ? 1 : 0) - exp));
}
/* 批量更新题目 elo（异步、容错） */
async function updateQuestionElo(pairs){
  if (!pairs.length) return;
  const map = await getEloMap(true);
  for (const it of pairs){
    const row = map[it.qid];
    const qElo = row ? Number(row.elo) : ELO_BASE;
    const exp = eloP(qElo, it.userElo);
    const delta = ELO_K * ((it.correct ? 1 : 0) - exp);
    const newElo = Math.round(qElo - delta);   // 答对 → 题变简单
    const attempts = (row ? Number(row.attempts) : 0) + 1;
    const corrects = (row ? Number(row.correct) : 0) + (it.correct ? 1 : 0);
    try {
      if (row && row._id){
        await db.collection('question_stats').doc(row._id).update({ data: { elo: newElo, attempts, correct: corrects, updatedAt: db.serverDate() } });
      } else {
        await db.collection('question_stats').add({ data: { qid: it.qid, elo: newElo, attempts, correct: corrects, createdAt: db.serverDate(), updatedAt: db.serverDate() } });
      }
    } catch (e) { /* 忽略单条失败 */ }
  }
}
/* 从题目池里挑「预期正确率接近 target」的题 */
function pickByTarget(pool, need, exclude, eloMap, userElo, target){
  target = target || 0.68;
  const scored = pool.filter(qid => !exclude.has(qid)).map(qid => {
    const row = eloMap[qid];
    const qElo = row ? Number(row.elo) : ELO_BASE;
    const p = eloP(qElo, userElo);
    return { qid, p, gap: Math.abs(p - target) };
  }).sort((a, b) => a.gap - b.gap);
  return scored.slice(0, need).map(x => x.qid);
}


/* ================= 定位卷（自适应，20 题） ================= */
const PLACE_N = 20;
const PLACE_STEP = 120;   // 每题调整幅度（Elo）

function placeEstimate(answered){
  let elo = ELO_BASE, lo = 800, hi = 2600;
  for (const a of (answered || [])){
    const correct = !!a.correct;
    if (correct) lo = Math.max(lo, elo); else hi = Math.min(hi, elo);
    elo = correct ? Math.min(hi, elo + PLACE_STEP) : Math.max(lo, elo - PLACE_STEP);
  }
  return Math.round(elo);
}
function stageOfElo(elo){
  if (elo < 1250) return 1;
  if (elo < 1420) return 2;
  if (elo < 1580) return 3;
  if (elo < 1750) return 4;
  return 5;
}
/* 目标正确率：按层级分档 */
function targetPForStage(stage){
  return ({ 1: 0.78, 2: 0.78, 3: 0.68, 4: 0.60, 5: 0.52 })[stage] || 0.68;
}

async function placementNext(user, answered){
  const seen = new Set((answered || []).map(a => a.qid));
  const elo = placeEstimate(answered);
  const eloMap = await getEloMap();
  // 在全部选择题里找 elo 最接近当前估计的一道
  let best = null, bestGap = Infinity;
  for (const qid of BY_STAGE_CHOICE[3].concat(BY_STAGE_CHOICE[4], BY_STAGE_CHOICE[2], BY_STAGE_CHOICE[1], BY_STAGE_CHOICE[5])){
    if (seen.has(qid)) continue;
    const row = eloMap[qid];
    const qElo = row ? Number(row.elo) : ELO_BASE;
    const gap = Math.abs(qElo - elo);
    if (gap < bestGap){ bestGap = gap; best = qid; }
  }
  if (!best) return { done: true, index: (answered || []).length, elo };
  return {
    done: false,
    index: (answered || []).length,
    total: PLACE_N,
    elo,
    question: Object.assign({ qid: best }, publicQuestion(best))
  };
}

async function placementFinish(user, answered){
  const elo = placeEstimate(answered);
  const stage = stageOfElo(elo);
  const right = (answered || []).filter(a => a.correct).length;
  try {
    await db.collection('users').doc(user._id).update({
      data: {
        practiceStage: stage,
        practiceStats: Object.assign({}, user.practiceStats || {}, {
          elo, placementDone: true, placementAt: new Date().toISOString(),
          placementRight: right, placementTotal: (answered || []).length
        })
      }
    });
  } catch (e) { /* 忽略 */ }
  return {
    elo, stage, right, total: (answered || []).length,
    accuracy: (answered || []).length ? Math.round(right * 100 / answered.length) : 0,
    targetP: targetPForStage(stage),
    levelName: ({1:'L1 基础巩固',2:'L2 基础进阶',3:'L3 核心提升',4:'L4 强化冲刺',5:'L5 挑战满分'})[stage]
  };
}

async function buildPack(user, stage) {
  const username = user.username;
  const done = await getDoneSet(username);
  const mistakes = await getMistakes(username);
  const mistakeSet = new Set(mistakes.map(m => m.qid));
  const now = Date.now();
  const dueReviews = mistakes.filter(m => (m.nextReviewAt || 0) <= now).sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));

  const used = new Set(); // 本组已选
  const items = [];

  // 1) 复习题（错题池到期）—— 优先
  const review = dueReviews.slice(0, REVIEW_N).map(m => m.qid);
  review.forEach(qid => { used.add(qid); items.push({ qid, role: 'review' }); });

  // 2) 主线题（当前档，选择题，未做过）
  let mainPool = BY_STAGE_CHOICE[stage].filter(q => !done.has(q) && !mistakeSet.has(q));
  const eloMap = await getEloMap();
  const userElo = getUserElo(user);
  // 先按考点轮转保证覆盖，再按「预期正确率 0.6-0.75」微调顺序
  let main = rotateBySub(mainPool, MAIN_N, used);
  if (main.length){
    const better = pickByTarget(main, MAIN_N, used, eloMap, userElo, targetPForStage(stage));
    const merged = [];
    better.forEach(q => merged.push(q));
    main.forEach(q => { if (merged.length < MAIN_N && merged.indexOf(q) < 0) merged.push(q); });
    main = merged.slice(0, MAIN_N);
  }
  main.forEach(qid => { used.add(qid); items.push({ qid, role: 'main' }); });
  let stageExhausted = false;
  if (main.length < MAIN_N) {
    // 降级：同档已做对题（再巩固）→ 低一档未做
    let extra = rotateBySub(BY_STAGE_CHOICE[stage], MAIN_N - main.length, new Set([...used, ...mistakeSet]));
    if (extra.length < MAIN_N - main.length && stage > 1) {
      extra = extra.concat(rotateBySub(BY_STAGE_CHOICE[stage - 1], MAIN_N - main.length - extra.length, new Set([...used, ...extra])));
    }
    if (extra.length < MAIN_N - main.length) stageExhausted = true;
    extra.forEach(qid => { used.add(qid); items.push({ qid, role: 'main' }); });
    main = main.concat(extra);
  }

  // 3) 保温题（低档跨考点；L1 用同档未练）
  const warmNeed = PACK_SIZE - items.length;
  let warmPool = [];
  for (let s = Math.max(1, stage - 1); s >= 1; s--) {
    warmPool = warmPool.concat(BY_STAGE_CHOICE[s]);
  }
  if (!warmPool.length) warmPool = BY_STAGE_CHOICE[stage];
  let warm = rotateBySub(warmPool, warmNeed, new Set([...used, ...mistakeSet]));
  if (warm.length < warmNeed) {
    // 允许错题池外的同档题
    warm = warm.concat(rotateBySub(BY_STAGE_CHOICE[stage], warmNeed - warm.length, new Set([...used, ...warm])));
  }
  warm.forEach(qid => { used.add(qid); items.push({ qid, role: 'warm' }); });

  // 剩余缺口：再取到期错题（已经取过 REVIEW_N 之外的）
  if (items.length < PACK_SIZE) {
    const more = dueReviews.slice(REVIEW_N).filter(m => !used.has(m.qid)).slice(0, PACK_SIZE - items.length).map(m => m.qid);
    more.forEach(qid => { used.add(qid); items.push({ qid, role: 'review' }); });
  }

  // 打乱顺序（复习/保温不按位置聚集）
  const shuffled = shuffle(items).map((it, i) => Object.assign({ order: i }, it));
  const packId = 'pk_' + username + '_' + now + '_' + Math.floor(Math.random() * 100000);
  const date = bjDate(new Date());
  await db.collection('practice_packs').add({
    data: {
      packId, username, date, stage,
      items: shuffled.map(it => ({ qid: it.qid, role: it.role })),
      submitted: false,
      createdAt: db.serverDate()
    }
  });
  return {
    packId,
    date,
    stage,
    questions: shuffled.map(it => Object.assign({ role: it.role, order: it.order }, publicQuestion(it.qid))),
    stageExhausted
  };
}

// ===== 提交判分 =====
function normalizeAnswer(s) {
  return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
}

async function submitPack(user, packId, answers) {
  const username = user.username;
  const pres = await db.collection('practice_packs').where({ packId, username }).limit(1).get();
  if (!pres.data || !pres.data[0]) throw new Error('题包不存在或不属于当前用户');
  const pack = pres.data[0];
  if (pack.submitted) throw new Error('题包已提交，请勿重复提交');

  const ansMap = {};
  (answers || []).forEach(a => { ansMap[a.qid] = a.chosen; });
  const date = bjDate(new Date());
  const records = [];
  const details = [];
  const wrongs = [];
  const reviewRight = [];
  let correctCount = 0;

  for (const it of pack.items) {
    const q = QUESTIONS[it.qid];
    const chosen = ansMap[it.qid];
    const correctAns = normalizeAnswer(q.answer);
    // 选择题：字母比对；同时兼容学生直接填选项文本
    let correct = false;
    if (q.type === 'choice') {
      const c = normalizeAnswer(chosen);
      if (c === correctAns) correct = true;
      const letter = correctAns.match(/^[a-d]$/);
      if (!correct && letter && q.options) {
        const idx = letter[0].charCodeAt(0) - 97;
        if (c === normalizeAnswer(q.options[idx])) correct = true;
      }
    }
    if (correct) correctCount++;
    const stage = q.stage, sub = subKey(q);
    records.push({
      username, qid: it.qid, packId, date,
      role: it.role, stage, sub,
      chosen: chosen == null ? '' : String(chosen),
      correct, createdAt: db.serverDate()
    });
    details.push({
      qid: it.qid, role: it.role, correct,
      chosen: chosen == null ? '' : String(chosen),
      answer: q.answer,
      explanation: q.explanation || '',
      stem: q.stem, options: q.options || null,
      type: q.type, subcategory: sub
    });
    if (correct) {
      if (it.role === 'review') reviewRight.push(it.qid);
    } else {
      wrongs.push({ qid: it.qid, stage, sub });
    }
  }

  // 批量写记录 + Elo 更新
  const eloMap = await getEloMap();
  const userElo = getUserElo(user);
  const eloPairs = [];
  let curElo = userElo;
  for (const rec of records) {
    await db.collection('practice_records').add({ data: rec });
    const row = eloMap[rec.qid];
    const qElo = row ? Number(row.elo) : ELO_BASE;
    eloPairs.push({ qid: rec.qid, correct: !!rec.correct, userElo: curElo });
    curElo = nextUserElo(curElo, qElo, !!rec.correct);
  }
  if (eloPairs.length){
    try {
      await db.collection('users').doc(user._id).update({
        data: { practiceStats: Object.assign({}, user.practiceStats || {}, { elo: curElo }) }
      });
    } catch (e) { /* 忽略 */ }
    await updateQuestionElo(eloPairs);
  }
  // 错题池更新
  for (const w of wrongs) {
    await upsertMistakeWrong(username, w.qid, w.stage, w.sub);
  }
  for (const qid of reviewRight) {
    await resolveMistakeRight(username, qid);
  }
  // 答对（非错题池）的题进 done
  const rightNew = records.filter(r => r.correct && r.role !== 'review').map(r => r.qid);
  await addDone(username, rightNew);
  // 画像
  await mergeWrongToProfile(user, wrongs);

  // 自动升降档：最近 10 题 >=9 对 → 升；最近 5 题全错 → 降
  let autoStageNote = null;
  try {
    const prevRecent = Array.isArray((user.practiceStats || {}).recent) ? user.practiceStats.recent.slice(-19) : [];
    const recent = prevRecent.concat(records.map(r => r.correct ? 1 : 0)).slice(-20);
    const last10 = recent.slice(-10);
    const last5 = recent.slice(-5);
    let stageNow = Number(user.practiceStage) || 3;
    if (last10.length === 10 && last10.filter(x => x).length >= 9 && stageNow < 5){
      stageNow += 1; autoStageNote = '连续答对，已升到 L' + stageNow;
    } else if (last5.length === 5 && last5.every(x => !x) && stageNow > 1){
      stageNow -= 1; autoStageNote = '最近连续答错，已降到 L' + stageNow;
    }
    await db.collection('users').doc(user._id).update({
      data: { practiceStage: stageNow, practiceStats: Object.assign({}, user.practiceStats || {}, { recent }) }
    });
    user.practiceStage = stageNow;
  } catch (e) { /* 忽略 */ }

  // 统计 + 打卡
  const stats = user.practiceStats || {};
  const lastDate = stats.lastDate || '';
  let streak = stats.streak || 0;
  if (lastDate !== date) {
    const yest = bjDate(new Date(Date.now() - 86400000));
    streak = (lastDate === yest) ? streak + 1 : 1;
  }
  const totalPacks = (stats.totalPacks || 0) + 1;
  const totalQuestions = (stats.totalQuestions || 0) + records.length;
  const totalCorrect = (stats.totalCorrect || 0) + correctCount;
  const newStats = Object.assign({}, stats, {
    totalPacks,
    totalQuestions,
    totalCorrect,
    streak,
    maxStreak: Math.max(streak, stats.maxStreak || 0),
    lastDate: date
  });

  // 标记题包已提交
  await db.collection('practice_packs').doc(pack._id).update({
    data: {
      submitted: true,
      submittedAt: db.serverDate(),
      correctCount,
      total: records.length,
      accuracy: records.length ? correctCount / records.length : 0
    }
  });

  // ===== 升降级建议（弹窗）=====
  const suggestion = await buildLevelSuggestion(user, pack.stage, newStats);

  await db.collection('users').doc(user._id).update({
    data: {
      practiceStats: newStats,
      practiceStage: pack.stage
    }
  });

  return {
    packId,
    results: details,
    summary: {
      correct: correctCount,
      total: records.length,
      accuracy: records.length ? correctCount / records.length : 0,
      wrongCount: records.length - correctCount,
      streak
    },
    suggestion
  };
}

// 最近 N 个刷题日的正确率
async function recentDailyAccuracy(username, n) {
  const res = await db.collection('practice_packs')
    .where({ username, submitted: true })
    .orderBy('date', 'desc').limit(n * 2).get();
  const byDay = {};
  (res.data || []).forEach(p => {
    if (!byDay[p.date]) byDay[p.date] = { correct: 0, total: 0 };
    byDay[p.date].correct += p.correctCount || 0;
    byDay[p.date].total += p.total || 0;
  });
  return Object.keys(byDay).sort().reverse().slice(0, n).map(d => ({
    date: d,
    accuracy: byDay[d].total ? byDay[d].correct / byDay[d].total : 0,
    total: byDay[d].total
  }));
}

async function buildLevelSuggestion(user, stage, stats) {
  const totalQuestions = stats.totalQuestions || 0;
  const days = await recentDailyAccuracy(user.username, 3);
  const today = days[0];
  // 校准期：前 20 题
  if (totalQuestions < 20 && today && today.total >= 10) {
    if (today.accuracy >= 0.95 && stage < 5) {
      return { type: 'up', from: stage, to: stage + 1, reason: 'calibration', message: '你在当前阶段前 20 题表现非常出色，建议直接提升一档' };
    }
    if (today.accuracy <= 0.5 && stage > 1) {
      return { type: 'down', from: stage, to: stage - 1, reason: 'calibration', message: '当前阶段前 20 题正确率偏低，建议先降一档打好基础' };
    }
    return null;
  }
  // 常规：连续 3 个刷题日 ≥85% 建议升；连续 2 日 <50% 建议降
  if (days.length >= 3 && days[0].total >= 15 && days[1].total >= 15 && days[2].total >= 15) {
    if (days[0].accuracy >= 0.85 && days[1].accuracy >= 0.85 && days[2].accuracy >= 0.85 && stage < 5) {
      return { type: 'up', from: stage, to: stage + 1, reason: 'streak', message: '连续 3 天正确率超过 85%，可以挑战更高阶段' };
    }
  }
  if (days.length >= 2 && days[0].total >= 15 && days[1].total >= 15) {
    if (days[0].accuracy < 0.5 && days[1].accuracy < 0.5 && stage > 1) {
      return { type: 'down', from: stage, to: stage - 1, reason: 'struggle', message: '连续 2 天正确率低于 50%，建议降一档巩固基础' };
    }
  }
  return null;
}

// ===== 统计 / 错题本 =====
async function getStats(user) {
  const username = user.username;
  const stats = user.practiceStats || {};
  const placementDone = !!stats.placementDone;
  const elo = Number(stats.elo) || 1500;
  const targetP = targetPForStage(Number(user.practiceStage) || 3);
  const stage = user.practiceStage || null;
  const today = bjDate(new Date());
  const done = await getDoneSet(username);
  const mistakes = await getMistakes(username);
  let packsData = [];
  try {
    const packsRes = await db.collection('practice_packs')
      .where({ username, submitted: true }).orderBy('date', 'desc').limit(14).get();
    packsData = packsRes.data || [];
  } catch (e) { packsData = []; }
  const byDay = {};
  packsData.forEach(p => {
    if (!byDay[p.date]) byDay[p.date] = { correct: 0, total: 0, packs: 0 };
    byDay[p.date].correct += p.correctCount || 0;
    byDay[p.date].total += p.total || 0;
    byDay[p.date].packs += 1;
  });
  const todayStat = byDay[today] || { correct: 0, total: 0, packs: 0 };
  const remain = {};
  for (let s = 1; s <= 5; s++) {
    remain[s] = BY_STAGE_CHOICE[s].filter(q => !done.has(q) && !mistakes.some(m => m.qid === q)).length;
  }
  return {
    stage,
    elo,
    targetP,
    placementDone,
    today: { packs: todayStat.packs, questions: todayStat.total, correct: todayStat.correct,
      accuracy: todayStat.total ? todayStat.correct / todayStat.total : null },
    totalPacks: stats.totalPacks || 0,
    totalQuestions: stats.totalQuestions || 0,
    totalCorrect: stats.totalCorrect || 0,
    overallAccuracy: stats.totalQuestions ? stats.totalCorrect / stats.totalQuestions : null,
    streak: stats.streak || 0,
    maxStreak: stats.maxStreak || 0,
    lastDate: stats.lastDate || null,
    mistakeCount: mistakes.length,
    dueReviewCount: mistakes.filter(m => (m.nextReviewAt || 0) <= Date.now()).length,
    remainByStage: remain,
    recentDays: Object.keys(byDay).sort().reverse().slice(0, 7).map(d => ({
      date: d, accuracy: byDay[d].total ? byDay[d].correct / byDay[d].total : 0,
      questions: byDay[d].total, packs: byDay[d].packs
    }))
  };
}


/* ================= 薄弱考点诊断 =================
   数据来源：最近答题记录（准确率）+ 当前错题（数量/稳定度/到期）
   输出：得分最高的几个考点，附建议 */
async function diagnose(user) {
  const username = user.username;
  const now = Date.now();
  let records = [];
  try {
    const r = await db.collection('practice_records')
      .where({ username }).orderBy('createdAt', 'desc').limit(400).get();
    records = r.data || [];
  } catch (e) { records = []; }
  const mistakes = await getMistakes(username);

  const agg = {};
  function slot(key) {
    if (!agg[key]) agg[key] = { sub: key, attempts: 0, correct: 0, mistakes: 0, due: 0, S: [], lapses: 0 };
    return agg[key];
  }
  records.forEach(r => {
    const key = r.sub || '未分类';
    const a = slot(key);
    a.attempts++;
    if (r.correct) a.correct++;
    const t = r.createdAt && r.createdAt.getTime ? r.createdAt.getTime() : Number(r.createdAt || 0);
    if (t && (!a.lastSeen || t > a.lastSeen)) a.lastSeen = t;
  });
  mistakes.forEach(m => {
    const key = m.sub || '未分类';
    const a = slot(key);
    a.mistakes++;
    if ((m.nextReviewAt || 0) <= now) a.due++;
    a.lapses += Number(m.lapses || 0);
    if (m.S) a.S.push(Number(m.S));
  });

  const list = Object.values(agg).map(a => {
    const acc = a.attempts ? a.correct / a.attempts : null;
    const avgS = a.S.length ? a.S.reduce((x, y) => x + y, 0) / a.S.length : null;
    // 得分：准确率低 40 分 + 错题多 25 分 + 到期多 15 分 + 稳定度低 10 分 + 反复错 10 分
    let score = 0;
    if (acc !== null) score += 40 * (1 - acc);
    score += 25 * Math.min(a.mistakes, 5) / 5;
    score += 15 * Math.min(a.due, 5) / 5;
    if (avgS !== null) score += 10 * (1 - Math.min(avgS, 21) / 21);
    score += 10 * Math.min(a.lapses, 4) / 4;
    const recency = a.lastSeen ? Math.max(0, 1 - (now - a.lastSeen) / (14 * 86400000)) : 0;
    const mastery = Math.round(
      (acc === null ? 0 : acc * 50) +
      (avgS === null ? 0 : Math.min(avgS, 21) / 21 * 30) +
      recency * 20
    );
    const level = mastery >= 85 ? '掌握' : mastery >= 60 ? '熟练' : mastery >= 30 ? '熟悉' : '尝试';
    return {
      sub: a.sub,
      mastery, level,
      attempts: a.attempts,
      accuracy: acc === null ? null : Math.round(acc * 100),
      mistakes: a.mistakes,
      due: a.due,
      avgStability: avgS === null ? null : Math.round(avgS * 10) / 10,
      lapses: a.lapses,
      score: Math.round(score)
    };
  }).filter(x => x.mistakes > 0 || (x.attempts >= 3 && x.accuracy !== null && x.accuracy < 80))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return {
    totalRecords: records.length,
    totalMistakes: mistakes.length,
    dueTotal: mistakes.filter(m => (m.nextReviewAt || 0) <= now).length,
    weak: list
  };
}

async function getMistakeBook(user) {
  const mistakes = await getMistakes(user.username);
  const now = Date.now();
  return mistakes.map(m => {
    const q = QUESTIONS[m.qid];
    return {
      qid: m.qid,
      stage: m.stage,
      sub: m.sub,
      stem: q.stem,
      options: q.options || null,
      answer: q.answer,
      explanation: q.explanation || '',
      type: q.type,
      nextReviewAt: m.nextReviewAt,
      due: (m.nextReviewAt || 0) <= now,
      streak: m.streak || 0
    };
  }).sort((a, b) => (a.nextReviewAt || 0) - (b.nextReviewAt || 0));
}

// ===== 教师端 =====
async function resolveTeacherClass(auth, paramClass) {
  if (auth.role === 'admin' && paramClass) return paramClass;
  const me = await getUser(auth.username);
  const list = (me && Array.isArray(me.classes) && me.classes.length)
    ? me.classes.filter(Boolean)
    : ((me && me.className) ? [me.className] : []);
  if (paramClass) {
    const want = String(paramClass).trim();
    if (auth.role === 'admin' || list.indexOf(want) >= 0) return want;
    throw new Error('无权查看该班级');
  }
  return (auth.className) || (me && me.className) || (list[0] || '');
}

// 单个学生的刷题详情（教师端下钻用，带班级校验）
async function teacherStudentPractice(auth, target) {
  if (!target) throw new Error('缺少学生账号');
  const stuRes = await db.collection('users').where({ username: target }).limit(1).get();
  const stu = (stuRes.data || [])[0];
  if (!stu) throw new Error('学生不存在');
  if (auth.role !== 'admin') {
    const cls = await resolveTeacherClass(auth, '');
    if (stu.className !== cls) throw new Error('该学生不在你的班级');
  }

  const _ = db.command;
  // 最近 60 次提交（够算 7 天趋势）
  let packs = [];
  try {
    const pr = await db.collection('practice_packs')
      .where({ username: target, submitted: true })
      .orderBy('date', 'desc').limit(60).get();
    packs = pr.data || [];
  } catch (e) { /* 集合未建 */ }

  const today = bjDate(new Date());
  const todayPacks = packs.filter(p => p.date === today);
  const todayQ = todayPacks.reduce((a, p) => a + (p.total || 0), 0);
  const todayC = todayPacks.reduce((a, p) => a + (p.correctCount || 0), 0);

  // 最近 7 天
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = bjDate(new Date(Date.now() - i * 86400000));
    const ps = packs.filter(p => p.date === d);
    const q = ps.reduce((a, p) => a + (p.total || 0), 0);
    const c = ps.reduce((a, p) => a + (p.correctCount || 0), 0);
    last7.push({ date: d, questions: q, correct: c, accuracy: q ? Math.round(c / q * 100) : null });
  }

  const mistakes = await getMistakes(target);
  const subCount = {};
  mistakes.forEach(m => { const k = m.sub || '未分类'; subCount[k] = (subCount[k] || 0) + 1; });
  const topSubs = Object.keys(subCount).map(k => ({ sub: k, count: subCount[k] }))
    .sort((a, b) => b.count - a.count).slice(0, 5);

  const st = stu.practiceStats || {};
  const totalQ = st.totalQuestions || 0;
  const totalC = st.totalCorrect || 0;

  return {
    username: target,
    nickname: stu.nickname || target,
    stage: stu.practiceStage || 1,
    totalQuestions: totalQ,
    accuracy: totalQ ? Math.round(totalC / totalQ * 100) : null,
    streak: st.streak || 0,
    today: { packs: todayPacks.length, questions: todayQ, accuracy: todayQ ? Math.round(todayC / todayQ * 100) : null },
    last7: last7,
    mistakeCount: mistakes.length,
    dueCount: mistakes.filter(m => (m.nextReviewAt || 0) <= Date.now()).length,
    topSubs: topSubs
  };
}

async function teacherOverview(auth, className) {
  const cls = await resolveTeacherClass(auth, className);
  const usersRes = await db.collection('users').where({ role: 'student', className: cls }).limit(100).get();
  const students = usersRes.data || [];
  const today = bjDate(new Date());
  // v131 性能优化：一次批量查询今日提交包 + 错题数，替代 N+1 串行（92 次 await → 2 次）
  const _ = db.command;
  const usernames = students.map(u => u.username);
  const packsByUser = {};
  const mByUser = {};
  if (usernames.length) {
    try {
      const packsRes = await db.collection('practice_packs')
        .where({ username: _.in(usernames), submitted: true, date: today }).limit(5000).get();
      (packsRes.data || []).forEach(p => {
        if (!packsByUser[p.username]) packsByUser[p.username] = [];
        packsByUser[p.username].push(p);
      });
    } catch (e) { /* 集合未建 */ }
    try {
      const mRes = await db.collection('practice_mistakes')
        .where({ username: _.in(usernames) }).limit(5000).get();
      (mRes.data || []).forEach(m => { mByUser[m.username] = (mByUser[m.username] || 0) + 1; });
    } catch (e) { /* 集合未建 */ }
  }
  const rows = [];
  for (const u of students) {
    const st = u.practiceStats || {};
    const todayPacks = packsByUser[u.username] || [];
    const todayQ = todayPacks.reduce((s, p) => s + (p.total || 0), 0);
    const todayC = todayPacks.reduce((s, p) => s + (p.correctCount || 0), 0);
    rows.push({
      username: u.username,
      nickname: u.nickname || u.username,
      stage: u.practiceStage || null,
      todayPacks: todayPacks.length,
      todayQuestions: todayQ,
      todayAccuracy: todayQ ? todayC / todayQ : null,
      totalPacks: st.totalPacks || 0,
      totalQuestions: st.totalQuestions || 0,
      overallAccuracy: st.totalQuestions ? st.totalCorrect / st.totalQuestions : null,
      streak: st.streak || 0,
      mistakes: mByUser[u.username] || 0
    });
  }
  const active = rows.filter(r => r.todayPacks > 0);
  const stageDist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  rows.forEach(r => { if (r.stage) stageDist[r.stage]++; });
  return {
    className: cls,
    totalStudents: rows.length,
    todayActive: active.length,
    completionRate: rows.length ? active.length / rows.length : 0,
    avgTodayAccuracy: active.length ? active.reduce((s, r) => s + (r.todayAccuracy || 0), 0) / active.length : null,
    stageDist,
    students: rows.sort((a, b) => b.todayPacks - a.todayPacks)
  };
}

async function teacherSetStage(auth, target, stage) {
  const res = await db.collection('users').where({ username: target }).limit(1).get();
  if (!res.data || !res.data[0]) throw new Error('学生不存在');
  const u = res.data[0];
  const myClass = await resolveTeacherClass(auth, null);
  if (auth.role !== 'admin' && u.className !== myClass) throw new Error('只能调整本班学生');
  const st = Number(stage);
  if (![1, 2, 3, 4, 5].includes(st)) throw new Error('阶段必须是 1-5');
  const history = (u.practiceStats && u.practiceStats.stageHistory) || [];
  history.push({ from: u.practiceStage || null, to: st, by: 'teacher', at: new Date().toISOString() });
  await db.collection('users').doc(u._id).update({
    data: {
      practiceStage: st,
      practiceStats: Object.assign({}, u.practiceStats || {}, { stageHistory: history })
    }
  });
  return { ok: true, username: target, stage: st };
}

// ===== 主入口 =====
exports.main = async (event, context) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  let params = event;
  if (event.body) {
    try { params = typeof event.body === 'string' ? JSON.parse(event.body) : event.body; }
    catch (e) { params = {}; }
  }
  const action = params.action;

  // 预热：秒回，不查库、不建集合（用于前端烘热实例 / 定时保活）
  if (action === 'warmup') {
    return httpify({ success: true, code: 200, message: 'warm', data: { ts: Date.now() } }, event);
  }

  await ensureCollections();

  // 教师端
  if (action === 'teacherPracticeOverview' || action === 'teacherSetStage' || action === 'teacherStudentPractice') {
    let token = params.token || '';
    if (event.headers && (event.headers.Authorization || event.headers.authorization)) {
      token = String(event.headers.Authorization || event.headers.authorization).replace(/^Bearer\s+/i, '');
    }
    const auth = verifyToken(token);
    if (!auth || (auth.role !== 'teacher' && auth.role !== 'admin')) {
      return httpify({ success: false, code: 401, message: '登录状态失效' }, event);
    }
    try {
      if (action === 'teacherPracticeOverview') {
        const data = await teacherOverview(auth, params.className);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      if (action === 'teacherStudentPractice') {
        const data = await teacherStudentPractice(auth, params.target);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      const data = await teacherSetStage(auth, params.target, params.stage);
      return httpify({ success: true, code: 200, message: '已调整阶段', data }, event);
    } catch (e) {
      return httpify({ success: false, code: 500, message: e.message }, event);
    }
  }

  try {
    const username = params.username;
    if (!username) return httpify({ success: false, code: 400, message: '缺少用户名' }, event);
    // 学生端请求：JWT 校验（防止越权读取/篡改他人刷题数据）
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
    if (auth.username !== username) {
      return httpify({ success: false, code: 403, message: '无权访问该账号数据' }, event);
    }
    const user = await getUser(username);
    if (!user) return httpify({ success: false, code: 404, message: '用户不存在' }, event);

    switch (action) {
      case 'getPack': {
        let stage = Number(params.stage) || user.practiceStage || 1;
        if (![1, 2, 3, 4, 5].includes(stage)) stage = 1;
        const data = await buildPack(user, stage);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'submitPack': {
        const data = await submitPack(user, params.packId, params.answers);
        return httpify({ success: true, code: 200, message: '已提交', data }, event);
      }
      case 'placementNext': {
        const data = await placementNext(user, Array.isArray(params.answered) ? params.answered : []);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'placementFinish': {
        const data = await placementFinish(user, Array.isArray(params.answered) ? params.answered : []);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'autoPaper': {
        const data = await buildAutoPaper(user);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'diagnose': {
        const data = await diagnose(user);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'getStats': {
        const data = await getStats(user);
        return httpify({ success: true, code: 200, message: 'ok', data }, event);
      }
      case 'setStage': {
        const st = Number(params.stage);
        if (![1, 2, 3, 4, 5].includes(st)) return httpify({ success: false, code: 400, message: '阶段必须是 1-5' }, event);
        const history = (user.practiceStats && user.practiceStats.stageHistory) || [];
        history.push({ from: user.practiceStage || null, to: st, by: 'self', at: new Date().toISOString() });
        await db.collection('users').doc(user._id).update({
          data: {
            practiceStage: st,
            practiceStats: Object.assign({}, user.practiceStats || {}, { stageHistory: history })
          }
        });
        return httpify({ success: true, code: 200, message: '已选择阶段', data: { stage: st } }, event);
      }
      case 'reviewAnswers': {
        // 错题重练提交：答对推进间隔（连续 2 次移出错题本），答错重置
        const list = Array.isArray(params.answers) ? params.answers : [];
        let right = 0, wrong = 0;
        const rvEloMap = await getEloMap();
        let rvElo = getUserElo(user);
        const rvPairs = [];
        for (const item of list) {
          const qid = item && item.qid;
          if (!qid) continue;
          const q = QUESTIONS[qid] || {};
          const rowE = rvEloMap[qid];
          rvPairs.push({ qid, correct: !!item.correct, userElo: rvElo });
          rvElo = nextUserElo(rvElo, rowE ? Number(rowE.elo) : ELO_BASE, !!item.correct);
          if (item.correct) {
            await resolveMistakeRight(username, qid);
            right++;
          } else {
            await upsertMistakeWrong(username, qid, q.stage || user.practiceStage || 1, q.sub || '');
            wrong++;
          }
        }
        if (rvPairs.length){
          try {
            await db.collection('users').doc(user._id).update({
              data: { practiceStats: Object.assign({}, user.practiceStats || {}, { elo: rvElo }) }
            });
          } catch (e) {}
          await updateQuestionElo(rvPairs);
        }
        const now = Date.now();
        const remain = await getMistakes(username);
        return httpify({ success: true, code: 200, message: '已记录', data: {
          right: right, wrong: wrong,
          remaining: remain.length,
          dueCount: remain.filter(m => (m.nextReviewAt || 0) <= now).length
        } }, event);
      }
      case 'getMistakes': {
        const data = await getMistakeBook(user);
        return httpify({ success: true, code: 200, message: 'ok', data: data }, event);
      }
      default:
        return httpify({ success: false, code: 400, message: '未知操作: ' + action }, event);
    }
  } catch (err) {
    console.error('practice 错误:', err);
    return httpify({ success: false, code: 500, message: '操作失败：' + err.message }, event);
  }
};
