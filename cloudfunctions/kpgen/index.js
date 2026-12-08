
const cloud = require('wx-server-sdk');
const axios = require('axios');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const CONFIG = {
  deepseekApiKey: process.env.DEEPSEEK_API_KEY || '',
  deepseekApiBase: process.env.DEEPSEEK_API_BASE || 'https://api.deepseek.com',
  chatModel: process.env.CHAT_MODEL || 'deepseek-chat'
};

const METHOD = `拆句法（必须体现）：
1) 找谓语动词；每个谓语统领一个分句；找它的逻辑主语、逻辑宾语；
2) 剩下的成分判断是定语还是状语（定语修饰名词，状语修饰动词/形容词/句子）；
3) 多谓语时核对连词数量：N 个分句需要 N-1 个连词；并列 and/but/or/so，从属连词按作用判断；
4) to do / doing / done 单独出现是非谓语，不充当本层谓语；
5) 五项核对：结构完整、连词对应、时态与主谓一致、搭配成立、语义通顺。`;

const SYS = `你是高中英语教研老师，为题库编写「知识点卡片」。
${METHOD}

只输出 JSON，不要任何多余文字，格式：
{"id":"kp-xxx","title":"一级·二级 标题（不超过20字）","level1":"词法|句法|搭配|逻辑","level2":"二级分类，不超过10字",
"summary":"一句话结论，不超过30字",
"steps":["判定步骤，每步不超过22字，3到4步，必须体现拆句法：找谓语/定成分/数连词/五项核对"],
"examples":[{"en":"例句，不超过20词","zh":"中文翻译","analysis":"用拆句法拆解这句，不超过40字"}],
"pitfalls":["常见错误，每条不超过24字，2到3条"],
"check":["自检清单，每条不超过18字，2到3条"],
"related":["关联考点标题，0到2个"]}
要求：内容准确、面向高中生、不要空话；examples 给 1 到 2 条；全部中文说明（例句本身是英文）。`;

exports.main = async (event) => {
  const params = event.body ? (typeof event.body === 'string' ? JSON.parse(event.body) : event.body) : event;
  const KEY = params.key || CONFIG.deepseekApiKey || '';
  const titles = Array.isArray(params.titles) ? params.titles : [];
  if (!titles.length) return { success: false, message: 'titles 为空' };
  const out = [];
  for (const t of titles) {
    try {
      const resp = await axios.post(CONFIG.deepseekApiBase + '/chat/completions', {
        model: CONFIG.chatModel,
        messages: [{ role: 'system', content: SYS }, { role: 'user', content: '请为这个考点写知识点卡片：' + t }],
        max_tokens: 1200,
        temperature: 0.3
      }, { headers: { Authorization: 'Bearer ' + KEY }, timeout: 60000 });
      const raw = (resp.data.choices || [{}])[0].message.content || '';
      const m = raw.match(/\{[\s\S]*\}/);
      out.push({ ok: !!m, title: t, data: m ? JSON.parse(m[0]) : null, raw: m ? '' : raw.slice(0, 300) });
    } catch (e) {
      out.push({ ok: false, title: t, error: (e && e.message) || 'error' });
    }
  }
  return { success: true, items: out };
};
