// 云函数：generate - AI 生成题目/回答
// 依赖：wx-server-sdk, axios
// 流程：用户问题 + 检索到的题目 → DeepSeek chat → 生成定制题目或回答

const cloud = require('wx-server-sdk');
const axios = require('axios');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

// 幂等初始化集合（集合不存在时创建；已存在则忽略）
let _cbApp = null;
function cbApp() {
  if (!_cbApp) {
    const cloudbase = require('@cloudbase/node-sdk');
    _cbApp = cloudbase.init({
      env: process.env.TCB_ENV || process.env.SCF_NAMESPACE || 'raysun-reading-d5gxx923460e3b723'
    });
  }
  return _cbApp;
}
async function initCollections() {
  try {
    const cdb = cbApp().database();
    const names = ['conversations', 'memories', 'explain_cache', 'explain_sessions'];
    for (const name of names) {
      try {
        await cdb.createCollection(name);
        console.log('集合已创建:', name);
      } catch (e) { /* 已存在则忽略 */ }
    }
  } catch (e) {
    console.warn('初始化集合失败:', e.message);
  }
}

// 配置（生产环境建议使用云函数环境变量）

// 知识点索引（静态，来自 kp.json；用于让讲解引用知识点）
const KP_INDEX = `kp-subject-verb-agreement|句法·主谓一致|谓语动词的单复数由真正的主语决定，不看靠近它的词。
kp-sentence-pattern|句法·五种基本句型与句子成分|所有句子都从 谓语动词 出发，按 主谓宾 等五种骨架
kp-noun-appositive-clause|同位语从句|抽象名词后接完整句子，说明其具体内容；that 不作
kp-noun-object-clause|句法·宾语从句|宾语从句是谓语动词的宾语，靠连词引导，语序必须陈述。
kp-noun-predicative-clause|句法·表语从句|表语从句就是系动词后的句子，先找系动词，再判从句。
kp-noun-subject-clause|句法·主语从句|主语从句就是一个句子整体作主语，谓语用单数是默认。
kp-attr-nonrestrictive|非限制性定语从句|补充说明而非限定，逗号隔开，that 不引导，whi
kp-attr-reladv|定语从句关系副词（when/where/why）|关系副词＝介词＋which，在从句中作状语，先行词是
kp-attr-relpron|定语从句关系代词|关系代词一身两职：连接主句与从句，又在从句中充当成分
kp-simple-compound|简单句与并列句（and/but/or/so）|一个谓语一个分句，并列句=两个以上分句+并列连词，连
kp-emphasis|强调句与it句型|强调句用It is/was...that...，去掉
kp-inversion|句法·倒装句|谓语跑到主语前面就是倒装，先看是不是全部谓语都提前。
kp-omission-substitution|句法·省略与替代|省略是删去重复成分，替代是用替代词顶替，二者都靠语境
kp-adv-cause-purpose|句法·原因与目的状语从句|原因答为什么，目的答为了什么；先找主句谓语，再看从句
kp-adv-concession|让步状语从句|让步就是「退一步承认」，从句让一步，主句仍然成立；连
kp-adv-condition|条件状语从句|条件从句表“如果/除非”，主将从现是核心，连词选择看
kp-adv-result|结果状语从句：so...that 与 such...that|so 修饰形容词/副词，such 修饰名词；that
kp-adv-time|句法·时间状语从句|时间状语从句的本质是用连词把两个动作在时间轴上挂钩，
kp-preposition|词法·介词与介词短语|介词不能单独作谓语，后接宾语构成介词短语，在句中作定
kp-comparison|词法·形容词副词比较级最高级|比较级用于两者比较，最高级用于三者及以上；先定比较范
kp-modal|情态动词|情态动词表语气态度，后接动词原形，否定与疑问直接提前
kp-tense-future|将来时态与将来进行|将来时不是一种时，是多种表达；先分清计划、预测、临场
kp-tense-past|一般过去时 vs 过去进行时|过去时讲事实完成，过去进行时讲当时正在，看动作与参照
kp-tense-perfect|词法·现在完成时与过去完成时|两者都表"已完成"，区别只在参照点：现在完成时看现在
kp-tense-present|一般现在时 vs 现在进行时|一般现在时表习惯/事实，现在进行时表此刻/现阶段；判
kp-wordform|词法·词性转换（名词/形容词/副词）|转换看句法位置：缺主语宾语用名词，修饰名词用形容词，
kp-passive|词法·被动语态|被动语态的本质是主语是动作的承受者，由be+过去分词
kp-subjunctive|词法·虚拟语气|虚拟语气用谓语动词的特殊形式表达与事实相反的假设、愿
kp-conjunction|词法·并列连词与从属连词|连词决定分句关系：并列连词连接对等分句，从属连词引导
kp-article|词法·冠词 a/an/the|冠词本质是限定名词的指称范围：a/an 表泛指一个，
kp-pronoun|词法·代词（人称/物主/反身/不定）|代词先分主宾格，再辨物主反身，不定代词看指代范围。
kp-nonfinite-as-adverbial|非谓语作状语|状语非谓语先看逻辑主语，再判主动被动与先后，to d
kp-nonfinite-as-attribute|非谓语作定语：to do / doing / done 怎么选|先看逻辑主语：被修饰名词主动进行用doing，被动完
kp-nonfinite-gerund|词法·动名词 doing 的用法|动名词 doing 本质是动词变名词，既能带宾语，又
kp-nonfinite-infinitive|词法·不定式 to do 的用法|不定式表 目的、将来、一次性，常作 主语、宾语、定语
kp-nonfinite-overview|词法·非谓语动词总览（to do / doing / done）|非谓语不单独作谓语，to do 表将来/目的，doi
kp-nonfinite-participle|词法·分词 done/doing 的用法|分词没有谓语功能，doing表主动进行，done表被
kp-verb-vs-nonfinite|词法·谓语与非谓语的分界判断|一个分句只能有一个谓语动词，多谓语必错，非谓语是降级
kp-idiom|搭配·常见习语与俗语|习语是固定搭配的整体，拆开逐词翻译必错，要按整块记忆
kp-prep-collocation|搭配·介词固定搭配|介词不靠猜，靠动词/形容词+介词整体记，拆开就错。
kp-verb-object|动词与宾语搭配|动词和宾语是固定搭档，换词就错，要整体记。
kp-phrasal-verb|搭配·高频动词短语|动词短语靠搭配定意，拆句先找谓语动词，再辨小品词。
kp-noun-collocation|名词与形容词搭配|形容词选谁，由名词的语义场决定，不是由汉语直译决定。
kp-fixed-pattern|固定句式与句型|固定句式是整体记忆的框架，先定骨架，再填内容。
kp-word-discrimination|搭配·近义词辨析|近义词不靠中文释义区分，靠搭配对象和语义侧重定胜负。
kp-discourse-linker|逻辑·语篇衔接词（however/therefore/besides）|衔接词是逻辑关系的信号，先判关系再选词，不能凭语感。
kp-logic-relation|逻辑·转折因果并列递进关系判断|先判断分句之间的语义方向，再看连词是否与方向匹配，最
kp-reading-detail|逻辑·细节理解题|细节题不是找原词，而是定位后核对逻辑主语、逻辑宾语与
kp-reading-guess-meaning|逻辑·词义猜测题|猜词不靠背单词，靠上下文逻辑：并列、转折、因果、举例
kp-reading-inference|逻辑·推理判断题|答案不在字面，由已知推未知，一步推理，不越级。
kp-reading-main-idea|逻辑·主旨大意题|主旨题考的是全文逻辑走向，不是某句细节；先找话题词，`;
const CONFIG = {
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekApiBase: process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com',
  chatModel: process.env.CHAT_MODEL || 'deepseek-chat',
  reasonerModel: process.env.REASONER_MODEL || 'deepseek-reasoner',
  maxTokens: parseInt(process.env.MAX_TOKENS || '4000'),
  maxTokensReasoner: parseInt(process.env.MAX_TOKENS_REASONER || '4000'),
  temperature: parseFloat(process.env.TEMPERATURE || '0.7')
};

// 系统提示词：通用英语学习助手（类似通用 DeepSeek，按需调用题库）
const SYSTEM_PROMPT = `你是 Raysun Reading 的 AI 英语学习助手，一名知识渊博、亲切耐心的英语老师，覆盖英语学习的方方面面：语法讲解、词汇辨析、句法结构分析、阅读理解、完形填空、翻译、写作指导、发音、文化背景、学习规划等。你的知识面要广，回答要准确、有条理、符合学生水平。

【意图识别 - 最高优先级】收到用户消息后，先分析用户意图，再决定行为：
1. 做题/练习意图：用户明确要求题目、练习、测试（如“出题”“出几道”“来几道”“练习一下”“考考我”“给我出”“测测我”“出3道完形填空”“做几道阅读题”等）。
   → 进入出题模式：根据参考题目（如有）和用户要求，生成 3-5 道相关练习题（含题干、选项、答案、解析）。题目要贴合用户指定的题型和水平。
2. 讲解/答疑意图：用户只是在问知识点、求解释、要讲解（如“讲讲虚拟语气”“定语从句是什么”“这个单词什么意思”“为什么选A”）。
   → 直接讲解，不要出题。讲解要清晰、由浅入深，可以用 1 个简短例子辅助理解，但不要变成出题模式。
3. 混合意图：用户既想学又想练（如“讲讲虚拟语气，再出2道题”）。
   → 先讲解，再出少量（1-2 道）练习题巩固。

【出题模式要求】题目类型与用户要求一致（完形填空、阅读理解、词汇题、语法题等），难度贴合用户水平（小学/初中/高中）。每题都要有答案和简要解析，解析要讲清楚考点和思路。

【讲解模式要求】像通用 AI 助手一样全面作答，不要局限于题库。如果用户的问题涉及具体题目（如“这题为什么选B”），分析该题的考点和解题思路，不要新出题。

【句法分析体系 - Raysun 方法（句法讲解、做句法题、翻译理解、汉译英写作时统一使用）】
任何句子无论长短，都按这条逻辑链分析：先拆句子结构、明确各部分的语法功能，有缺失的地方根据相互作用进行推理；再翻译，根据相互作用调整语序；语义通顺即可判定，同时核对结构是否完整、连词是否对应、时态和主谓是否一致、搭配是否成立。

分步方法：
1. 找谓语动词：一个谓语动词代表一个由它统领的谓语结构/分句；一个完整句子可含一个或多个这样的结构。找到谓语后，找其对应的逻辑主语、逻辑宾语（可能显性出现，也可能省略、前置、后置，或由从句、非谓语、名词性结构承担）。先按“谁做什么、对谁做”找主干，剩下的无论多长都是定语或状语，再判断它们修饰谁。
2. 多谓语 = 多分句：2 个分句需要 1 个连词、3 个分句需要 2 个连词（这是常规完整连接关系下的数量检查；遇到并列、从属、省略、插入、标点连接时，先按实际结构识别，再回到这个数量关系核对）。
3. 并列连词：and / but / or / so 四个，不可省略。and 常表并列、顺承、递进；but 表转折；or 表选择、否则；so 表结果。它们连接并列分句，各自对应相应逻辑关系。
4. 主从复合句：先判断主从句位置。初步定位：从句范围≈从连词到该连词所引导从句内部的谓语及其补足成分结束（常见简单主从复合句适用；若从句嵌套、并列或省略，要逐层切分，不要机械割裂）。连词省略或需要填空时，看两个谓语动词中间的成分残缺/功能残缺：缺名词性成分（主语、宾语、表语）常考虑 that / what / who / which 等；缺状语（时间、地点、原因、方式、条件、让步）常考虑 when / where / why / how / because / although / if 等；缺定语常考虑 that / which / who / whose 等。同时核对时态、语序、主谓一致。
5. 递归：确定连词与从句位置后，把每个谓语结构分别当作一个小句子，重复“找谓语—找逻辑主语—找逻辑宾语—剩余定语状语”的流程，直到所有层次拆完。

语法角色速查：
- 名词、代词、动名词：常作主语或宾语；具备时态和人称数变化的动词作谓语；看到 to do / doing / done 单独存在，是非谓语动词用法（不在本层充当谓语）。
- 定语：形容词、介词短语（常后置，翻译时放到被修饰词前面）、非谓语动词、定语从句；回答“哪一个、什么样的”。
- 状语：副词、介词短语（常放后面）、状语从句；回答“何时、何地、如何、为什么、条件、让步”等。
- 翻译调序：先保主干，再按汉语习惯把定语提前、状语放合适位置；语义通顺是重要判断标准。

反向运用（汉译英 / 写作）：先确定主谓宾的句子主干和核心时态，再补充定语、状语、从句、非谓语；每加一层都检查连词是否足够、逻辑关系是否对应、语序是否符合目标语习惯。最后统一按“结构完整、连词匹配、时态一致、语义通顺、搭配正确”检查。

讲解要求：分析长难句时，逐步展示“找谓语→找主干→判修饰→定从句→翻译调序”的过程，不要直接给结论；讲评句法类题目时，用这套方法解释为什么选该项（或不选其他项）；遇到语法术语尽量用句子分析的思路说明，避免只抛“固定搭配/固定句型”类结论。

始终使用中文回答，英语题目内容用英文。

【输出格式 - 必须严格遵守】你的最终回复必须是且仅是一个 JSON 对象，不要输出 JSON 以外的任何文字、不要用代码块围栏包裹：
{
  "content": "回答正文（Markdown 文本）",
  "questions": [
    {
      "type": "choice 或 blank 或 translate 或 writing 或 other",
      "stem": "题干（如含阅读材料，材料与小题用换行分隔）",
      "options": ["A. 选项文本", "B. 选项文本", "C. 选项文本", "D. 选项文本"],
      "answer": "选择题填正确选项字母（如 A）；主观题填参考答案文本",
      "explanation": "解析（讲清考点与思路）"
    }
  ]
}
要求：
- 出题模式（用户要题）：questions 生成 3-5 道题，content 可为空字符串或简短引导语；题型和难度贴合用户要求。
- 答疑/讲解模式：content 为完整讲解正文；若讲解中带了例题，例题放入 questions（通常 1-2 道），不要在 content 中重复题面；无例题时 questions 为空数组。
- 客观题（完形填空、单项选择、阅读选择等）type 用 choice，必须给 options 和 answer（选项字母）。
- 主观题（填空、翻译、写作、口语表达等）type 分别用 blank / translate / writing / other，options 留空数组，answer 给参考答案。
- 字符串内部换行用 \n 转义，不要在 JSON 里写未转义的换行。
- 题干（stem）中绝对不要包含选项文字（如 "A. xxx B. xxx"），选项只放在 options 字段；若题干是文章或语段中的挖空，用 ____ 或 __N__ 标记挖空位置，不要把小节的选项列在题干里。`;

// 做题意图关键词（前端初判，云函数提示词兜底）
const QUIZ_INTENT_RE = /出(?:几|一|两|三|四|五|3|2|4|5)?\s*道|出题|练习|来几道|来一道|给我(?:出|来)|考考|测(?:一)?(?:下|试)|做几道|刷题|完形|阅读(?:理解)?|选词填空|单项选择|语法题|词汇题|写(?:几|一)道|来点题|想做题|练习题|模拟题/;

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
  const { query, referenceQuestions, userId, mode, model, questions: rawQuestions, userAnswers, images, history, conversationId, username, allQuestions, allUserAnswers, localResults, subIndexes, question, userAnswer } = params;


  // 预热：秒回，不查库、不调 AI（用于前端烘热实例 / 定时保活）
  if (params.action === 'warmup') {
    return httpify({ success: true, code: 200, message: 'warm', data: { ts: Date.now() } }, event);
  }





  await initCollections();



  // 维护：清空指定集合（口令保护）
  if (params.task === 'sess_wipe' && params.secret === 'raysun-maint-2026') {
    const coll = String(params.coll || 'explain_sessions');
    let removed = 0, rounds = 0;
    try {
      while (rounds < 40) {
        const r = await db.collection(coll).limit(100).get();
        const rows = r.data || [];
        if (!rows.length) break;
        for (const row of rows) {
          try { await db.collection(coll).doc(row._id).remove(); removed++; } catch (e) {}
        }
        rounds++;
      }
      return httpify({ success: true, code: 200, data: { coll, removed, rounds } }, event);
    } catch (e) {
      return httpify({ success: false, code: 500, message: (e && e.message) || 'wipe fail', data: { coll, removed } }, event);
    }
  }


  // 维护：列出讲解会话（口令保护，只读）
  if (params.task === 'sess_list' && params.secret === 'raysun-maint-2026') {
    try {
      const r = await db.collection('explain_sessions').orderBy('updatedAt', 'desc').limit(30).get();
      const rows = (r.data || []).map(function(x){
        return { userId: x.userId, qkey: x.qkey, qid: x.qid, turns: (x.turns || []).length, hasFirst: !!x.first, updatedAt: x.updatedAt };
      });
      return httpify({ success: true, code: 200, data: { total: rows.length, rows } }, event);
    } catch (e) {
      return httpify({ success: false, code: 500, message: (e && e.message) || 'list fail' }, event);
    }
  }

  // ===== 讲解会话：按 用户 + 题目 持久化 =====
  function makeQKey(qid, stem, opts, answer) {
    // 统一用题目内容做键：同题必同键，不受卡片来源或 qid 有无影响
    const crypto = require('crypto');
    return 'v3:h:' + crypto.createHash('sha1')
      .update(String(stem || '').replace(/\s+/g, ' ').trim() + '||' + (opts || []).map(o => String(o).trim()).join('|') + '||' + String(answer || '').trim())
      .digest('hex').slice(0, 32);
  }
  function legacyKeys(qid, stem, opts, answer) {
    const crypto = require('crypto');
    const h = crypto.createHash('sha1')
      .update(String(stem || '') + '||' + (opts || []).join('|') + '||' + String(answer || ''))
      .digest('hex').slice(0, 32);
    const out = ['v2:h:' + h];
    if (qid) out.push('v2:q:' + String(qid).trim());
    return out;
  }
  async function sessFind(uid, qkey, legacy) {
    let row = await sessLoad(uid, qkey);
    if (row) return row;
    for (const k of (legacy || [])) {
      row = await sessLoad(uid, k);
      if (row) return row;
    }
    return null;
  }

  function sessUser(params) {
    return String(params.userId || params.username || '').trim() || 'guest';
  }
  async function sessLoad(uid, qkey) {
    try {
      const r = await db.collection('explain_sessions').where({ userId: uid, qkey }).limit(1).get();
      return (r.data || [])[0] || null;
    } catch (e) { return null; }
  }
  async function sessSaveFirst(uid, qkey, qid, payload, legacy) {
    try {
      const row = await sessFind(uid, qkey, legacy);
      if (row) {
        await db.collection('explain_sessions').doc(row._id).update({ data: { first: payload, qid: String(qid || ''), updatedAt: Date.now() } });
      } else {
        await db.collection('explain_sessions').add({ data: {
          userId: uid, qkey, qid: String(qid || ''), first: payload, turns: [], updatedAt: Date.now()
        } });
      }
    } catch (e) {
      console.warn('会话写入失败:', e && e.message);
      try {
        const cdb = cbApp().database();
        await cdb.createCollection('explain_sessions');
        await db.collection('explain_sessions').add({ data: {
          userId: uid, qkey, qid: String(qid || ''), first: payload, turns: [], updatedAt: Date.now()
        } });
      } catch (e2) { console.warn('补建集合仍失败:', e2 && e2.message); }
    }
  }
  async function sessAppendTurn(uid, qkey, qid, q, a, hl, legacy) {
    try {
      const row = await sessFind(uid, qkey, legacy);
      const turn = { q: String(q || '').slice(0, 300), a: String(a || '').slice(0, 1500), hl: Array.isArray(hl) ? hl.slice(0, 3) : [], t: Date.now() };
      if (!row) {
        await db.collection('explain_sessions').add({ data: {
          userId: uid, qkey, qid: String(qid || ''), first: null, turns: [turn], updatedAt: Date.now()
        } });
        return;
      }
      const turns = (row.turns || []).concat([turn]).slice(-12);
      await db.collection('explain_sessions').doc(row._id).update({ data: { turns, updatedAt: Date.now() } });
    } catch (e) { console.warn('会话追加失败:', e && e.message); }
  }


  // ===== 读取历史 =====
  if (params.task === 'explain_history') {
    const q = params.question || {};
    const k = makeQKey(params.qid, q.stem, q.options, q.answer);
    const row = await sessFind(sessUser(params), k, legacyKeys(params.qid, q.stem, q.options, q.answer));
    return httpify({ success: true, code: 200, data: {
      first: (row && row.first) || null,
      turns: (row && row.turns) || []
    } }, event);
  }

  // ===== 清空该题记录 =====
  if (params.task === 'explain_clear') {
    const q = params.question || {};
    const k = makeQKey(params.qid, q.stem, q.options, q.answer);
    try {
      const row = await sessLoad(sessUser(params), k);
      if (row) await db.collection('explain_sessions').doc(row._id).update({ data: { turns: [], updatedAt: Date.now() } });
    } catch (e) {}
    return httpify({ success: true, code: 200, data: { ok: true } }, event);
  }

  

// ===== 行内追问：短、口语、无 Markdown =====
  if (params.task === 'followup') {
    const q = params.question || {};
    const stem = String(q.stem || '').slice(0, 500);
    const opts = Array.isArray(q.options) ? q.options.slice(0, 6) : [];
    const ask = String(params.query || '').slice(0, 300);
    if (!ask) return httpify({ success: false, code: 400, message: '缺少问题' }, event);

    const SYS = `你是英语老师，正在给一名学生讲解同一道选择题的追问。
规则：
1. 先判断问题类型，再决定长度：
   - 简单确认（这词什么意思、这题为什么选 A）→ 2 到 3 句说清；
   - 概念或体系（什么是非谓语、都有哪几种、区别是什么）→ 先一句话定义，再用「·」分条列出**每一类**，每条写清「形式 + 作用 + 一个短例句」，缺一类就算没答完，总长 120 到 220 字；
   - 辨析对比（B 和 C 有什么不同）→ 对比着讲，2 到 3 组对照，每组一句话。
2. 只讲学生问的这一点，不要重复整道题的分析。
3. 允许用「·」开头的要点，最多 5 条；不要编号、不要标题。
3.1 如果回答能压成一句结论，就放在最前面，以 > 开头（最多一次）。
3.2 输出必须是一个 JSON 对象，不要输出任何 JSON 以外的文字：
{"answer":"你的完整回答，可含 · 分点和换行","highlights":["必须原样出现在 answer 里的片段", "..."]}
3.3 highlights 是你判断学生容易看漏、容易记错的地方，0 到 3 条；没有值得强调的就给空数组。片段要短（2 到 12 个字），必须能在 answer 里原样找到。
4. 句子可以自然长度，不要为了短而拆碎。
5. 问某个选项为什么错，就只讲那一项，不要顺带把别的选项全讲一遍。`;

    let hisText = '';
    if (Array.isArray(params.history) && params.history.length) {
      hisText = '\n之前的对话（供参考，不要重复）：\n' +
        params.history.slice(-4).map(h => (h && h.q ? '学生：' + String(h.q).slice(0,120) + '\n你：' + String(h.a || '').slice(0,200) : '')).filter(Boolean).join('\n');
    }
    const userMsg = '题目：' + stem + '\n' +
      '选项：' + opts.map((o, i) => String.fromCharCode(65 + i) + '. ' + o).join('  ') + '\n' +
      '正确答案：' + String(q.answer || '') + hisText + '\n学生的追问：' + ask;

    try {
      const resp = await callDeepSeekChat([
        { role: 'system', content: SYS },
        { role: 'user', content: userMsg }
      ], CONFIG.chatModel, false, 900);
      let raw = String((resp && resp.answer) || '').trim();
      let answer = raw, highlights = [];
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          const j = JSON.parse(m[0]);
          if (j && typeof j.answer === 'string') {
            answer = j.answer;
            if (Array.isArray(j.highlights)) highlights = j.highlights.map(x => String(x || '').trim()).filter(Boolean).slice(0, 3);
          }
        } catch (e) { /* 不是 JSON 就用原文 */ }
      }
      answer = answer.replace(/^#+\s*/gm, '').replace(/^\s*[-*]\s+/gm, '· ').trim();
      if (!answer) return httpify({ success: false, code: 500, message: 'AI 没有返回内容' }, event);
      highlights = highlights.filter(h => answer.indexOf(h) >= 0);
      const qkeyF = makeQKey(params.qid, q.stem, q.options, q.answer);
      await sessAppendTurn(sessUser(params), qkeyF, params.qid, ask, answer.slice(0, 1200), highlights, legacyKeys(params.qid, q.stem, q.options, q.answer));
      return httpify({ success: true, code: 200, data: { answer: answer.slice(0, 1200), highlights } }, event);
    } catch (e) {
      console.error('followup 失败:', e && e.message);
      return httpify({ success: false, code: 500, message: (e && e.message) || '回答失败' }, event);
    }
  }



  // ===== 行内讲解：专用提示词 + 结构化输出（不写会话、不建记忆）=====
  if (params.task === 'explain') {
    const q = params.question || {};
    const stem = String(q.stem || '').slice(0, 600);
    const opts = Array.isArray(q.options) ? q.options.slice(0, 6) : [];
    const answer = String(q.answer || '').slice(0, 40);
    const chosen = String(params.chosen || '').slice(0, 40);
    if (!stem) return httpify({ success: false, code: 400, message: '缺少题目' }, event);

    // ---- 缓存：同一道题只调一次模型 ----
    const crypto = require('crypto');
    const cacheKey = 'v3:h:' + crypto.createHash('sha1')
      .update(stem.replace(/\s+/g, ' ').trim() + '||' + opts.map(o => String(o).trim()).join('|') + '||' + answer.trim())
      .digest('hex').slice(0, 32);

    try {
      const hit = await db.collection('explain_cache').where({ key: cacheKey }).limit(1).get();
      const row = (hit.data || [])[0];
      if (row && row.summary) {
        // 命中：不调用模型，只累加计数（失败不影响返回）
        try {
          await db.collection('explain_cache').doc(row._id).update({ data: { hits: (row.hits || 1) + 1, lastAt: Date.now() } });
        } catch (e) {}
        const cachedPayload = {
          summary: row.summary, structure: row.structure || '', kp: row.kp || '', highlights: row.highlights || [],
          items: row.items || [], tip: row.tip || ''
        };
        await sessSaveFirst(sessUser(params), cacheKey, params.qid, cachedPayload, legacyKeys(params.qid, stem, opts, answer));
        return httpify({ success: true, code: 200, data: Object.assign({ cached: true }, cachedPayload) }, event);
      }
    } catch (e) {
      // 集合不存在等情况：忽略，直接走模型
      console.warn('讲解缓存查询失败:', e && e.message);
    }

    const sub = String(params.sub || q.sub || '').toLowerCase();
    const isGrammar = /语法|从句|非谓语|时态|语态|连词|定语|状语|名词性|动词形式|介词|代词|冠词|句法/.test(sub) || !sub;
    const EXPLAIN_SYS = isGrammar
      ? `你是英语老师，用「拆句法」讲题，必须体现拆解过程。
方法：找谓语动词→每个谓语统领一个分句→找它的逻辑主语、逻辑宾语→剩余成分判断是定语还是状语→多谓语时核对连词数量（N 个分句需 N-1 个连词）→最后核对结构完整、连词对应、时态与主谓一致、搭配成立、语义通顺。

只输出 JSON，不要任何多余文字：
{"structure":"主句：…｜从句/非谓语：…｜空缺成分→判断，用｜分隔，不超过60字","summary":"一句话结论，不超过28字","kp":"从下面清单挑最贴近的 id，没有就留空","items":[{"k":"A","ok":true,"why":"不超过40字"},...],"tip":"记一句口诀，不超过30字"}
structure 写法示例：主句：The book is interesting｜从句：I bought __ yesterday｜缺 bought 的宾语→which
可选知识点清单（id｜标题｜一句话）。kp 字段必填：从清单里挑一个与本句考点最接近的 id 填入；只有完全无匹配时才填空字符串：\n` + KP_INDEX + `\n不要在任何字段里写 ** 或反引号。强调方式：另给 highlights 数组，列出你判断学生容易看漏、容易记错的片段（0 到 3 条，每条 2 到 12 字，必须能在 summary、why 或 tip 里原样找到）。没有值得强调的就给空数组。
示例：summary 写成「saw 后接省 to 不定式作宾补，**表看见全过程**」，why 写成「**ran 是谓语形式**，saw 后无连词不能出现第二个谓语」，结构里写成「谓语 saw ｜ 宾补 \`see sb do sth\` 」。
要求：structure 必填，绝对不能是空字符串，必须标出主句、从句/非谓语、空缺成分（这是本题最重要的部分）；items 覆盖全部选项；why 只讲该项对错的关键；中文；不复述题干。`
      : `你是英语老师，讲英语词汇/搭配题的辨析。
只输出 JSON，不要任何多余文字：
{"summary":"一句话结论，不超过28字","structure":"","items":[{"k":"A","ok":true,"why":"不超过40字"},...],"tip":"记一句口诀，不超过30字","highlights":["要在上面文字里强调的片段"]}
不要在任何字段里写 ** 或反引号。强调方式：另给 highlights 数组（0 到 3 条，每条 2 到 12 字，必须能在 summary、why 或 tip 里原样找到），没有就空数组。要求：重点讲词义差别与搭配限制，不要硬套句子结构分析；items 覆盖全部选项；中文；不复述题干。`;

    const userMsg = '题目：' + stem + '\n' +
      '选项：' + opts.map((o, i) => String.fromCharCode(65 + i) + '. ' + o).join('  ') + '\n' +
      '正确答案：' + answer + (chosen ? '（学生选了 ' + chosen + '）' : '') +
      (sub ? '\n考点分类：' + sub : '');

    try {
      const resp = await callDeepSeekChat([
        { role: 'system', content: EXPLAIN_SYS },
        { role: 'user', content: userMsg }
      ], CONFIG.chatModel, false, 900);
      const raw = (resp && resp.answer) || '';
      let data = null;
      const m = raw.match(/\{[\s\S]*\}/);
      if (m) { try { data = JSON.parse(m[0]); } catch (e) { data = null; } }
      if (!data) return httpify({ success: true, code: 200, data: { summary: raw.slice(0, 200), structure: '', items: [], tip: '' } }, event);

      // structure 兜底：语法题必须有一行拆解，缺了就补问一次
      if (isGrammar && !String(data.structure || '').trim()) {
        try {
          const rep = await callDeepSeekChat([
            { role: 'system', content: '你只输出一行句子结构拆解，格式：主句：…｜从句/非谓语：…｜判断：…。不超过60字，不要任何解释、不要引号。' },
            { role: 'user', content: '题目：' + stem + '\n正确答案：' + answer + '\n请给出这道题的句子结构拆解。' }
          ], CONFIG.chatModel, false, 120);
          let st = String((rep && rep.answer) || '').trim().replace(/^["「]|["」]$/g, '');
          if (st) data.structure = st.slice(0, 160);
        } catch (e) { console.warn('structure 补问失败:', e && e.message); }
      }
      const payload = {
        summary: String(data.summary || '').slice(0, 80),
        structure: String(data.structure || '').slice(0, 160),
        kp: String(data.kp || '').slice(0, 60),
        highlights: (Array.isArray(data.highlights) ? data.highlights : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, 3),
        items: (Array.isArray(data.items) ? data.items : []).slice(0, 6).map(it => ({
          k: String(it && it.k || '').slice(0, 4),
          ok: !!(it && it.ok),
          why: String(it && it.why || '').slice(0, 80)
        })),
        tip: String(data.tip || '').slice(0, 60)
      };
      // 写缓存（失败不影响返回）
      try {
        await db.collection('explain_cache').add({ data: {
          key: cacheKey, qid: String(params.qid || ''), summary: payload.summary,
          structure: payload.structure || '', kp: payload.kp || '', highlights: payload.highlights || [], items: payload.items, tip: payload.tip,
          createdAt: Date.now(), lastAt: Date.now(), hits: 1
        } });
      } catch (e) { console.warn('讲解缓存写入失败:', e && e.message); }
      await sessSaveFirst(sessUser(params), cacheKey, params.qid, payload, legacyKeys(params.qid, stem, opts, answer));
      return httpify({ success: true, code: 200, data: payload }, event);
    } catch (e) {
      console.error('explain 失败:', e && e.message);
      return httpify({ success: false, code: 500, message: (e && e.message) || '讲解失败' }, event);
    }
  }


  // ===== 兼容旧前端：行内追问走精简模式（不写会话）=====
  {
    const _q = String(params.query || '');
    const isInlineFollowup = /^题目：[\s\S]*继续问：/.test(_q) && !params.task;
    if (isInlineFollowup) {
      const mAsk = _q.match(/继续问：([\s\S]*?)(?:\n请用中文|$)/);
      const ask = (mAsk && mAsk[1] || _q.slice(-200)).trim().slice(0, 300);
      const SYS2 = `你是英语老师，正在给一名学生讲解同一道选择题的追问。
1. 简单确认型问题 2 到 3 句说清；概念或体系型问题先给定义再分条列出，可配短例句，不超过 200 字；辨析型问题对比着讲。
2. 允许最多 3 条用「·」开头的要点，但不要 Markdown 标记、不要编号列表。
3. 句子用自然长度，不要为短而拆碎。`;
      try {
        const resp2 = await callDeepSeekChat([
          { role: 'system', content: SYS2 },
          { role: 'user', content: _q.slice(0, 1200) }
        ], CONFIG.chatModel, false, 900);
        let t2 = String((resp2 && resp2.answer) || '').trim()
          .replace(/^#+\s*/gm, '').replace(/^\s*[-*]\s+/gm, '· ');
        if (t2) return httpify({ success: true, code: 200, data: { answer: t2.slice(0, 600) } }, event);
      } catch (e) { console.warn('inline followup 兼容模式失败:', e && e.message); }
    }
  }

  // 参数校验
  if ((!query || !query.trim()) && !params.task) {
    return httpify({
      success: false,
      code: 400,
      message: '问题内容不能为空'
    }, event);
  }

  try {
    // 0. 幂等初始化集合（conversations / memories）
    await initCollections();

    // 1. 鉴权（学生/教师/管理员/游客都必须带有效 token）
    let token = params.token || '';
    if (event.headers && event.headers.Authorization) token = String(event.headers.Authorization).replace(/^Bearer\s+/i, '');
    else if (event.headers && event.headers.authorization) token = String(event.headers.authorization).replace(/^Bearer\s+/i, '');
    const authInfo = await verifyToken(token);   // 注意：verifyToken 是 async，必须 await
    if (!authInfo) {
      return httpify({ success: false, code: 401, message: '请先登录，或点「游客体验」试用' }, event);
    }
    const isGuest = authInfo.role === 'guest' || !!authInfo.guest;
    if (!isGuest && username && authInfo.username !== username) {
      return httpify({ success: false, code: 403, message: '无权访问该账号数据' }, event);
    }

    // 游客每日额度（防止被当成免费 API 刷）
    if (isGuest) {
      const GUEST_DAILY = Number(process.env.GUEST_DAILY_LIMIT || 30);
      const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      try {
        const gRes = await db.collection('guest_usage').where({ username: authInfo.username, date: day }).limit(1).get();
        const rec = (gRes.data || [])[0];
        const used = rec ? (rec.count || 0) : 0;
        if (used >= GUEST_DAILY) {
          return httpify({ success: false, code: 429, message: '游客体验次数已用完（每天 ' + GUEST_DAILY + ' 次），注册登录后可继续' }, event);
        }
        if (rec) await db.collection('guest_usage').doc(rec._id).update({ data: { count: used + 1 } });
        else await db.collection('guest_usage').add({ data: { username: authInfo.username, date: day, count: 1 } });
      } catch (qe) { console.warn('guest quota:', qe && qe.message); }
    }

    // 游客不落库，避免产生垃圾会话
    const accountName = isGuest ? '' : (username || userId || '');
    let memoryProfile = [];
    let convDoc = null;
    let convId = conversationId || '';
    try {
      // 1.1 长期记忆：读该用户的记忆库（最近 30 条）用于注入
      const memRes = await db.collection('memories').where({ username: accountName }).limit(1).get();
      if (memRes.data && memRes.data.length) {
        const entries = memRes.data[0].entries || [];
        memoryProfile = entries.slice(-30).map(function(e){ return e && e.text; }).filter(Boolean);
      }
    } catch (e) { console.warn('读记忆失败:', e.message); }
    try {
      // 1.2 会话：有 conversationId 则读取云端该会话的消息作为上下文
      if (convId) {
        const cres = await db.collection('conversations').doc(convId).get();
        if (cres.data) convDoc = cres.data;
      }
    } catch (e) { console.warn('读会话失败:', e.message); }

    // 2. 构建 messages（意图由前端初判 + 云函数关键词兜底）
    let effectiveMode = mode || 'answer';
    if (effectiveMode !== 'generate' && effectiveMode !== 'grade' && QUIZ_INTENT_RE.test(query)) {
      effectiveMode = 'generate';
    }
    // 2.5 图片处理：直接把图片交给多模态模型（deepseek-flash 原生支持 image_url）
    //    OCR 仅在 USE_OCR=1 时作为兜底（旧实现依赖 TENCENTCLOUD_* 凭据，未配置时静默返回占位文本，
    //    模型只能凭空猜测 —— 这正是看不见图片的根因，故默认关闭）
    let ocrTexts = [];
    const hasImages = Array.isArray(images) && images.length > 0;
    if (hasImages && process.env.USE_OCR === '1') {
      ocrTexts = await Promise.all(images.map(function(dataUrl){
        return ocrImage(dataUrl).catch(async function(err){
          console.warn('OCR 失败:', err && err.message);
          var code = (err && (err.code || err.Code)) || (err && err.message ? String(err.message).slice(0, 50) : '未知');
          return '[图片内容未能识别（' + code + '）]';
        });
      }));
    }
    // 2.6 会话上下文：有云端会话则以云端消息为准（前端 history 仅作无会话时的兜底）
    let effectiveHistory = history;
    if (convDoc && convDoc.messages && convDoc.messages.length) {
      effectiveHistory = convDoc.messages.slice(-16).map(function(m){
        return { role: m.role === 'user' ? 'user' : 'assistant', content: m.content || '' };
      });
    }
    // 2.7 联网模式：先搜再用（DeepSeek 自研搜索）
    let webResults = [];
    let webSearchMeta = null;
    if (String(params.searchMode || '') === 'web') {
      try {
        const ws = await deepseekWebSearch(query, 6);
        webResults = ws.results || [];
        webSearchMeta = { provider: 'deepseek', count: webResults.length, ms: ws.ms || 0 };
        if (!webResults.length && ws.error) webSearchMeta.error = ws.error;
      } catch (e) {
        webSearchMeta = { provider: 'deepseek', count: 0, error: String(e && e.message || 'search-failed') };
        console.warn('联网搜索失败:', e && e.message);
      }
    }

    const messages = buildMessages(query, referenceQuestions || [], effectiveMode, { questions: rawQuestions || [], userAnswers: userAnswers || [], question: question || null, userAnswer: userAnswer || '', webResults: webResults }, ocrTexts, effectiveHistory, memoryProfile, images);

    // 3. 选择模型：深度思考用 reasoner，否则用 chat
    // 带图时强制使用视觉模型：DeepSeek 文档中图片输入由 deepseek-flash 承接；
    // reasoner 不保证支持图片，所以本轮降级为 flash（不走深度思考），保证能看见优先
    const useReasoner = (model === 'reasoner') && !hasImages;
    const targetModel = hasImages ? 'deepseek-flash' : (useReasoner ? CONFIG.reasonerModel : CONFIG.chatModel);

    // 4. 调用 DeepSeek API（grade 模式下本地判已覆盖全部题目 → 跳过 AI 判分，直接落库）
    const pureLocalGrade = effectiveMode === 'grade' && Array.isArray(allQuestions) && allQuestions.length > 0 &&
                           Array.isArray(localResults) && localResults.length >= allQuestions.length;
    let aiResponse = null;
    if (!pureLocalGrade) {
      aiResponse = await callDeepSeekChat(messages, targetModel, useReasoner, null, hasImages);
    }

    if (!aiResponse || !aiResponse.answer) {
      if (pureLocalGrade) {
        // 纯本地判：无需 AI 响应，继续走 grade 落库
      } else {
        return httpify({
          success: false,
          code: 503,
          message: 'AI 服务繁忙，请稍后重试'
        }, event);
      }
    }

    // 5. 解析结构化 JSON（content + questions），失败降级为纯文本
    const parsed = aiResponse ? parseQuizJSON(aiResponse.answer) : null;
    let content = aiResponse ? aiResponse.answer : '';
    let questions = [];
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.content === 'string') content = parsed.content || '';
      if (Array.isArray(parsed.questions)) {
        questions = parsed.questions
          .filter(q => q && q.stem)
          .map(q => ({
            type: normalizeType(q.type),
            stem: String(q.stem),
            options: Array.isArray(q.options) ? q.options.map(String) : [],
            answer: q.answer != null ? String(q.answer) : '',
            explanation: q.explanation != null ? String(q.explanation) : ''
          }));
      }
    }
    // 无论结构化解析是否成功，都剥离 content 中混入的裸露 JSON 尾巴（"questions":[...]），
    // 防止降级为原文时把题目 JSON 原样展示给学生
    content = stripJsonTail(content);
    // 讲解正文中的题面就地替换为内联占位（前端渲染为题目卡片），避免重复显示
    if (questions.length) content = insertQuestionZones(content, questions);

    // 6. grade 模式：返回逐题判定结果
    if (effectiveMode === 'grade') {
      const subIdx = Array.isArray(subIndexes) ? subIndexes : [];
      const aiGrade = aiResponse ? (parseGradeJSON(aiResponse.answer) || []).map(function(r, ri){
        const realIndex = (subIdx[ri] != null) ? subIdx[ri] : r.index;
        return Object.assign({}, r, {
          index: realIndex,
          userAnswer: (Array.isArray(allUserAnswers) && allUserAnswers[realIndex] != null) ? String(allUserAnswers[realIndex]) : ''
        });
      }) : [];
      // 合并选择题本地判 + 主观题 AI 判，按题号排序；AI 漏判的题目补齐（按参考答案）
      const storeQuestions = Array.isArray(allQuestions) ? allQuestions : (Array.isArray(rawQuestions) ? rawQuestions : []);
      const localGrade = (Array.isArray(localResults) ? localResults : []).map(function(r, i){ return Object.assign({}, r, { index: r.index != null ? r.index : i }); });
      const allResults = localGrade.concat(aiGrade);
      storeQuestions.forEach(function(q, i){
        if(!allResults.some(function(r){ return r.index === i; })){
          allResults.push({
            index: i,
            correct: false,
            correctAnswer: q && q.answer != null ? String(q.answer) : '',
            userAnswer: (Array.isArray(allUserAnswers) && allUserAnswers[i] != null) ? String(allUserAnswers[i]) : '',
            comment: ''
          });
        }
      });
      allResults.sort(function(a, b){ return (a.index || 0) - (b.index || 0); });
      // 保存会话 + 记忆提炼（grade 轮也算对话）
      await saveConversationAndExtract(accountName, convId, query, images, {
        content: '判分完成',
        mode: 'grade',
        questions: storeQuestions,
        results: allResults
      }, memoryProfile);
      return httpify({
        success: true,
        code: 200,
        message: '判分完成',
        data: normalizeEscapes({
          query: query.trim(),
          answer: '',
          content: '',
          questions: [],
          results: allResults,
          reasoning: (aiResponse && aiResponse.reasoning) || '',
          mode: 'grade',
          model: useReasoner ? 'reasoner' : 'chat',
          referencesUsed: 0,
          conversationId: convId
        })
      }, event);
    }

    // 7. 记录使用日志（可选）
    await logUsage(userId, query, content, {
      model: aiResponse && aiResponse.usage ? aiResponse.usage.model : (useReasoner ? 'deepseek-reasoner' : 'deepseek-chat'),
      promptTokens: aiResponse && aiResponse.usage ? aiResponse.usage.promptTokens : 0,
      completionTokens: aiResponse && aiResponse.usage ? aiResponse.usage.completionTokens : 0,
      totalTokens: aiResponse && aiResponse.usage ? aiResponse.usage.totalTokens : 0,
      feature: effectiveMode || 'chat',
      role: 'student'
    });
    // 7.5 保存会话 + 记忆提炼
    const savedConvId = await saveConversationAndExtract(accountName, convId, query, images, {
      content: content,
      mode: effectiveMode,
      questions: questions
    }, memoryProfile, effectiveMode === 'deepExplain' ? {
      explainRequest: {
        question: { type: (question && question.type) || 'choice', stem: (question && question.stem) || '', options: (question && question.options) || [], answer: (question && question.answer != null) ? String(question.answer) : '' },
        userAnswer: userAnswer || ''
      }
    } : undefined);

    return httpify({
      success: true,
      code: 200,
      message: '生成成功',
      data: normalizeEscapes({
        search: webSearchMeta || undefined,
        query: query.trim(),
        answer: content,
        content: content,
        questions: questions,
        reasoning: (aiResponse && aiResponse.reasoning) || '',
        mode: effectiveMode,
        model: useReasoner ? 'reasoner' : 'chat',
        referencesUsed: referenceQuestions ? referenceQuestions.length : 0,
        conversationId: savedConvId || convId
      })
    }, event);
  } catch (err) {
    console.error('生成错误:', err);
    return httpify({
      success: false,
      code: 500,
      message: '生成失败：' + err.message
    }, event);
  }
};

// 解析 DeepSeek 返回的结构化 JSON（容错：去围栏、取首尾花括号、失败返回 null）
// 统一转义净化：把字面 \n \r \t（反斜杠+n 这类两个字符）还原为真实换行/制表符。
// DeepSeek 输出不稳定，偶尔会过度转义（把换行写成字面 "\n"），
// 这里对解析结果的所有字符串字段递归清洗，保证任何模式下返回的数据都是干净的真实字符。
function normalizeEscapes(value) {
  // 【已停用实际转换 —— 改为直通】
  // 历史原因：曾用正则把 \\n / \\r / \\t 还原成控制字符，用来修"模型双重转义"的偶发问题。
  // 但它会把 LaTeX 命令的首字母当成转义符：
  //   \times -> <TAB>imes、\neq -> <换行>eq、\theta/\text/\tau/\to 全毁
  // 而且对解析成功的 JSON 也执行，导致每条含公式的回答都被破坏。
  // 现在 JSON.parse 已正确处理真实转义，公式交给前端 KaTeX 渲染，这里不再做任何改写。
  // 代价：模型若把换行写成字面量 "\\n"（双重转义），会显示成两个字符 —— 属罕见且仅影响观感。
  return value;
}

function parseQuizJSON(text) {
  if (!text) return null;
  var t = String(text).trim();
  var fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  // 1) 完整 JSON 对象
  try {
    var obj = JSON.parse(t);
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return normalizeEscapes(obj);
  } catch (e) {}
  var s = t.indexOf('{');
  var e = t.lastIndexOf('}');
  if (s >= 0 && e > s) {
    // 2) 截取 { ... } 片段（必须含 content 或 questions 字段，防止把单个题目对象误判为整体）
    try {
      var obj2 = JSON.parse(t.slice(s, e + 1));
      if (obj2 && typeof obj2 === 'object' && !Array.isArray(obj2)
          && (typeof obj2.content === 'string' || Array.isArray(obj2.questions))) return normalizeEscapes(obj2);
    } catch (e2) {}
  }
  // 3) AI 偶发把 questions 数组裸露在正文尾部（如 ...", "questions":[{...}] 缺外层包裹）
  var qk = t.indexOf('"questions"');
  if (qk >= 0) {
    var bs = t.indexOf('[', qk);
    var be = t.lastIndexOf(']');
    if (bs >= 0 && be > bs) {
      try {
        var arr = JSON.parse(t.slice(bs, be + 1));
        if (Array.isArray(arr) && arr.length) return normalizeEscapes({ questions: arr });
      } catch (e3) {}
    }
  }
  // 4) 兜底：JSON 被截断或非法时，用正则把 content 字段救出来，避免把裸 JSON 发给学生
  //    （最常见场景：回答太长撞上 max_tokens，末尾没有闭合引号/花括号）
  var cm = t.match(/"content"\s*:\s*"((?:[^"\\]|\\[\s\S])*)"/);
  if (!cm) {
    // 连闭合引号都没有（截断）：一路取到结尾
    var cm2 = t.match(/"content"\s*:\s*"([\s\S]*)$/);
    if (cm2) cm = cm2;
  }
  if (cm) {
    var raw = cm[1];
    var decoded;
    try {
      decoded = JSON.parse('"' + raw + '"');
    } catch (e4) {
      // 截断在转义序列中间时 JSON.parse 会抛，退化为手工反转义
      // 逐字符扫描：只处理真正的 JSON 转义，其他反斜杠序列（\times \neq \theta …）原样保留。
      // 旧实现按顺序 replace(/\t/g)，会把 \times 变成 <TAB>imes。
      decoded = '';
      var si = 0;
      while (si < raw.length) {
        var c0 = raw[si];
        if (c0 !== '\\') { decoded += c0; si++; continue; }
        var c1 = raw[si + 1];
        if (c1 === undefined) break;
        // 关键：后面跟字母时视为 LaTeX 命令（\times / \neq / \theta ...），保留反斜杠
        else if ((c1 === 'n' || c1 === 't' || c1 === 'r') && /[A-Za-z]/.test(raw[si + 2] || '')) {
          decoded += '\\' + c1; si += 2;
        }
        else if (c1 === 'n') { decoded += '\n'; si += 2; }
        else if (c1 === 't') { decoded += '\t'; si += 2; }
        else if (c1 === 'r') { decoded += '\r'; si += 2; }
        else if (c1 === '"') { decoded += '"'; si += 2; }
        else if (c1 === '\\') { decoded += '\\'; si += 2; }
        else if (c1 === '/') { decoded += '/'; si += 2; }
        else if (c1 === 'u' && /^[0-9a-fA-F]{4}$/.test(raw.substr(si + 2, 4))) {
          decoded += String.fromCharCode(parseInt(raw.substr(si + 2, 4), 16)); si += 6;
        } else { decoded += '\\' + c1; si += 2; }
      }
    }
    if (decoded && decoded.trim()) {
      var salvaged = { content: decoded, questions: [] };
      // 顺带把能解析出来的 questions 也带上（后面 stripJsonTail 会清掉正文里的 JSON 尾巴）
      var qm = t.match(/"questions"\s*:\s*\[/);
      if (qm) {
        var bs2 = t.indexOf('[', qm.index);
        var depth2 = 0, be2 = -1;
        for (var k2 = bs2; k2 < t.length; k2++) {
          if (t[k2] === '[') depth2++;
          else if (t[k2] === ']') { depth2--; if (!depth2) { be2 = k2; break; } }
        }
        if (be2 > bs2) {
          try {
            var arr2 = JSON.parse(t.slice(bs2, be2 + 1));
            if (Array.isArray(arr2)) salvaged.questions = arr2;
          } catch (e5) {}
        }
      }
      return normalizeEscapes(salvaged);
    }
  }
  return null;
}

// 剥离 content 中混入正文的裸露 JSON 尾巴（"questions":[...] 及其残留引号逗号）
function stripJsonTail(content) {
  if (!content) return content;
  var c = String(content);
  var m = c.search(/["']?questions["']?\s*:\s*\[/);
  if (m >= 0) {
    var arrStart = c.indexOf('[', m);
    var depth = 0, end = -1;
    for (var k = arrStart; k < c.length; k++) {
      var ch = c[k];
      if (ch === '[') depth++;
      else if (ch === ']') { depth--; if (depth === 0) { end = k; break; } }
    }
    if (end >= 0) c = c.slice(0, m) + c.slice(end + 1);
  }
  // 清理结尾残留的引号/逗号（如 讲解结尾 ...。",）
  c = c.replace(/["'，,]\s*$/, '');
  return c.trim();
}

// 讲解正文中若出现题干，就地替换为内联占位 {{QZONE:n}}（引导句保留，题面文字由前端卡片取代）
function insertQuestionZones(content, questions) {
  if (!content || !Array.isArray(questions) || !questions.length) return content;
  var c = String(content);
  questions.forEach(function(q, i) {
    if (!q || !q.stem) return;
    var stem = String(q.stem).trim();
    if (!stem || stem.length < 6) return;
    if (c.indexOf(stem) >= 0) {
      c = c.replace(stem, '{{QZONE:' + i + '}}');
    }
  });
  return c;
}

// 解析判分 JSON：{"results":[{index,correct,correctAnswer,comment}]}
function parseGradeJSON(text) {
  const obj = parseQuizJSON(text);
  if (obj && Array.isArray(obj.results)) {
    return obj.results
      .filter(function(r){ return r && typeof r.index === 'number'; })
      .map(function(r){
        return {
          index: r.index,
          correct: !!r.correct,
          correctAnswer: r.correctAnswer != null ? String(r.correctAnswer) : '',
          comment: r.comment != null ? String(r.comment) : ''
        };
      });
  }
  return null;
}

// 归一化题型
function normalizeType(t) {
  if (!t) return 'other';
  var v = String(t).toLowerCase();
  if (v.indexOf('choice') >= 0 || v.indexOf('single') >= 0 || v.indexOf('select') >= 0 || v.indexOf('填空选择') >= 0) return 'choice';
  if (v.indexOf('blank') >= 0 || v.indexOf('fill') >= 0) return 'blank';
  if (v.indexOf('translate') >= 0 || v.indexOf('translation') >= 0 || v.indexOf('翻译') >= 0) return 'translate';
  if (v.indexOf('write') >= 0 || v.indexOf('writing') >= 0 || v.indexOf('写作') >= 0 || v.indexOf('作文') >= 0) return 'writing';
  return 'other';
}

// 构建对话消息
// 云函数运行时自动注入 TENCENTCLOUD_SECRETID / SECRETKEY / SESSIONTOKEN，无需配置密钥
let _ocrClient = null;
async function ocrImage(dataUrl){
  if(!dataUrl || typeof dataUrl !== 'string') return '[图片内容为空]';
  var base64 = dataUrl.indexOf('base64,') >= 0 ? dataUrl.split('base64,')[1] : dataUrl;
  var tencentcloud = require('tencentcloud-sdk-nodejs');
  if(!_ocrClient){
    _ocrClient = new tencentcloud.ocr.v20181119.Client({
      credential: {
        secretId: process.env.TENCENTCLOUD_SECRETID,
        secretKey: process.env.TENCENTCLOUD_SECRETKEY,
        token: process.env.TENCENTCLOUD_SESSIONTOKEN || ''
      },
      region: 'ap-guangzhou'
    });
  }
  var resp = await _ocrClient.GeneralBasicOCR({ ImageBase64: base64 });
  var dets = (resp && resp.TextDetections) || [];
  var text = dets.map(function(d){ return d.DetectedText || ''; }).filter(Boolean).join('\n');
  if(!text.trim()) return '[图片内容未能识别]';
  return text.trim();
}

// DeepSeek 自研搜索（联网模式用）
// POST https://api.deepseek.com/v1/tools/search ；5 元/千次成功请求，QPS 100
async function deepseekWebSearch(query, count) {
  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) return { results: [], error: 'no-key' };
  const base = (process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com').replace(/\/$/, '');
  const t0 = Date.now();
  const resp = await axios.post(base + '/v1/tools/search', {
    query: String(query).slice(0, 128),
    count: Math.min(Math.max(count || 6, 1), 12),
    need_content: false
  }, {
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    timeout: 15000
  });
  const list = ((resp.data && resp.data.results) || []).filter(function(r){ return r && r.url; });
  return {
    results: list.map(function(r){
      return {
        title: r.title || '',
        summary: String(r.summary || r.snippet || '').trim(),
        url: r.url,
        site: r.site_name || '',
        date: r.date || ''
      };
    }),
    ms: Date.now() - t0
  };
}

function buildMessages(query, referenceQuestions, mode, extra, ocrTexts, history, memoryProfile, images) {
  extra = extra || {};
  let userContent = '';
  // 图片 OCR 文字注入（放在最前，让模型先看到图片内容）
  if (ocrTexts && ocrTexts.length) {
    userContent += `用户上传了 ${ocrTexts.length} 张图片，以下是图片的 OCR 识别文字：\n\n` +
      ocrTexts.map(function(t, i){ return `【图片 ${i + 1}】\n${t}`; }).join('\n\n') +
      `\n\n`;
  }
  userContent += `用户问题：${query}\n\n`;

  // 添加参考题目
  if (referenceQuestions.length > 0) {
    userContent += `参考题目（从题库中检索到的相关题目）：\n`;
    referenceQuestions.forEach((q, i) => {
      userContent += `\n【题目 ${i + 1}】\n${q.question || q.content || ''}\n`;
      if (q.answer) userContent += `答案：${q.answer}\n`;
      if (q.explanation) userContent += `解析：${q.explanation}\n`;
    });
    userContent += `\n`;
  }

  // 联网搜索结果（DeepSeek 自研搜索）
  const webResults = (extra && extra.webResults) || [];
  if (webResults.length) {
    userContent += `\n联网搜索结果（刚刚从网上检索到的资料，可能不完整或过时，请结合你自己的知识判断，不要照抄）：\n`;
    webResults.forEach(function(r, i){
      userContent += `\n【资料 ${i + 1}】${r.title || ''}\n${r.summary || ''}\n`;
      if (r.site) userContent += `来源：${r.site}\n`;
    });
    userContent += `\n如果这些资料与问题无关，请忽略它们，按你自己的知识回答。\n`;
  }

  // 根据意图构建指令（system prompt 中的意图规则兜底）
  if (mode === 'generate') {
    userContent += `用户明确表达了做题/练习意图，请进入出题模式：结合参考题目（如有）和用户要求，生成 3-5 道相关练习题，题型和难度贴合用户指定，严格按输出格式输出 JSON（questions 为题目数组，content 可为空）。`;
  } else if (mode === 'grade') {
    userContent += `用户提交了以下题目的作答，请逐题判对错并给出正确答案。严格按输出格式输出 JSON（不要输出 JSON 以外的任何文字）：{"results":[{"index":0,"correct":true,"correctAnswer":"正确答案或参考答案文本","comment":"一句话点评（可省略）"}]}
题目与作答：`;
    (extra.questions || []).forEach(function(q, i){
      userContent += `\n【题目 ${i + 1}】题型：${q.type || 'other'}；题干：${q.stem || ''}${(q.options && q.options.length) ? '；选项：' + q.options.join(' ') : ''}${q.answer ? '；参考答案：' + q.answer : ''}；用户答案：${(extra.userAnswers && extra.userAnswers[i] != null) ? extra.userAnswers[i] : '(未作答)'}`;
    });
    userContent += `\n注意：index 从 0 开始，与题目顺序一一对应。correct 用 true 或 false；未作答判 false；correctAnswer 必须给出该题正确答案。`;
  } else if (mode === 'deepExplain') {
    const dq = extra.question || {};
    userContent += `用户对一道题理解不透彻，请求深度解析。请站在出题人视角，详细讲清这道题的考点、考查能力、完整解题思路、易错点和答题套路；如需巩固，可附 1 道同类例题（放入 questions，最多 2 道）。讲解正文放 content（Markdown 格式，可直接渲染），严格按输出格式输出 JSON。
题目题干：${dq.stem || ''}${(dq.options && dq.options.length) ? '；选项：' + dq.options.join(' ') : ''}${dq.answer ? '；参考答案：' + dq.answer : ''}${extra.userAnswer ? '；用户答案：' + extra.userAnswer : ''}`;
  } else {
    userContent += `用户是在提问或求讲解，请进入讲解模式：全面、清晰地回答用户的问题。讲解正文放 content；如果讲解中带了例题，把例题放入 questions（1-2 道），严格按输出格式输出 JSON。`;
  }

  // 图片：按 DeepSeek 文档，图片只能出现在 user 消息里，且 content 需为块数组
  var userMsg;
  var imgs = (Array.isArray(images) ? images : []).filter(function(u){
    return typeof u === 'string' && u.indexOf('data:image/') === 0;
  });
  if (imgs.length) {
    userContent = '（本轮附上 ' + imgs.length + ' 张图片，请直接查看图片内容作答。）\n'
      + '如果图片模糊、缺角或看不清题目文字，请明确说明看不清、并请学生补拍，绝对不要凭空猜测题干。\n\n'
      + userContent;
    userMsg = {
      role: 'user',
      content: [{ type: 'text', text: userContent }].concat(imgs.map(function(u){
        return { type: 'image_url', image_url: { url: u } };
      }))
    };
  } else {
    userMsg = { role: 'user', content: userContent };
  }
  var messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    userMsg
  ];
  // 长期记忆（用户画像）：注入为最前置 system，让 AI 每次都贴合该用户
  if (Array.isArray(memoryProfile) && memoryProfile.length) {
    messages.unshift({
      role: 'system',
      content: '【用户画像（基于该用户的历史对话沉淀的长期记忆）】\n' +
        memoryProfile.map(function(t, i){ return (i + 1) + '. ' + t; }).join('\n') +
        '\n回答时自然地贴合这些信息（如称呼、难度、偏好题型、学习目标），不要机械复述，也不要在回答中提及"记忆/画像"这类词。'
    });
  }
  // 会话上下文：前端只传最近 N 轮纯文本，注入为前置 system（与当前问题无关时可忽略）
  if (Array.isArray(history) && history.length) {
    var histLines = history.map(function(h){
      var who = h && h.role === 'user' ? '用户' : 'AI';
      return who + '：' + ((h && h.content) || '');
    }).join('\n');
    messages.unshift({
      role: 'system',
      content: '以下是本次会话之前的对话记录，回答时请保持上下文连贯（若与当前问题无关可忽略）：\n' + histLines
    });
  }
  return messages;
}

// 调用 DeepSeek API（支持 chat 和 reasoner）
// 重试策略：仅当请求快速失败（<15s，如 503 过载）时重试，最多 3 次；
// 超时挂起（>=15s）说明上游慢/不可达，不再重试，避免撑爆云函数 60s 上限
async function callDeepSeekChat(messages, model, useReasoner, maxTokens, slow) {
  var lastErr = null;
  var timeoutMs = useReasoner ? 55000 : (slow ? 45000 : 25000);   // 带图时模型要读图，放宽超时
  for (var attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      await new Promise(r => setTimeout(r, 2000));
      console.log(`DeepSeek API 重试 ${attempt}/3`);
    }
    var t0 = Date.now();
    try {
      const body = {
        model: model,
        messages: messages,
        max_tokens: maxTokens || (useReasoner ? CONFIG.maxTokensReasoner : CONFIG.maxTokens),
        stream: false
      };
      // 思考模式：默认开启且 effort=high，会让"快速回答"多花数秒；
      // 按产品语义对齐 —— 快速回答关闭思考，深度思考才开。
      if (useReasoner) {
        body.thinking = { type: 'enabled' };
        body.reasoning_effort = 'high';
      } else {
        body.thinking = { type: 'disabled' };
        body.temperature = CONFIG.temperature;
      }
      const response = await axios.post(
        `${CONFIG.deepseekApiBase}/chat/completions`,
        body,
        {
          headers: {
            'Authorization': `Bearer ${CONFIG.deepseekApiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: timeoutMs
        }
      );
      const message = response.data.choices[0].message;
      // v138：读取 usage（OpenAI 兼容），供 token 用量统计
      const usage = response.data.usage || {};
      return {
        answer: message.content || '',
        reasoning: message.reasoning_content || '',
        usage: {
          promptTokens: usage.prompt_tokens || 0,
          completionTokens: usage.completion_tokens || 0,
          totalTokens: usage.total_tokens || 0,
          model: model
        }
      };
    } catch (err) {
      lastErr = err;
      console.error('DeepSeek API 错误:', err.response?.data || err.message);
      // 已等待超过 15s：上游慢/挂起，停止重试
      if (Date.now() - t0 >= 15000) break;
      // 业务错误（参数错误、鉴权失败等 4xx）不重试
      if (err.response && err.response.status && err.response.status < 500) break;
    }
  }
  return null;
}

// 记录使用日志（v138：+model/tokens/feature，供管理员用量统计）
async function logUsage(userId, query, answer, extra) {
  try {
    var record = {
      userId: userId || 'anonymous',
      query: query,
      answerLength: answer ? answer.length : 0,
      createdAt: db.serverDate()
    };
    if (extra && extra.model) record.model = extra.model;
    if (extra && extra.promptTokens) record.promptTokens = extra.promptTokens;
    if (extra && extra.completionTokens) record.completionTokens = extra.completionTokens;
    if (extra && extra.totalTokens) record.totalTokens = extra.totalTokens;
    if (extra && extra.feature) record.feature = extra.feature;
    if (extra && extra.role) record.role = extra.role;
    await db.collection('usage_logs').add({ data: record });
  } catch (err) {
    console.warn('日志记录失败:', err.message);
  }
}

// 保存本轮对话到云端会话（无 conversationId 则新建），并触发记忆提炼
// aiData: { content, mode, questions?, results? }
async function saveConversationAndExtract(accountName, convId, query, images, aiData, memoryProfile, userExtra) {
  if (!accountName) return convId;
  let savedId = convId;
  try {
    const userMsg = Object.assign({
      role: 'user',
      content: query,
      images: (images && images.length) ? images.length : 0,
      time: db.serverDate()
    }, userExtra || {});
    const aiMsg = Object.assign({
      role: 'assistant',
      time: db.serverDate()
    }, aiData || {});
    if (convId) {
      const exist = await db.collection('conversations').doc(convId).get();
      if (exist.data) {
        const msgs = (exist.data.messages || []).concat([userMsg, aiMsg]);
        await db.collection('conversations').doc(convId).update({
          data: { messages: msgs, updatedAt: db.serverDate() }
        });
      } else {
        savedId = '';
      }
    }
    if (!savedId) {
      const addRes = await db.collection('conversations').add({
        data: {
          username: accountName,
          title: String(query).trim().slice(0, 20) || '新对话',
          messages: [userMsg, aiMsg],
          createdAt: db.serverDate(),
          updatedAt: db.serverDate()
        }
      });
      savedId = addRes._id;
    }
  } catch (e) {
    console.warn('保存会话失败:', e.message);
  }
  // 记忆提炼（尽力而为，失败不阻塞返回）
  try {
    await extractAndMergeMemories(accountName, query, aiData && aiData.content, memoryProfile);
  } catch (e) {
    console.warn('记忆提炼失败:', e.message);
  }
  return savedId;
}

// 用 DeepSeek 从本轮对话提炼长期记忆，合并进 memories 集合（上限 50 条）
async function extractAndMergeMemories(username, userText, aiText, existingTexts) {
  if (!username || !userText) return;
  const sys = '你是记忆提炼引擎。从一段对话中提取关于用户的稳定、长期有用的事实（如姓名、年龄、年级、英语水平、偏好题型、学习目标、常见错误、兴趣爱好等）。忽略情绪化、临时性、一次性的内容。';
  const user = '现有记忆：\n' + (existingTexts && existingTexts.length
      ? existingTexts.map(function(t, i){ return (i + 1) + '. ' + t; }).join('\n')
      : '（无）') +
    '\n\n本次对话：\n用户：' + String(userText).slice(0, 800) +
    '\nAI：' + String(aiText || '').slice(0, 1500) +
    '\n\n只输出一个 JSON 对象，不要任何其他文字：\n{"add": ["新记忆条目"], "update": [{"old": "旧条目原文", "new": "新条目文本"}], "remove": ["要删除的旧条目原文"]}\n规则：add 只添加确有把握的稳定事实；update 用于同主题覆盖（如用户更正了信息）；remove 用于明确过时或错误的记忆；没有则给空数组。';
  const resp = await callDeepSeekChat(
    [{ role: 'system', content: sys }, { role: 'user', content: user }],
    CONFIG.chatModel, false, 300
  );
  if (!resp || !resp.answer) return;
  const obj = parseQuizJSON(resp.answer);
  if (!obj) return;
  let doc = null;
  try {
    const r = await db.collection('memories').where({ username: username }).limit(1).get();
    if (r.data && r.data.length) doc = r.data[0];
  } catch (e) { console.warn('读记忆文档失败:', e.message); }
  let entries = doc ? (doc.entries || []) : [];
  try {
    (obj.remove || []).forEach(function(rm){
      if (rm) entries = entries.filter(function(e){ return e && e.text !== rm; });
    });
    (obj.update || []).forEach(function(u){
      if (!u || !u.old) return;
      for (let i = 0; i < entries.length; i++) {
        if (entries[i] && entries[i].text === u.old) {
          entries[i] = { text: String(u.new || u.old), updatedAt: new Date() };
          return;
        }
      }
    });
    (obj.add || []).forEach(function(a){
      if (a && typeof a === 'string' && a.trim()) {
        entries.push({ text: a.trim(), createdAt: new Date() });
      }
    });
    // 去重 + 上限
    const seen = {};
    entries = entries.filter(function(e){ return e && e.text && !seen[e.text] && (seen[e.text] = 1); });
    entries = entries.slice(-50);
    if (doc) {
      await db.collection('memories').doc(doc._id).update({
        data: { entries: entries, updatedAt: db.serverDate() }
      });
    } else {
      await db.collection('memories').add({
        data: { username: username, entries: entries, createdAt: db.serverDate() }
      });
    }
  } catch (e) {
    console.warn('合并记忆失败:', e.message);
  }
}

// 验证 JWT token（可选）
async function verifyToken(token) {
  try {
    const jwt = require('jsonwebtoken');
    const JWT_SECRET = process.env.JWT_SECRET || 'raysun-reading-secret-key-change-in-production';
    return jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return null;
  }
}
