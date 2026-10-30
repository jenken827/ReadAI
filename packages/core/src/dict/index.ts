export type {
  DictEntry,
  DictExample,
  DictKind,
  DictQuery,
  DictSource,
} from "./types";

export {
  MAX_CONTEXT_LENGTH,
  MAX_TERM_HAN_LENGTH,
  buildDictQuery,
  buildForcedDictQuery,
  classifyTerm,
  clipContext,
  countHan,
  isHanOnly,
  normalizeSelection,
  trimEdgeChars,
} from "./normalize";

export type { CharPinyinDict, WordPinyinDict } from "./pinyin";
export {
  mergeReadings,
  pinyinFromDicts,
  pinyinToToneMarks,
  syllableToToneMark,
} from "./pinyin";

export type { OfflineEntryRow } from "./offline";
export {
  OFFLINE_MAX_DEFS,
  REVERSE_MAX_TERMS,
  normalizeReverseWord,
  offlineTermCandidates,
  rowToEntry,
  splitDefs,
  splitReverseTerms,
} from "./offline";

export type { DictAIResponse, DictChatInvoker } from "./ai-dict";
export {
  DICT_MAX_TOKENS,
  DICT_SYSTEM_PROMPT,
  MAX_DEFS,
  MAX_DEF_LENGTH,
  MAX_EXAMPLE_LENGTH,
  buildDictUserPrompt,
  describeUnusableResponse,
  dictResponseSchema,
  extractJsonPayload,
  lookupWithAI,
  parseDictResponse,
  responseToText,
  sanitizeExample,
  toDictEntry,
} from "./ai-dict";

export type {
  DictAIStatus,
  DictLookupDeps,
  DictLookupOutcome,
  DictLookupSources,
} from "./lookup";
export { dictCacheKey, lookupDict, pickPinyin, pickPinyinForTerm } from "./lookup";

export type { DictPackManifest } from "./pack-meta";
export {
  DICT_PACK_FILENAME,
  DICT_PACK_FORMAT,
  DICT_PACK_LICENSE,
  DICT_PACK_MANIFEST_FILENAME,
  DICT_PACK_MANIFEST_URL,
  DICT_PACK_SIZE_HINT,
  DICT_PACK_SOURCE_NAME,
  DICT_PACK_SOURCE_URL,
  DICT_PACK_TAG,
  DICT_PACK_URL,
} from "./pack-meta";
