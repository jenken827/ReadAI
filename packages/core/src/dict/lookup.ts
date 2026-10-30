/**
 * 查词编排：离线包 → 缓存 → AI。
 *
 * 依赖全部注入（离线查询、缓存读写、AI 调用），所以这里没有平台 API，
 * 移动端、桌面端、单测共用同一条链路。
 *
 * 关键点是**分段回调**：离线部分几十毫秒就能出（拼音 + 英文释义），
 * AI 要一到几秒。卡片不能让用户盯着空气等 AI，所以每一段算完就 `onPartial` 一次，
 * 界面按段渲染，慢的那段到了再补上。
 */

import type { DictEntry, DictQuery, DictSource } from "./types";

export interface DictLookupSources {
  offline: boolean;
  ai: boolean;
}

export interface DictLookupDeps {
  sources: DictLookupSources;
  /** 离线包查询；返回多条（英文反查会命中多个中文词条）。 */
  offline?: (query: DictQuery) => Promise<DictEntry[] | null>;
  cacheGet?: (term: string, source: DictSource) => Promise<DictEntry | null>;
  cachePut?: (term: string, entry: DictEntry) => Promise<void>;
  ai?: (query: DictQuery) => Promise<DictEntry>;
}

export type DictAIStatus = "disabled" | "cached" | "ready" | "error";

export interface DictLookupOutcome {
  entries: DictEntry[];
  aiStatus: DictAIStatus;
  aiError?: string;
  /** 离线阶段是否已经跑完（AI 还在路上的时候，界面据此区分「查完了」和「正在查」）。 */
  offlineDone: boolean;
}

/** 缓存键：只认词条，不认上下文（带上下文的结果不该复用）。 */
export function dictCacheKey(term: string, source: DictSource): string {
  return `${source}:${term}`;
}

const PINYIN_PRIORITY: Record<NonNullable<DictEntry["pinyinOrigin"]>, number> = {
  local: 0,
  offline: 1,
  ai: 2,
};

/**
 * 只认词条完全一致的结果。
 *
 * 离线包对查不到的词会退回首字（`霰弹枪` → `霰`），那条拼音只能标注「霰」，
 * 不能拿来给整个词条注音，否则卡片上只有第一个字有拼音。
 */
export function pickPinyinForTerm(entries: readonly DictEntry[], term: string): DictEntry | null {
  if (!term) return null;
  return pickPinyin(entries.filter((entry) => entry.term === term));
}

/** 多来源里挑一个拼音：本地注音 > 离线包 > AI。 */
export function pickPinyin(entries: readonly DictEntry[]): DictEntry | null {
  let best: DictEntry | null = null;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    if (!entry.pinyin) continue;
    const rank = PINYIN_PRIORITY[entry.pinyinOrigin ?? "ai"];
    if (rank < bestRank) {
      best = entry;
      bestRank = rank;
    }
  }
  return best;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface DictLookupOptions {
  /** 每算完一段回调一次（离线段、AI 段）。 */
  onPartial?: (outcome: DictLookupOutcome) => void;
}

/**
 * 跑一次完整查词。
 *
 * 离线失败不阻断 AI，AI 失败也不影响已经拿到的离线结果 —— 卡片永远有东西可显示。
 */
export async function lookupDict(
  query: DictQuery,
  deps: DictLookupDeps,
  options: DictLookupOptions = {},
): Promise<DictLookupOutcome> {
  const entries: DictEntry[] = [];
  let aiStatus: DictAIStatus = "disabled";
  let aiError: string | undefined;
  let offlineDone = false;

  const outcome = (): DictLookupOutcome => ({
    entries: [...entries],
    aiStatus,
    ...(aiError ? { aiError } : {}),
    offlineDone,
  });

  if (deps.sources.offline && deps.offline) {
    try {
      const offlineEntries = await deps.offline(query);
      if (offlineEntries?.length) entries.push(...offlineEntries);
    } catch (error) {
      console.warn("[dict] offline lookup failed:", messageOf(error));
    }
  }
  offlineDone = true;
  options.onPartial?.(outcome());

  if (deps.sources.ai && deps.ai) {
    let cached: DictEntry | null = null;
    if (deps.cacheGet) {
      try {
        cached = await deps.cacheGet(query.term, "ai");
      } catch (error) {
        console.warn("[dict] cache read failed:", messageOf(error));
      }
    }

    if (cached) {
      entries.push(cached);
      aiStatus = "cached";
    } else {
      try {
        const entry = await deps.ai(query);
        entries.push(entry);
        aiStatus = "ready";
        if (deps.cachePut) {
          try {
            await deps.cachePut(query.term, entry);
          } catch (error) {
            console.warn("[dict] cache write failed:", messageOf(error));
          }
        }
      } catch (error) {
        aiStatus = "error";
        aiError = messageOf(error);
      }
    }
    options.onPartial?.(outcome());
  }

  return outcome();
}
