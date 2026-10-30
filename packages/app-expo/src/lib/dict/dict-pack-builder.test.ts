import { describe, expect, it } from "vitest";
import { pinyinToToneMarks, syllableToToneMark } from "@readai/core/dict";
import {
  buildReverseIndex,
  buildTsv,
  parseCedict,
  pinyinToToneMarks as builderPinyinToToneMarks,
  syllableToToneMark as builderSyllableToToneMark,
} from "../../../scripts/build-dict-pack.mjs";

/**
 * 建包脚本里有一份「数字调 → 带调」的实现（构建端不能 import TS），
 * 这份测试把两边钉在一起：任何一边改了规则，这里就会红。
 */
describe("builder pinyin conversion matches core", () => {
  const syllables = [
    "xian4",
    "ni3",
    "hao3",
    "hao4",
    "hui4",
    "xing2",
    "jie4",
    "ou3",
    "jiu3",
    "lu:4",
    "nu:3",
    "de5",
    "de0",
    "er",
    "zhong1",
  ];

  it("converts single syllables identically", () => {
    for (const syllable of syllables) {
      expect(builderSyllableToToneMark(syllable)).toBe(syllableToToneMark(syllable));
    }
  });

  it("converts whole readings identically", () => {
    expect(builderPinyinToToneMarks("yin2 hang2")).toBe(pinyinToToneMarks("yin2 hang2"));
    expect(builderPinyinToToneMarks("jie4 di4")).toBe(pinyinToToneMarks("jie4 di4"));
  });
});

const SAMPLE = [
  "#! publisher=MDBG",
  "#! license=https://creativecommons.org/licenses/by-sa/4.0/",
  "#! date=2026-10-29T01:05:57Z",
  "霰 霰 [xian4] /graupel/snow pellet/soft hail/",
  "蘋果 苹果 [Ping2 guo3] /Apple (American tech company)/",
  "蘋果 苹果 [ping2 guo3] /apple/CL:個|个[ge4],顆|颗[ke1]/",
  "行 行 [hang2] /row; line/",
  "行 行 [xing2] /to walk; to go/",
].join("\n");

describe("parseCedict", () => {
  const { entries, sourceDate } = parseCedict(SAMPLE);

  it("merges duplicate simplified headwords instead of keeping the first one", () => {
    const apple = entries.get("苹果");
    // 两条读音大小写不同但带调后一致，去重成一条；释义要都在。
    expect(apple?.readings).toEqual(["píng guǒ"]);
    expect(apple?.defs).toEqual([
      "Apple (American tech company)",
      "apple",
      "CL:個|个[ge4],顆|颗[ke1]",
    ]);
  });

  it("keeps every reading of a polyphone", () => {
    expect(entries.get("行")?.readings).toEqual(["háng", "xíng"]);
  });

  it("reads the source date from the header", () => {
    expect(sourceDate).toBe("2026-10-29T01:05:57Z");
  });

  it("caps the number of stored glosses", () => {
    const limited = parseCedict(SAMPLE, { limitDefs: 1 });
    expect(limited.entries.get("霰")?.defs).toEqual(["graupel"]);
  });
});

describe("buildReverseIndex", () => {
  it("keeps frequent words but prefers short headwords", () => {
    const { entries } = parseCedict(SAMPLE);
    const index = buildReverseIndex(entries, { limit: 2 });
    expect(index.get("graupel")).toEqual(["霰"]);
    expect(index.get("apple")?.length).toBeLessThanOrEqual(2);
    expect(index.get("apple")).toContain("苹果");
  });
});

describe("buildTsv", () => {
  it("emits the META line first, then E and R rows", () => {
    const { entries } = parseCedict(SAMPLE);
    const reverse = buildReverseIndex(entries);
    const tsv = buildTsv(entries, reverse, { format: 1, entryCount: entries.size });
    const lines = tsv.trimEnd().split("\n");

    expect(lines[0].startsWith("META\t")).toBe(true);
    expect(JSON.parse(lines[0].slice(5)).format).toBe(1);
    expect(lines.some((line) => line.startsWith("E\t霰\txiàn\tgraupel；snow pellet；soft hail"))).toBe(
      true,
    );
    expect(lines.some((line) => line.startsWith("R\tgraupel\t霰"))).toBe(true);
  });
});
