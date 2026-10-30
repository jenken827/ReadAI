/**
 * AI 兜底查词：一次调用、固定 JSON、本地校验。
 *
 * 只解决「离线包给不了的东西」：中文释义、词性、例句。
 * 输出必须结构化，解析失败就当失败，绝不要把半截 markdown 塞进卡片。
 */

import { z } from "zod";
import type { DictEntry, DictExample, DictQuery } from "./types";

export const DICT_SYSTEM_PROMPT = "你是精简词典。只输出 JSON，不要 markdown，不要解释。";

/** 单条释义的最大长度，超了截断，防止模型写小作文把卡片撑爆。 */
export const MAX_DEF_LENGTH = 80;

/** 最多几条释义。 */
export const MAX_DEFS = 3;

/**
 * 划词查词的输出预算。释义本身几十个 token 就够，但推理模型（GLM / Kimi /
 * DeepSeek 的思考模式）会先花掉几百个 token 思考；预算太小就会把 JSON 截断，
 * 表现为「AI 返回的内容不是可用的词条」。
 */
export const DICT_MAX_TOKENS = 2000;

/** 例句最多这么长；模型经常把整段上下文抄进来，超了就丢掉。 */
export const MAX_EXAMPLE_LENGTH = 60;

export function buildDictUserPrompt(query: DictQuery): string {
  const ruleForKind =
    query.kind === "en"
      ? "词条本身是英文：defs 用简体中文写释义，en 原样回填该英文词。"
      : "词条是中文：defs 用简体中文，en 给英文对应词或短语。";
  return [
    `词条：${query.term}`,
    query.context ? `上下文：${query.context}` : "上下文：（无）",
    "按此 JSON schema 输出：",
    '{"pinyin":string,"pos":string[],"defs":string[],"en":string[],"example":{"text":string,"source":string}}',
    "规则：",
    `1. 释义用简体中文，最多 ${MAX_DEFS} 条，每条不超过 ${MAX_DEF_LENGTH} 字；`,
    "2. defs 按该词在当前上下文里的义项排序，最可能的放第一条；",
    "3. en 给 1–3 个英文对应词或短语；",
    "4. example 可选：只填上下文里包含该词的那一句话（不超过 40 字），",
    "   不要把整段上下文抄进来；上下文中没有合适的句子就不给 example；",
    `5. ${ruleForKind}`,
    "6. 不要解释词典本身，不要输出 JSON 以外的任何字符。",
  ].join("\n");
}

const exampleSchema = z.object({
  text: z.string(),
  source: z.string().nullish(),
});

export const dictResponseSchema = z.object({
  pinyin: z.string().nullish(),
  pos: z.array(z.string()).nullish(),
  defs: z.array(z.string()).nullish(),
  en: z.array(z.string()).nullish(),
  example: exampleSchema.nullish(),
});

export type DictAIResponse = z.infer<typeof dictResponseSchema>;

/** 按括号配平切出文本里所有「看起来是对象」的片段（跳过字符串里的括号）。 */
function collectJsonObjects(text: string): string[] {
  const objects: string[] = [];
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === "{") {
      if (depth === 0) start = index;
      depth += 1;
    } else if (char === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        objects.push(text.slice(start, index + 1));
        start = -1;
      }
    }
  }

  return objects;
}

/**
 * 去掉 ```json 围栏，挑出**最后一个能解析**的 JSON 对象。
 *
 * 不能简单地从第一个 `{` 截到最后一个 `}`：推理模型的思考里常出现 schema 示例
 * （`{"pinyin":string,...}`）或半截对象，那样拼出来的文本必然解析失败。
 */
export function extractJsonPayload(text: string): string | null {
  if (!text) return null;
  const fenced = text.replace(/```(?:json)?/gi, "").trim();
  let payload: string | null = null;

  for (const candidate of collectJsonObjects(fenced)) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = candidate;
      }
    } catch {
      // 不是完整 JSON，继续看下一段
    }
  }

  return payload;
}

/** 解析模型输出；结构不对返回 `null`，由调用方降级。 */
export function parseDictResponse(text: string): DictAIResponse | null {
  const payload = extractJsonPayload(text);
  if (!payload) return null;
  try {
    const parsed = dictResponseSchema.safeParse(JSON.parse(payload));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function cleanList(values: readonly string[] | null | undefined, limit: number): string[] {
  if (!values) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const trimmed = value?.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed.length > MAX_DEF_LENGTH ? trimmed.slice(0, MAX_DEF_LENGTH) : trimmed);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 例句校验：模型经常把整段上下文当例句贴进来，或者自己编一句。
 * - 超过 {@link MAX_EXAMPLE_LENGTH} 字：丢；
 * - 给了上下文但对不上（允许标点/截断差异）：丢。
 */
export function sanitizeExample(
  example: DictAIResponse["example"],
  context = "",
): DictExample | undefined {
  const text = example?.text?.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  if (text.length > MAX_EXAMPLE_LENGTH) return undefined;

  const normalizedContext = context.replace(/\s+/g, " ").trim();
  if (normalizedContext) {
    // 整段照抄：模型偷懒时最常见的形态，这时 example 没有信息量。
    if (normalizedContext.length > 20 && text.length >= normalizedContext.length * 0.9) {
      return undefined;
    }
    const known =
      normalizedContext.includes(text) ||
      (text.length <= 40 && normalizedContext.includes(text.slice(0, 10)));
    if (!known) return undefined;
  }

  const source = example?.source?.replace(/\s+/g, " ").trim();
  return { text, ...(source ? { source } : {}) };
}

/** 模型输出 → 卡片用的词条；空结果返回 `null`。 */
export function toDictEntry(term: string, parsed: DictAIResponse, context = ""): DictEntry | null {
  const defs = cleanList(parsed.defs, MAX_DEFS);
  const en = cleanList(parsed.en, MAX_DEFS);
  const pos = cleanList(parsed.pos, MAX_DEFS);
  if (!defs.length && !en.length) return null;

  const example = sanitizeExample(parsed.example, context);
  return {
    term,
    source: "ai",
    ...(parsed.pinyin?.trim() ? { pinyin: parsed.pinyin.trim(), pinyinOrigin: "ai" as const } : {}),
    ...(pos.length ? { pos } : {}),
    ...(defs.length ? { defs } : {}),
    ...(en.length ? { en } : {}),
    ...(example ? { example } : {}),
  };
}

/** 只依赖 `invoke`，不绑死 LangChain，方便单测。 */
export interface DictChatInvoker {
  invoke(messages: Array<[string, string]>): Promise<unknown>;
}

/** LangChain 的 content 可能是字符串，也可能是内容块数组。 */
export function responseToText(response: unknown): string {
  const content = (response as { content?: unknown } | null)?.content;
  if (typeof content === "string" && content.trim()) return content;
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => {
        if (typeof part === "string") return part;
        const text = (part as { text?: unknown } | null)?.text;
        return typeof text === "string" ? text : "";
      })
      .join("");
    if (joined.trim()) return joined;
  }
  // 有些推理端点只把答案放进 reasoning_content，content 留空。
  const kwargs = (response as { additional_kwargs?: Record<string, unknown> } | null)
    ?.additional_kwargs;
  for (const key of ["reasoning_content", "reasoning"]) {
    const value = kwargs?.[key];
    if (typeof value === "string" && value.trim()) return value;
  }

  return typeof content === "string" ? content : "";
}

/** 把「为什么这条响应不能用」写清楚，界面上直接显示。 */
export function describeUnusableResponse(response: unknown, text: string): string {
  const metadata = (response as { response_metadata?: Record<string, unknown> } | null)
    ?.response_metadata;
  const finish = metadata?.finish_reason ?? metadata?.stop_reason;
  if (finish === "length" || finish === "max_tokens") {
    return "AI 输出被截断（思考占满了输出预算），请重试或换更快的模型";
  }
  if (!text.trim()) {
    return "AI 没有返回内容（可能只输出了思考），请重试或换更快的模型";
  }
  return "AI 返回的内容不是可用的词条";
}

export async function lookupWithAI(query: DictQuery, invoker: DictChatInvoker): Promise<DictEntry> {
  const response = await invoker.invoke([
    ["system", DICT_SYSTEM_PROMPT],
    ["user", buildDictUserPrompt(query)],
  ]);
  const text = responseToText(response);
  const parsed = parseDictResponse(text);
  const entry = parsed ? toDictEntry(query.term, parsed, query.context) : null;

  if (!entry) {
    // 模型给的东西用不了：留一段原文，方便用户反馈时定位是哪一类输出。
    console.warn("[dict] unusable AI response:", text.slice(0, 300));
    throw new Error(
      parsed ? "AI 返回了 JSON，但没有给出可用释义" : describeUnusableResponse(response, text),
    );
  }

  return entry;
}
