/**
 * 划词文本的规范化与分类。
 *
 * 选中的东西很少是干净词条：可能带书名号、句末标点、引号、换行，
 * 也可能是跨段的半句话。这里只做纯函数处理，方便单测，也方便桌面端复用。
 */

import type { DictKind, DictQuery } from "./types";

/** 首尾可以剥掉的字符：空白、标点、括号、引号。 */
const EDGE_CHARS = new Set<string>([
  " ",
  "\t",
  "\r",
  "\n",
  "\u00a0",
  "\u3000",
  "\u200b",
  "【",
  "】",
  "《",
  "》",
  "〈",
  "〉",
  "「",
  "」",
  "『",
  "』",
  "〖",
  "〗",
  "“",
  "”",
  "‘",
  "’",
  '"',
  "'",
  "`",
  "(",
  ")",
  "（",
  "）",
  "[",
  "]",
  "｛",
  "｝",
  "{",
  "}",
  "·",
  "、",
  "。",
  "．",
  ".",
  "，",
  ",",
  "；",
  ";",
  "：",
  ":",
  "！",
  "!",
  "？",
  "?",
  "…",
  "—",
  "–",
  "~",
  "～",
  "_",
  "-",
  "/",
  "／",
  "\\",
  "|",
  "＜",
  "＞",
  "<",
  ">",
]);

const HAN_ONLY_RE = /^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+$/;
const LATIN_TERM_RE = /^[A-Za-z][A-Za-z'’-]*(?: [A-Za-z][A-Za-z'’-]*){0,1}$/;
const HAN_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu;

/** 词条最多几个汉字；超过这个长度就当成句子。 */
export const MAX_TERM_HAN_LENGTH = 4;

/** 上下文只保留这么多字符，既够消歧，也不至于把整页发给模型。 */
export const MAX_CONTEXT_LENGTH = 200;

export function trimEdgeChars(input: string): string {
  let start = 0;
  let end = input.length;
  while (start < end && EDGE_CHARS.has(input[start])) start += 1;
  while (end > start && EDGE_CHARS.has(input[end - 1])) end -= 1;
  return input.slice(start, end);
}

/** 折叠空白、剥掉首尾标点，得到可以查的干净词条。 */
export function normalizeSelection(raw: string): string {
  if (!raw) return "";
  const collapsed = raw.replace(/[\s\u00a0\u3000]+/g, " ").trim();
  // 剥完标点后可能又露出空白（例如「（ 芥蒂 ）」），再收一遍。
  return trimEdgeChars(trimEdgeChars(collapsed)).trim();
}

export function countHan(text: string): number {
  return text.match(HAN_RE)?.length ?? 0;
}

export function isHanOnly(text: string): boolean {
  return HAN_ONLY_RE.test(text);
}

/**
 * 判断划词结果该走哪条路。
 *
 * - 纯汉字且不超过 4 个字 → `zh`；
 * - 一到两个英文词 → `en`；
 * - 其余（整句、带标点、跨段）→ `sentence`。
 */
export function classifyTerm(term: string): DictKind {
  if (!term) return "sentence";
  if (isHanOnly(term)) {
    return countHan(term) <= MAX_TERM_HAN_LENGTH ? "zh" : "sentence";
  }
  if (LATIN_TERM_RE.test(term)) return "en";
  return "sentence";
}

/** 把上下文压成一行、限长；用于 AI 消歧。 */
export function clipContext(context: string, limit = MAX_CONTEXT_LENGTH): string {
  if (!context) return "";
  const collapsed = context.replace(/[\s\u00a0\u3000]+/g, " ").trim();
  if (collapsed.length <= limit) return collapsed;
  return collapsed.slice(0, limit);
}

/** 规范化 + 分类；空词条或整句时返回 `null`（界面不弹词典卡）。 */
export function buildDictQuery(raw: string, context = ""): DictQuery | null {
  const term = normalizeSelection(raw);
  if (!term) return null;
  const kind = classifyTerm(term);
  if (kind === "sentence") return null;
  return { kind, term, raw, context: clipContext(context) };
}

/** 不管分类，只要能查就给一个 query（界面上「强制查词」用）。 */
export function buildForcedDictQuery(raw: string, context = ""): DictQuery | null {
  const term = normalizeSelection(raw);
  if (!term) return null;
  return { kind: classifyTerm(term), term, raw, context: clipContext(context) };
}
