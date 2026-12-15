import {
  hasLocalPinyinData,
  localPinyinFor,
  relatedTermsFor,
  runDictAI,
  runDictLookup,
} from "@/lib/dict/dict-lookup-mobile";
/**
 * 词卡的数据钩子。
 *
 * 打开词卡只跑离线段（本地拼音 + 离线词典），几十毫秒就绪；
 * AI 释义不再自动调用，用户点按钮才发请求（`requestAI`）。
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
  /** 用户主动触发 AI 解释（此时才会调用模型）。 */
  requestAI: () => void;
}

const EMPTY: Omit<DictLookupView, "retry" | "requestAI"> = {
  query: null,
  entries: [],
  loading: false,
  aiStatus: "disabled",
  related: [],
};

function applyOutcome(
  previous: Omit<DictLookupView, "retry" | "requestAI">,
  outcome: DictLookupOutcome,
  options: { merge?: boolean } = {},
): Omit<DictLookupView, "retry" | "requestAI"> {
  // 本地注音词典给的是整词读音，优先级最高，别被离线包的首字回退覆盖。
  const localLocked = previous.pinyinOrigin === "local" && !!previous.pinyin;
  const entries = options.merge
    ? [...previous.entries.filter((entry) => entry.source !== "ai"), ...outcome.entries]
    : outcome.entries;
  const pinyinEntry = localLocked ? null : pickPinyinForTerm(entries, previous.query?.term ?? "");

  return {
    ...previous,
    entries,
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
  const [state, setState] = useState<Omit<DictLookupView, "retry" | "requestAI">>(EMPTY);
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
  const queryRef = useRef<DictQuery | null>(query);
  queryRef.current = query;
  const aiBusy = useRef(false);

  // query 是每次渲染新建的对象，不能进依赖数组；queryKey 已经覆盖了「查的是哪个词」。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 见上
  useEffect(() => {
    aiBusy.current = false;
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
      aiStatus: "disabled",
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
        setState((previous) => ({ ...previous, loading: false }));
      }
    })();

    return () => {
      cancelled = true;
    };
    // sources.offline 变了要重查（用户在设置里开关了来源）；revision 是「重试」按钮。
  }, [queryKey, sources.offline, packStatus, revision]);

  const retry = useCallback(() => setRevision((value) => value + 1), []);

  const requestAI = useCallback(() => {
    const current = queryRef.current;
    if (!current || aiBusy.current) return;
    if (!useDictStore.getState().sources.ai) return;

    aiBusy.current = true;
    const key = `${current.kind}:${current.term}`;
    setState((previous) => ({ ...previous, aiStatus: "loading", aiError: undefined }));

    void (async () => {
      try {
        const outcome = await runDictAI(current, (partial) => {
          if (latestKey.current !== key) return;
          setState((previous) =>
            applyOutcome(previous, { ...partial, offlineDone: true }, { merge: true }),
          );
        });
        if (latestKey.current !== key) return;
        aiBusy.current = false;
        setState((previous) => applyOutcome(previous, outcome, { merge: true }));
      } catch (error) {
        if (latestKey.current !== key) return;
        aiBusy.current = false;
        setState((previous) => ({
          ...previous,
          aiStatus: "error",
          aiError: error instanceof Error ? error.message : String(error),
        }));
      }
    })();
  }, []);

  return { ...state, retry, requestAI };
}
