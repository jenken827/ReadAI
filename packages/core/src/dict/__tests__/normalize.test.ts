import { describe, expect, it } from "vitest";
import {
  buildDictQuery,
  buildForcedDictQuery,
  classifyTerm,
  clipContext,
  countHan,
  isHanOnly,
  normalizeSelection,
  trimEdgeChars,
} from "../normalize";

describe("normalizeSelection", () => {
  it("strips wrapping punctuation and quotes", () => {
    expect(normalizeSelection("「芥蒂」")).toBe("芥蒂");
    expect(normalizeSelection("《红楼梦》。")).toBe("红楼梦");
    expect(normalizeSelection("（ 芥蒂 ）")).toBe("芥蒂");
    expect(normalizeSelection("  ...赧然！ ")).toBe("赧然");
  });

  it("collapses newlines and inner whitespace from cross-line selection", () => {
    expect(normalizeSelection("空中水蒸气\n  遇冷")).toBe("空中水蒸气 遇冷");
  });

  it("keeps inner hyphens and apostrophes of English terms", () => {
    expect(normalizeSelection("well-known")).toBe("well-known");
    expect(normalizeSelection("don't")).toBe("don't");
  });

  it("returns empty string for punctuation-only input", () => {
    expect(normalizeSelection("——")).toBe("");
    expect(normalizeSelection("   ")).toBe("");
  });
});

describe("trimEdgeChars", () => {
  it("only trims the edges, never the middle", () => {
    expect(trimEdgeChars("。甲乙，丙。")).toBe("甲乙，丙");
  });
});

describe("classifyTerm", () => {
  it("treats 1-4 han characters as a word", () => {
    expect(classifyTerm("霰")).toBe("zh");
    expect(classifyTerm("芥蒂")).toBe("zh");
    expect(classifyTerm("哀江南赋")).toBe("zh");
  });

  it("treats longer chinese text as a sentence", () => {
    expect(classifyTerm("冰霰如同白色的米粒")).toBe("sentence");
  });

  it("treats one or two latin words as english", () => {
    expect(classifyTerm("graupel")).toBe("en");
    expect(classifyTerm("give up")).toBe("en");
    expect(classifyTerm("ice cream cone")).toBe("sentence");
  });

  it("treats mixed text as a sentence", () => {
    expect(classifyTerm("霰 graupel")).toBe("sentence");
    expect(classifyTerm("，")).toBe("sentence");
  });
});

describe("buildDictQuery", () => {
  it("returns null for sentences so the caller falls back to the toolbar", () => {
    expect(buildDictQuery("冰霰如同白色的米粒，一把把地撒到我的脖子里。")).toBeNull();
    expect(buildDictQuery("——")).toBeNull();
  });

  it("carries the clipped context and the raw selection", () => {
    const query = buildDictQuery("「芥蒂」", "而心境之芥蒂未忘。此处拔除不净，恐石去而草复生矣。");
    expect(query).not.toBeNull();
    expect(query?.term).toBe("芥蒂");
    expect(query?.kind).toBe("zh");
    expect(query?.raw).toBe("「芥蒂」");
    expect(query?.context).toContain("此处拔除不净");
  });
});

describe("buildForcedDictQuery", () => {
  it("still returns a query for long selections", () => {
    const query = buildForcedDictQuery("能轻富贵，不能轻一轻富贵之心");
    expect(query?.kind).toBe("sentence");
    expect(query?.term).toContain("能轻富贵");
  });
});

describe("clipContext", () => {
  it("collapses whitespace and enforces the limit", () => {
    const clipped = clipContext("  一行\n 两行  三行  ", 5);
    expect(clipped).toBe("一行 两行");
    expect(clipContext("短文本")).toBe("短文本");
  });
});

describe("han helpers", () => {
  it("counts and detects han only text", () => {
    expect(countHan("芥蒂abc")).toBe(2);
    expect(isHanOnly("芥蒂")).toBe(true);
    expect(isHanOnly("芥蒂abc")).toBe(false);
  });
});
