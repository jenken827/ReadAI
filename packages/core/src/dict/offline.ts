/**
 * 离线词典包的行级解析。
 *
 * 包里只有数据、没有逻辑：一行 `E` 是词条，一行 `R` 是英文反查。
 * 数据库读写留在各端（`expo-sqlite` / 桌面 SQL），这里只做纯函数，
 * 方便单测，也方便以后换存储（比如桌面端先用 JSON shard）。
 */

import type { DictEntry, DictKind } from "./types";

/**
 * `Z` / `E` 行：词条、语言、拼音/音标、中文释义、英文释义。
 * 释义之间用「；」分隔；`lang` 为 `zh` 的条目 `pinyin` 有值，`en` 的用 `phonetic`。
 */
export interface OfflineEntryRow {
  term: string;
  lang?: "zh" | "en" | null;
  pinyin?: string | null;
  phonetic?: string | null;
  zh?: string | null;
  en?: string | null;
}

/** 一条词条最多展示几条释义。 */
export const OFFLINE_MAX_DEFS = 6;

/** 英文反查最多带出几个候选词条。 */
export const REVERSE_MAX_TERMS = 8;

/** 释义串拆成多条；顺带去掉空串与结尾的分号。 */
export function splitDefs(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split("；")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, OFFLINE_MAX_DEFS);
}

export function rowToEntry(row: OfflineEntryRow): DictEntry {
  const pinyin = row.pinyin?.trim();
  const phonetic = row.phonetic?.trim();
  return {
    term: row.term,
    source: "offline",
    ...(pinyin ? { pinyin, pinyinOrigin: "offline" as const } : {}),
    ...(phonetic ? { phonetic } : {}),
    defs: splitDefs(row.zh),
    en: splitDefs(row.en),
  };
}

/** 反查行里存的是「空格分隔的词条」，返回去重后的候选。 */
export function splitReverseTerms(
  cell: string | null | undefined,
  limit = REVERSE_MAX_TERMS,
): string[] {
  if (!cell) return [];
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const term of cell.split(/\s+/)) {
    const trimmed = term.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    terms.push(trimmed);
    if (terms.length >= limit) break;
  }
  return terms;
}

/** 查词计划：先查整条，查不到再用首字兜底（`霰弹枪` 不在包里时给「霰」）。 */
export function offlineTermCandidates(term: string, kind: DictKind): string[] {
  if (kind !== "zh" || term.length <= 1) return [term];
  const first = [...term][0];
  return first && first !== term ? [term, first] : [term];
}

/** 英文词条统一小写后查反查表。 */
export function normalizeReverseWord(term: string): string {
  return term.trim().toLowerCase();
}
