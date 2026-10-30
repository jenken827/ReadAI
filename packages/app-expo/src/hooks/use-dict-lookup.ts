import {
  hasLocalPinyinData,
  localPinyinFor,
  relatedTermsFor,
  runDictLookup,
} from "@/lib/dict/dict-lookup-mobile";
/**
 * 词卡的数据钩子。
 *
 * 状态是分段的，因为查词本来就分两段：本地拼音与离线释义几十毫秒就绪，
 * AI 释义要一到几秒。卡片先渲染前者，后者到了再补一块 —— 不让用户看空白等模型。
 */
import {
  type DictAIStatus,
  type DictEntry,
  type DictLookupOutcome,
  type DictQuery,
  buildDictQuery,
  normalizeSelection,
  pickPinyinForTerm,
} from "@readai/core/dict";
import { useDictStore } from "@readai/core/stores/dict-store";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface DictSelectionInput {
  text: string;
  context?: string;
}

export interface DictLookupView {
  query: DictQuery | null;
  /** 词条拼音；来源见 `pinyinOrigin`。 */
  pinyin?: string;
  pinyinOrigin?: DictEntry["pinyinOrigin"];
  entries: DictEntry[];
  /** 离线段是否还在跑。 */
  loading: boolean;
  /** `idle` = 没发出请求，`loading` = AI 正在查。 */
  aiStatus: DictAIStatus | "loading";
  aiError?: string;
  /** 拼音缺的原因：注音数据没下载 / 数据里没这个词。 */
  pinyinMissing?: "data" | "term";
  /** 同首字的相关词，点一下可以接着查。 */
  related: string[];
  retry: () => void;
}

const EMPTY: Omit<DictLookupView, "retry"> = {
  query: null,
  entries: [],
  loading: false,
  aiStatus: "disabled",
  related: [],
};

function applyOutcome(
  previous: Omit<DictLookupView, "retry">,
  outcome: DictLookupOutcome,
): Omit<DictLookupView, "retry"> {
  // 本地注音词典给的是整词读音，优先级最高，别被离线包的首字回退覆盖。
  const localLocked = previous.pinyinOrigin === "local" && !!previous.pinyin;
  const pinyinEntry = localLocked
    ? null
    : pickPinyinForTerm(outcome.entries, previous.query?.term ?? "");

  return {
    ...previous,
    entries: outcome.entries,
    pinyin: localLocked ? previous.pinyin : (pinyinEntry?.pinyin ?? previous.pinyin),
    pinyinOrigin: localLocked
      ? previous.pinyinOrigin
      : (pinyinEntry?.pinyinOrigin ?? previous.pinyinOrigin),
    aiStatus: outcome.aiStatus,
    aiError: outcome.aiError,
  };
}

/**
 * @param selection 选中的原文与所在段落；为空表示卡片没开
 * @param enabled   关掉时不做任何查询（设置里关闭自动查词、或卡片已关）
 */
export function useDictLookup(
  selection: DictSelectionInput | null,
  enabled: boolean,
): DictLookupView {
  const [state, setState] = useState<Omit<DictLookupView, "retry">>(EMPTY);
  const [revision, setRevision] = useState(0);
  const sources = useDictStore((store) => store.sources);
  const packStatus = useDictStore((store) => store.packStatus);

  const query = useMemo(() => {
    if (!enabled || !selection) return null;
    return buildDictQuery(selection.text, selection.context ?? "");
  }, [enabled, selection]);

  const queryKey = query ? `${query.kind}:${query.term}` : "";
  const latestKey = useRef(queryKey);
  latestKey.current = queryKey;

  // query 是每次渲染新建的对象，不能进依赖数组；queryKey 已经覆盖了「查的是哪个词」。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 见上
  useEffect(() => {
    if (!query) {
      setState(EMPTY);
      return;
    }

    let cancelled = false;
    const key = `${query.kind}:${query.term}`;
    const stillCurrent = () => !cancelled && latestKey.current === key;

    setState({
      query,
      entries: [],
      loading: true,
      aiStatus: sources.ai ? "loading" : "disabled",
      related: [],
    });

    void (async () => {
      // 本地注音是同步可得的，先让拼音出来，别等 SQLite。
      const localPinyin =
        query.kind === "zh" ? await localPinyinFor(normalizeSelection(query.term)) : undefined;
      if (stillCurrent() && localPinyin) {
        setState((previous) => ({
          ...previous,
          pinyin: previous.pinyin ?? localPinyin,
          pinyinOrigin: previous.pinyinOrigin ?? "local",
          pinyinMissing: undefined,
        }));
      } else if (stillCurrent() && query.kind === "zh") {
        const hasData = await hasLocalPinyinData();
        if (stillCurrent()) {
          setState((previous) => ({
            ...previous,
            pinyinMissing: hasData ? "term" : "data",
          }));
        }
      }

      try {
        const outcome = await runDictLookup(query, (partial) => {
          if (!stillCurrent()) return;
          setState((previous) => ({
            ...applyOutcome(previous, partial),
            loading: !partial.offlineDone,
          }));
        });
        if (!stillCurrent()) return;

        setState((previous) => ({ ...applyOutcome(previous, outcome), loading: false }));

        if (query.kind === "zh") {
          const related = await relatedTermsFor(query.term);
          if (stillCurrent()) setState((previous) => ({ ...previous, related }));
        }
      } catch (error) {
        if (!stillCurrent()) return;
        setState((previous) => ({
          ...previous,
          loading: false,
          aiStatus: "error",
          aiError: error instanceof Error ? error.message : String(error),
        }));
      }
    })();

    return () => {
      cancelled = true;
    };
    // sources 变了要重查（用户在设置里开关了来源）；revision 是「重试」按钮。
  }, [queryKey, sources.ai, sources.offline, packStatus, revision]);

  const retry = useCallback(() => setRevision((value) => value + 1), []);

  return { ...state, retry };
}
