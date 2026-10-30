import { describe, expect, it } from "vitest";
import {
  mergeReadings,
  pinyinFromDicts,
  pinyinToToneMarks,
  syllableToToneMark,
} from "../pinyin";

describe("syllableToToneMark", () => {
  it("places the tone mark where pinyin rules require it", () => {
    expect(syllableToToneMark("xian4")).toBe("xiàn");
    expect(syllableToToneMark("ni3")).toBe("nǐ");
    expect(syllableToToneMark("hao3")).toBe("hǎo");
    expect(syllableToToneMark("hui4")).toBe("huì");
    expect(syllableToToneMark("xing2")).toBe("xíng");
    expect(syllableToToneMark("jie4")).toBe("jiè");
  });

  it("handles the ou and ü special cases", () => {
    expect(syllableToToneMark("ou3")).toBe("ǒu");
    expect(syllableToToneMark("jiu3")).toBe("jiǔ");
    expect(syllableToToneMark("lu:4")).toBe("lǜ");
    expect(syllableToToneMark("nu:3")).toBe("nǚ");
  });

  it("leaves neutral tone and unknown syllables alone", () => {
    expect(syllableToToneMark("de5")).toBe("de");
    expect(syllableToToneMark("de0")).toBe("de");
    expect(syllableToToneMark("er")).toBe("er");
  });
});

describe("pinyinToToneMarks", () => {
  it("converts a multi-syllable reading keeping syllable spacing", () => {
    expect(pinyinToToneMarks("yin2 hang2")).toBe("yín háng");
    expect(pinyinToToneMarks("jie4 di4")).toBe("jiè dì");
    expect(pinyinToToneMarks("  ")).toBe("");
  });
});

describe("mergeReadings", () => {
  it("dedupes and joins polyphonic readings", () => {
    expect(mergeReadings(["hǎo", "hào", "hǎo"])).toBe("hǎo；hào");
    expect(mergeReadings([])).toBe("");
  });
});

describe("pinyinFromDicts", () => {
  const wordDict = {
    银行: ["yín háng", 1e-6] as [string, number],
    行: ["xíng", 1e-5] as [string, number],
  };
  const charDict = { 银: "yín", 行: "xíng", 霰: "xiàn" };

  it("prefers the word level entry, which disambiguates polyphones", () => {
    expect(pinyinFromDicts("银行", wordDict, charDict)).toBe("yín háng");
  });

  it("prefers the character table reading for polyphones", () => {
    const polyphoneWordDict = {
      霰: ["xiàn", 1e-6] as [string, number],
      弹: ["tán", 1e-5] as [string, number],
      枪: ["qiāng", 1e-5] as [string, number],
    };
    const polyphoneCharDict = { 弹: "dàn", 枪: "qiāng" };
    expect(pinyinFromDicts("霰弹枪", polyphoneWordDict, polyphoneCharDict)).toBe(
      "xiàn dàn qiāng",
    );
  });

  it("uses the longest phrase match before falling back to single characters", () => {
    const phraseDict = {
      智能: ["zhì néng", 1e-6] as [string, number],
      手机: ["shǒu jī", 1e-6] as [string, number],
      手: ["shǒu", 1e-5] as [string, number],
      机: ["jī", 1e-5] as [string, number],
    };
    expect(pinyinFromDicts("智能手机", phraseDict, null)).toBe("zhì néng shǒu jī");
  });

  it("falls back to per-character readings", () => {
    expect(pinyinFromDicts("银霰", wordDict, charDict)).toBe("yín xiàn");
  });

  it("returns undefined when any character is unknown instead of a half reading", () => {
    expect(pinyinFromDicts("银龘", wordDict, charDict)).toBeUndefined();
    expect(pinyinFromDicts("", wordDict, charDict)).toBeUndefined();
  });

  it("works without dictionaries at all", () => {
    expect(pinyinFromDicts("霰", null, null)).toBeUndefined();
  });
});
