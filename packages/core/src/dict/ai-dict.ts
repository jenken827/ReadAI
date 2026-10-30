/**
 * AI 兜底查词：一次调用、固定 JSON、本地校验。
 *
 * 只解决「离线包给不了的东西」：中文释义、词性、例句。
 * 输出必须结构化，解析失败就当失败，绝不要把半截 markdown 塞进卡片。
 */

import { z } from "zod";
import type { DictEntry, DictQuery } from "./types";

export const DICT_SYSTEM_PROMPT = "你是精简词典。只输出 JSON，不要 markdown，不要解释。";

/** 单条释义的最大长度，超了截断，防止模型写小作文把卡片撑爆。 */
export const MAX_DEF_LENGTH = 80;

/** 最多几条释义。 */
export const MAX_DEFS = 3;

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
    "4. example 可选，只能取自上下文里已有的句子，不要自造；",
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

/** 去掉 ```json 围栏，截出第一个完整的 JSON 对象。 */
export function extractJsonPayload(text: string): string | null {
  if (!text) return null;
  const fenced = text.replace(/```(?:json)?/gi, "").trim();
  const start = fenced.indexOf("{");
  if (start < 0) return null;
  const end = fenced.lastIndexOf("}");
  if (end <= start) return null;
  return fenced.slice(start, end + 1);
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

/** 模型输出 → 卡片用的词条；空结果返回 `null`。 */
export function toDictEntry(term: string, parsed: DictAIResponse): DictEntry | null {
  const defs = cleanList(parsed.defs, MAX_DEFS);
  const en = cleanList(parsed.en, MAX_DEFS);
  const pos = cleanList(parsed.pos, MAX_DEFS);
  if (!defs.length && !en.length) return null;

  const exampleText = parsed.example?.text?.trim();
  const exampleSource = parsed.example?.source?.trim();
  return {
    term,
    source: "ai",
    ...(parsed.pinyin?.trim()
      ? { pinyin: parsed.pinyin.trim(), pinyinOrigin: "ai" as const }
      : {}),
    ...(pos.length ? { pos } : {}),
    ...(defs.length ? { defs } : {}),
    ...(en.length ? { en } : {}),
    ...(exampleText
      ? { example: { text: exampleText, ...(exampleSource ? { source: exampleSource } : {}) } }
      : {}),
  };
}

/** 只依赖 `invoke`，不绑死 LangChain，方便单测。 */
export interface DictChatInvoker {
  invoke(messages: Array<[string, string]>): Promise<unknown>;
}

/** LangChain 的 content 可能是字符串，也可能是内容块数组。 */
export function responseToText(response: unknown): string {
  const content = (response as { content?: unknown } | null)?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        const text = (part as { text?: unknown } | null)?.text;
        return typeof text === "string" ? text : "";
      })
      .join("");
  }
  return "";
}

export async function lookupWithAI(
  query: DictQuery,
  invoker: DictChatInvoker,
): Promise<DictEntry> {
  const response = await invoker.invoke([
    ["system", DICT_SYSTEM_PROMPT],
    ["user", buildDictUserPrompt(query)],
  ]);
  const parsed = parseDictResponse(responseToText(response));
  const entry = parsed ? toDictEntry(query.term, parsed) : null;
  if (!entry) throw new Error("AI 返回的内容不是可用的词条");
  return entry;
}
