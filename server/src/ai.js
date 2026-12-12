'use strict';
/* =====================================================================
   ИИ-помощник коменданта и руководителя.
   Два режима:
   - local (по умолчанию): детерминированный разбор на сервере без интернета;
   - claude: Anthropic API при наличии валидного ANTHROPIC_API_KEY и SDK.
   ===================================================================== */
const { READ, WRITE, localAnswer, HELP } = require('../../app/js/assistant.js');

const DEFAULT_MODEL = 'claude-sonnet-4-5';
const MODEL = String(process.env.AI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;

function hasAnthropicSdk() {
  try {
    require.resolve('@anthropic-ai/sdk');
    return true;
  } catch {
    return false;
  }
}

const API_KEY = String(process.env.ANTHROPIC_API_KEY || '').trim();
const MODE =
  process.env.AI_MODE === 'local' ? 'local' : API_KEY && hasAnthropicSdk() ? 'claude' : 'local';

let client = null;
function getClaudeClient() {
  if (!client) {
    const Anthropic = require('@anthropic-ai/sdk');
    client = new Anthropic({ apiKey: API_KEY });
  }
  return client;
}

const toSchema = s => ({
  type: 'object',
  properties: Object.fromEntries(
    Object.entries(s).map(([k, v]) => [
      k,
      {
        type: /number/.test(v) ? 'number' : /boolean/.test(v) ? 'boolean' : 'string',
        description: v,
      },
    ])
  ),
  required: Object.entries(s)
    .filter(([, v]) => !v.endsWith('?'))
    .map(([k]) => k),
});

function validateToolInput(schemaSpec, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return 'Аргументы инструмента должны быть объектом';
  }
  for (const [k, desc] of Object.entries(schemaSpec)) {
    const required = !desc.endsWith('?');
    const val = input[k];
    if (val === undefined || val === null || val === '') {
      if (required) return `Не указан обязательный параметр: ${k}`;
      continue;
    }
    if (/number/.test(desc) && !Number.isFinite(Number(val))) {
      return `Параметр ${k} должен быть числом`;
    }
    if (/boolean/.test(desc) && typeof val !== 'boolean') {
      return `Параметр ${k} должен быть логическим`;
    }
  }
  return '';
}

async function claudeAnswer(history, text, E, role) {
  const canAct = role === 'kom';
  const tools = Object.entries(READ).map(([name, t]) => ({
    name,
    description: t.d,
    input_schema: toSchema(t.s),
  }));
  if (canAct) {
    Object.entries(WRITE).forEach(([name, t]) =>
      tools.push({
        name,
        description:
          t.d + '. Не выполняет действие, а показывает пользователю кнопку подтверждения.',
        input_schema: toSchema(t.s),
      })
    );
  }
  const system = `Ты помощник ${role === 'kom' ? 'коменданта' : 'руководителя'} вахтовых лагерей рудника Джеруй (Пионерский лагерь 1800 м и Лагерь 2700).
Отвечай по-русски, коротко и по делу, деловым тоном, без восклицаний и эмодзи. Данные бери только из инструментов, не выдумывай.
Правила расселения: человек живёт в лагере, где работает; дневная и ночная смены в разных комнатах; женщины на женском этаже П3; гости в П4; сменщики делят одну кровать.
${canAct ? 'Изменения готовь инструментами действий: они показывают кнопку подтверждения, сам ты ничего не меняешь. Скажи, что ждёт подтверждения.' : 'Ты только смотришь данные, изменения вносит комендант.'}`;

  const messages = [...history.slice(-12), { role: 'user', content: text }];
  const prop = [];

  for (let i = 0; i < 6; i++) {
    const r = await getClaudeClient().messages.create({
      model: MODEL,
      max_tokens: 4096,
      system,
      tools,
      messages,
    });
    if (r.stop_reason === 'refusal') {
      return { reply: 'Помощник не может ответить на этот запрос.', prop };
    }
    messages.push({ role: 'assistant', content: r.content });
    const uses = r.content.filter(b => b.type === 'tool_use');
    if (r.stop_reason !== 'tool_use' || !uses.length) {
      return {
        reply: r.content
          .filter(b => b.type === 'text')
          .map(b => b.text)
          .join('\n')
          .trim(),
        prop,
      };
    }
    const results = uses.map(u => {
      try {
        if (READ[u.name]) {
          const err = validateToolInput(READ[u.name].s, u.input || {});
          if (err) return { type: 'tool_result', tool_use_id: u.id, content: err, is_error: true };
          return {
            type: 'tool_result',
            tool_use_id: u.id,
            content: JSON.stringify(READ[u.name].run(E, u.input || {})).slice(0, 12000),
          };
        }
        if (WRITE[u.name] && canAct) {
          const err = validateToolInput(WRITE[u.name].s, u.input || {});
          if (err) return { type: 'tool_result', tool_use_id: u.id, content: err, is_error: true };
          const p = WRITE[u.name].make(u.input || {}, E);
          if (!p) {
            return {
              type: 'tool_result',
              tool_use_id: u.id,
              content: 'Объект не найден или параметры некорректны',
              is_error: true,
            };
          }
          prop.push(p);
          return {
            type: 'tool_result',
            tool_use_id: u.id,
            content: 'Показано пользователю для подтверждения: ' + p.title,
          };
        }
        return {
          type: 'tool_result',
          tool_use_id: u.id,
          content: 'Инструмент недоступен',
          is_error: true,
        };
      } catch (e) {
        return {
          type: 'tool_result',
          tool_use_id: u.id,
          content: 'Ошибка: ' + e.message,
          is_error: true,
        };
      }
    });
    messages.push({ role: 'user', content: results });
  }
  return { reply: 'Не удалось закончить ответ, уточните запрос.', prop };
}

async function answer({ text, history, E, role }) {
  if (MODE === 'claude') {
    try {
      return { ...(await claudeAnswer(history, text, E, role)), mode: 'claude' };
    } catch (e) {
      console.warn('AI: Claude недоступен, локальный режим:', e.message);
    }
  }
  return { ...localAnswer(text, E, role), mode: 'local' };
}

module.exports = { answer, validateToolInput, MODE, MODEL, HELP };
