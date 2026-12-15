import { describe, expect, it, vi } from "vitest";
import {
  buildDictUserPrompt,
  describeUnusableResponse,
  extractJsonPayload,
  lookupWithAI,
  parseDictResponse,
  responseToText,
  toDictEntry,
} from "../ai-dict";
import { dictCacheKey, lookupDict, pickPinyin, pickPinyinForTerm } from "../lookup";
import {
  normalizeReverseWord,
  offlineTermCandidates,
  rowToEntry,
  splitDefs,
  splitReverseTerms,
} from "../offline";
import type { DictEntry, DictQuery } from "../types";

const query: DictQuery = {
  kind: "zh",
  term: "霰",
  raw: "霰",
  context: "冰霰如同白色的米粒",
};

describe("offline rows", () => {
  it("splits definitions on the full-width semicolon", () => {
    expect(splitDefs("graupel；snow pellet；；soft hail")).toEqual([
      "graupel",
      "snow pellet",
      "soft hail",
    ]);
    expect(splitDefs(null)).toEqual([]);
  });

  it("maps a database row to a dictionary entry", () => {
    const entry = rowToEntry({
      term: "霰",
      lang: "zh",
      pinyin: "xiàn",
      zh: "冰粒；软雹",
      en: "graupel；soft hail",
    });
    expect(entry).toMatchObject({
      term: "霰",
      source: "offline",
      pinyin: "xiàn",
      pinyinOrigin: "offline",
      defs: ["冰粒", "软雹"],
      en: ["graupel", "soft hail"],
    });
  });

  it("keeps the phonetic of an English row", () => {
    const entry = rowToEntry({
      term: "apple",
      lang: "en",
      phonetic: "ˈæpl",
      zh: "苹果",
      en: "fruit with red or yellow skin",
    });
    expect(entry).toMatchObject({
      term: "apple",
      source: "offline",
      phonetic: "ˈæpl",
      defs: ["苹果"],
      en: ["fruit with red or yellow skin"],
    });
    expect(entry.pinyin).toBeUndefined();
  });

  it("caps the reverse candidate list and dedupes", () => {
    expect(splitReverseTerms("银行 岸 银行 存款", 3)).toEqual(["银行", "岸", "存款"]);
    expect(splitReverseTerms(null)).toEqual([]);
    expect(normalizeReverseWord("  Bank ")).toBe("bank");
  });

  it("plans a first-character fallback for unknown words", () => {
    expect(offlineTermCandidates("霰弹枪", "zh")).toEqual(["霰弹枪", "霰"]);
    expect(offlineTermCandidates("霰", "zh")).toEqual(["霰"]);
    expect(offlineTermCandidates("bank", "en")).toEqual(["bank"]);
  });
});

describe("AI response parsing", () => {
  it("strips markdown fences and trailing prose", () => {
    const text = '```json\n{"defs":["小冰粒"],"en":["graupel"]}\n```\n以上。';
    expect(parseDictResponse(text)).toMatchObject({ defs: ["小冰粒"], en: ["graupel"] });
  });

  it("rejects responses that are not the expected shape", () => {
    expect(parseDictResponse("抱歉，我不能")).toBeNull();
    expect(parseDictResponse('{"defs":"不是数组"}')).toBeNull();
    expect(parseDictResponse('{"defs":[]}')).toEqual({ defs: [] });
  });

  it("truncates long definitions and drops empties", () => {
    const entry = toDictEntry("霰", {
      defs: ["  ", "很长的释义".repeat(30), "小冰粒"],
      en: ["graupel"],
      pos: ["名"],
    });
    expect(entry?.defs).toHaveLength(2);
    expect(entry?.defs?.[0].length).toBeLessThanOrEqual(80);
    expect(entry?.pos).toEqual(["名"]);
  });

  it("returns null when the model gives nothing usable", () => {
    expect(toDictEntry("霰", { defs: [], en: [] })).toBeNull();
  });

  it("drops an example that just copies the whole context", () => {
    const context = "冰霰如同白色的米粒，落在瓦上簌簌作响，屋外一片灰白，远近的树都裹着薄冰。";
    const entry = toDictEntry("霰", { defs: ["小冰粒"], example: { text: context } }, context);
    expect(entry?.example).toBeUndefined();
  });

  it("keeps a short example that really appears in the context", () => {
    const context = "冰霰如同白色的米粒，落在瓦上簌簌作响。";
    const entry = toDictEntry(
      "霰",
      { defs: ["小冰粒"], example: { text: "冰霰如同白色的米粒", source: "上下文" } },
      context,
    );
    expect(entry?.example).toMatchObject({ text: "冰霰如同白色的米粒", source: "上下文" });
  });

  it("drops an invented example when the context is available", () => {
    const entry = toDictEntry(
      "霰",
      { defs: ["小冰粒"], example: { text: "天上下起了霰。" } },
      "冰霰如同白色的米粒。",
    );
    expect(entry?.example).toBeUndefined();
  });

  it("reads both string and block-array message contents", () => {
    expect(responseToText({ content: "abc" })).toBe("abc");
    expect(responseToText({ content: [{ text: "a" }, { text: "b" }] })).toBe("ab");
    expect(responseToText(null)).toBe("");
  });

  it("falls back to reasoning_content when content is empty", () => {
    expect(
      responseToText({
        content: "",
        additional_kwargs: { reasoning_content: '{"defs":["小冰粒"]}' },
      }),
    ).toBe('{"defs":["小冰粒"]}');
  });

  it("skips schema examples left in the reasoning before the real JSON", () => {
    const text = [
      '思考：要按 {"pinyin":string,"defs":string[]} 这个形状输出。',
      '最终：{"pinyin":"xiàn","defs":["空中降落的白色不透明小冰粒"],"en":["graupel"]}',
    ].join("\n");
    expect(extractJsonPayload(text)).toBe(
      '{"pinyin":"xiàn","defs":["空中降落的白色不透明小冰粒"],"en":["graupel"]}',
    );
  });

  it("keeps braces that live inside JSON strings", () => {
    const text = '{"defs":["含 } 和 { 的释义"],"en":["x"]}';
    expect(extractJsonPayload(text)).toBe(text);
  });

  it("explains why a response was unusable", () => {
    expect(
      describeUnusableResponse({ response_metadata: { finish_reason: "length" } }, ""),
    ).toMatch(/截断/);
    expect(
      describeUnusableResponse({ response_metadata: { finish_reason: "stop" } }, "  "),
    ).toMatch(/没有返回内容/);
    expect(describeUnusableResponse({}, "no json here")).toBe("AI 返回的内容不是可用的词条");
  });
});

describe("AI prompt", () => {
  it("asks for JSON only and caps the number of senses", () => {
    const prompt = buildDictUserPrompt(query);
    expect(prompt).toContain("词条：霰");
    expect(prompt).toContain("上下文：冰霰如同白色的米粒");
    expect(prompt).toContain("最多 2 条");
    expect(prompt).toContain("不要分析");
  });

  it("swaps instructions for english terms", () => {
    const prompt = buildDictUserPrompt({ ...query, kind: "en", term: "graupel" });
    expect(prompt).toContain("英文同义释义");
  });
});

describe("lookupWithAI", () => {
  it("invokes the model and returns a parsed entry", async () => {
    const invoke = vi.fn(async (_messages: Array<[string, string]>) => ({
      content: '{"defs":["小冰粒"],"pinyin":"xiàn"}',
    }));
    const entry = await lookupWithAI(query, { invoke });
    expect(entry.defs).toEqual(["小冰粒"]);
    expect(invoke).toHaveBeenCalledTimes(1);
    const messages = invoke.mock.calls[0]?.[0];
    expect(messages?.[0]?.[0]).toBe("system");
  });

  it("throws when the model returns unusable content", async () => {
    await expect(
      lookupWithAI(query, { invoke: async () => ({ content: "no json here" }) }),
    ).rejects.toThrow(/不是可用的词条/);
  });
});

describe("pickPinyinForTerm", () => {
  it("ignores the first-character fallback entry", () => {
    const fallback: DictEntry = {
      term: "霰",
      source: "offline",
      pinyin: "xiàn",
      pinyinOrigin: "offline",
      en: ["graupel"],
    };
    expect(pickPinyinForTerm([fallback], "霰弹枪")).toBeNull();
  });

  it("uses the entry that matches the whole term", () => {
    const fallback: DictEntry = {
      term: "霰",
      source: "offline",
      pinyin: "xiàn",
      pinyinOrigin: "offline",
    };
    const exact: DictEntry = {
      term: "霰弹枪",
      source: "ai",
      pinyin: "xiàn dàn qiāng",
      pinyinOrigin: "ai",
    };
    expect(pickPinyinForTerm([fallback, exact], "霰弹枪")?.pinyin).toBe("xiàn dàn qiāng");
  });
});

describe("lookupDict", () => {
  const offlineEntry: DictEntry = {
    term: "霰",
    source: "offline",
    pinyin: "xiàn",
    pinyinOrigin: "offline",
    en: ["graupel"],
  };
  const aiEntry: DictEntry = {
    term: "霰",
    source: "ai",
    defs: ["小冰粒"],
    pinyin: "xiàn",
    pinyinOrigin: "ai",
  };

  it("returns offline and ai blocks side by side", async () => {
    const outcome = await lookupDict(query, {
      sources: { offline: true, ai: true },
      offline: async () => [offlineEntry],
      ai: async () => aiEntry,
      cachePut: async () => {},
    });
    expect(outcome.entries.map((entry) => entry.source)).toEqual(["offline", "ai"]);
    expect(outcome.aiStatus).toBe("ready");
  });

  it("skips the model when the cache has the entry", async () => {
    const ai = vi.fn(async () => aiEntry);
    const outcome = await lookupDict(query, {
      sources: { offline: true, ai: true },
      offline: async () => [offlineEntry],
      cacheGet: async () => aiEntry,
      ai,
    });
    expect(ai).not.toHaveBeenCalled();
    expect(outcome.aiStatus).toBe("cached");
  });

  it("keeps the offline block when the model fails", async () => {
    const outcome = await lookupDict(query, {
      sources: { offline: true, ai: true },
      offline: async () => [offlineEntry],
      ai: async () => {
        throw new Error("401");
      },
    });
    expect(outcome.entries).toHaveLength(1);
    expect(outcome.aiStatus).toBe("error");
    expect(outcome.aiError).toBe("401");
  });

  it("keeps the offline block when the offline query throws elsewhere", async () => {
    const outcome = await lookupDict(query, {
      sources: { offline: true, ai: false },
      offline: async () => {
        throw new Error("db locked");
      },
    });
    expect(outcome.entries).toEqual([]);
    expect(outcome.aiStatus).toBe("disabled");
  });

  it("ignores both sources when they are switched off", async () => {
    const outcome = await lookupDict(query, { sources: { offline: false, ai: false } });
    expect(outcome.entries).toEqual([]);
    expect(outcome.aiStatus).toBe("disabled");
  });

  it("uses a term-only cache key", () => {
    expect(dictCacheKey("霰", "ai")).toBe("ai:霰");
  });

  it("picks pinyin by origin priority", () => {
    const local: DictEntry = {
      term: "霰",
      source: "offline",
      pinyin: "xiàn",
      pinyinOrigin: "local",
    };
    expect(pickPinyin([aiEntry, offlineEntry, local])).toBe(local);
    expect(pickPinyin([aiEntry])).toBe(aiEntry);
    expect(pickPinyin([])).toBeNull();
  });
});
