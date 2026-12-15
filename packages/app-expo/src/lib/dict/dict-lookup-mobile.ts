import { readDictStrings } from "@/lib/ruby/dict-service-mobile";
import { useSettingsStore } from "@/stores";
/**
 * 查词的移动端装配层：把 core 的编排接到本地 SQLite、注音词典和 AI 配置上。
 *
 * core 里只有纯逻辑，这里负责三件带平台色彩的事：
 * 1. 离线包查询（`readai-dict.db`）；
 * 2. 拼音（先看离线包，再看注音词典下载的那份数据）；
 * 3. AI 调用（沿用设置里当前激活的模型，参数固定成「低成本短回答」）。
 */
import { createChatModelFromEndpoint } from "@readai/core/ai/llm-provider";
import {
  type CharPinyinDict,
  DICT_MAX_TOKENS,
  type DictChatInvoker,
  type DictEntry,
  type DictLookupOutcome,
  type DictLookupSources,
  type DictQuery,
  type WordPinyinDict,
  lookupDict,
  lookupWithAI,
  normalizeReverseWord,
  offlineTermCandidates,
  pinyinFromDicts,
  rowToEntry,
} from "@readai/core/dict";
import { useDictStore } from "@readai/core/stores/dict-store";
import { providerRequiresApiKey } from "@readai/core/utils";
import {
  pruneDictCache,
  queryDictEntry,
  queryRelatedTerms,
  queryReverseTerms,
  readDictCache,
  writeDictCache,
} from "./dict-db";

/** 英文反查最多回几条中文词条，多了卡片会变成列表页。 */
const REVERSE_RESULT_LIMIT = 5;

let pinyinDictCache: {
  wordDict: WordPinyinDict | null;
  charDict: CharPinyinDict | null;
} | null = null;

function parseJsonDict<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * 注音词典（pinyin-pro 词表 + 字表，注音功能下载的那份）。
 *
 * 1.9MB 的 JSON，解析一次就够了，之后常驻内存；没下载就是 `null`，不报错。
 */
async function loadPinyinDicts(): Promise<{
  wordDict: WordPinyinDict | null;
  charDict: CharPinyinDict | null;
}> {
  if (pinyinDictCache) return pinyinDictCache;
  try {
    const { wordDict, charDict } = await readDictStrings();
    pinyinDictCache = {
      wordDict: parseJsonDict<WordPinyinDict>(wordDict),
      charDict: parseJsonDict<CharPinyinDict>(charDict),
    };
  } catch {
    pinyinDictCache = { wordDict: null, charDict: null };
  }
  return pinyinDictCache;
}

/** 本地注音数据给出的整词拼音；没有就返回 `undefined`。 */
export async function localPinyinFor(term: string): Promise<string | undefined> {
  const { wordDict, charDict } = await loadPinyinDicts();
  if (!wordDict && !charDict) return undefined;
  return pinyinFromDicts(term, wordDict, charDict);
}

/**
 * 注音数据是否已完整下载（用来区分「没数据」和「数据里没这个词」）。
 *
 * 词库先下、字库后台补：只有词库时，词表里没有的字拼不出读音，
 * 这时提示「拼音数据未下载」比「没有这个词」更接近事实。
 */
export async function hasLocalPinyinData(): Promise<boolean> {
  const { wordDict, charDict } = await loadPinyinDicts();
  return !!(wordDict && charDict);
}

/** 中文词条：整词优先，没有再退回首字（并顺带给出同首字的词，供「相关词」用）。 */
async function offlineChineseEntries(query: DictQuery): Promise<DictEntry[]> {
  for (const term of offlineTermCandidates(query.term, query.kind)) {
    const row = await queryDictEntry(term);
    if (row && row.lang !== "en") return [rowToEntry(row)];
  }
  return [];
}

/** 英文词条：先查 ECDICT 的英→中词条，没有再走 CC-CEDICT 的英文反查表。 */
async function offlineEnglishEntries(query: DictQuery): Promise<DictEntry[]> {
  const exact = await queryDictEntry(normalizeReverseWord(query.term));
  if (exact && exact.lang === "en") return [rowToEntry(exact)];

  const terms = await queryReverseTerms(normalizeReverseWord(query.term));
  if (!terms.length) return [];

  const picked: DictEntry[] = [];
  for (const term of terms.slice(0, REVERSE_RESULT_LIMIT)) {
    const row = await queryDictEntry(term);
    if (row && row.lang !== "en") picked.push(rowToEntry(row));
  }
  return picked;
}

/** 相关词：同一首字开头的短词条（`霰` → `霰弹枪` `霰粒肿`）。 */
export async function relatedTermsFor(term: string): Promise<string[]> {
  const first = [...term][0];
  if (!first) return [];
  try {
    const terms = await queryRelatedTerms(first, 6);
    return terms.filter((candidate) => candidate !== term);
  } catch {
    return [];
  }
}

async function offlineEntriesFor(query: DictQuery): Promise<DictEntry[]> {
  const store = useDictStore.getState();
  if (store.packStatus !== "ready" || store.entryCount === 0) return [];
  return query.kind === "en" ? offlineEnglishEntries(query) : offlineChineseEntries(query);
}

function asInvoker(chat: { invoke: (messages: unknown) => Promise<unknown> }): DictChatInvoker {
  return {
    invoke: (messages) => chat.invoke(messages),
  };
}

/**
 * 用设置里当前激活的端点做一次短回答。
 *
 * 没有端点、没有 key、没有模型都返回 `null`（卡片据此显示「未配置模型」，
 * 而不是抛一串报错）。
 */
async function resolveAIInvoker(): Promise<DictChatInvoker | null> {
  try {
    const settings = useSettingsStore.getState();
    const endpointId = settings.aiConfig.activeEndpointId;
    const endpoint = await settings.getEndpointById(endpointId);
    if (!endpoint) return null;
    if (providerRequiresApiKey(endpoint.provider) && !endpoint.apiKey) return null;

    let model = settings.aiConfig.activeModel;
    if (!model || (endpoint.models.length > 0 && !endpoint.models.includes(model))) {
      model = endpoint.models[0];
    }
    if (!model) return null;

    // 划词只需要几句释义，但推理模型会先思考：预算给少了 JSON 会被截断。
    const chat = await createChatModelFromEndpoint(endpoint, model, {
      streaming: false,
      temperature: 0,
      maxTokens: DICT_MAX_TOKENS,
    });
    return asInvoker(chat as unknown as { invoke: (messages: unknown) => Promise<unknown> });
  } catch (error) {
    console.warn("[dict] AI invoker unavailable:", error);
    return null;
  }
}

export async function aiLookupEntry(query: DictQuery): Promise<DictEntry> {
  const invoker = await resolveAIInvoker();
  if (!invoker) throw new Error("未配置 AI 模型");
  // 隐私开关：关掉后只发词条，不发所在句子。
  const sendContext = useSettingsStore.getState().readSettings.dictSendContext !== false;
  const payload = sendContext ? query : { ...query, context: "" };
  return lookupWithAI(payload, invoker);
}

/** 当前启用的离线来源（离线包没装时自动关掉，避免每次查词都空跑一次 SQL）。 */
export function currentSources(): DictLookupSources {
  const store = useDictStore.getState();
  const offlineReady = store.packStatus === "ready" && store.entryCount > 0;
  return { offline: store.sources.offline && offlineReady, ai: store.sources.ai };
}

const cacheDeps = {
  cacheGet: readDictCache,
  cachePut: async (term: string, entry: DictEntry) => {
    await writeDictCache(term, entry);
    void pruneDictCache().catch(() => {});
  },
};

/**
 * 打开词卡时跑的离线查询：只查离线包，不自动调用 AI。
 * AI 要用户点按钮，走下面的 `runDictAI`。
 */
export async function runDictLookup(
  query: DictQuery,
  onPartial?: (outcome: DictLookupOutcome) => void,
): Promise<DictLookupOutcome> {
  const sources = { ...currentSources(), ai: false };
  return lookupDict(
    query,
    {
      sources,
      offline: async (q) => offlineEntriesFor(q),
      ai: aiLookupEntry,
      ...cacheDeps,
    },
    { onPartial },
  );
}

/** 用户主动点「AI 解释」时调用；有缓存就直接返回缓存。 */
export async function runDictAI(
  query: DictQuery,
  onPartial?: (outcome: DictLookupOutcome) => void,
): Promise<DictLookupOutcome> {
  const store = useDictStore.getState();
  if (!store.sources.ai) {
    return { entries: [], aiStatus: "disabled", offlineDone: true };
  }
  return lookupDict(
    query,
    {
      sources: { offline: false, ai: true },
      ai: aiLookupEntry,
      ...cacheDeps,
    },
    { onPartial },
  );
}
