/**
 * 拼音处理。
 *
 * 三件事：
 * 1. CC-CEDICT 用数字调（`xian4`），展示要带调（`xiàn`）；
 * 2. 一个字/词的多个读音要合并成一条（`hǎo；hào`），不能只留第一个；
 * 3. 注音词典（pinyin-pro 的 `modern.json`，词级 + 词频）能直接给整词读音，
 *    词里查不到的字再按字表回退。
 *
 * 拼音只从本地数据来，不让模型生成 —— 多音字上模型错得很多。
 */

const TONE_MARKS: Record<string, [string, string, string, string]> = {
  a: ["ā", "á", "ǎ", "à"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  o: ["ō", "ó", "ǒ", "ò"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

const SYLLABLE_RE = /^([A-Za-z:ü]+)([0-5])$/;

/** `xian4` → `xiàn`；认不出来的原样返回（去掉 `u:` 写法）。 */
export function syllableToToneMark(syllable: string): string {
  const match = SYLLABLE_RE.exec(syllable);
  if (!match) return syllable.replace(/u:/g, "ü").toLowerCase();
  const base = match[1].replace(/u:/g, "ü").toLowerCase();
  const tone = Number(match[2]);
  if (tone === 0 || tone === 5) return base;

  let index = -1;
  if (base.includes("a")) index = base.indexOf("a");
  else if (base.includes("e")) index = base.indexOf("e");
  else if (base.includes("ou")) index = base.indexOf("o");
  else {
    for (let i = base.length - 1; i >= 0; i -= 1) {
      if ("iouü".includes(base[i])) {
        index = i;
        break;
      }
    }
  }
  if (index < 0) return base;

  const vowel = base[index];
  const marks = TONE_MARKS[vowel];
  if (!marks) return base;
  return base.slice(0, index) + marks[tone - 1] + base.slice(index + 1);
}

/** 整串数字调拼音 → 带调拼音，音节之间用空格分隔。 */
export function pinyinToToneMarks(pinyin: string): string {
  return pinyin.split(/\s+/).filter(Boolean).map(syllableToToneMark).join(" ");
}

/** 多读音去重合并：`["hao3","hao4"]` → `hǎo；hào`。 */
export function mergeReadings(readings: readonly string[]): string {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const reading of readings) {
    const trimmed = reading.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    merged.push(trimmed);
  }
  return merged.join("；");
}

/** pinyin-pro `modern.json` 的条目形态：`[拼音, 词频]`；兼容纯字符串。 */
export type WordPinyinDict = Record<string, [string, number] | string>;
/** 字表形态：`{"霰": "xiàn"}`。 */
export type CharPinyinDict = Record<string, string>;

function firstReading(value: [string, number] | string | undefined): string | undefined {
  if (!value) return undefined;
  const reading = Array.isArray(value) ? value[0] : value;
  return typeof reading === "string" && reading.trim() ? reading.trim() : undefined;
}

/** 词表里最长的词组长度，避免为了一个长句反复切片。 */
const MAX_PHRASE_LENGTH = 8;

/**
 * 用注音词典给词条拼拼音。
 *
 * 词表优先（`银行 → yín háng`，天然处理多音字），整词没有就做**最长匹配**切片
 * （`智能手机` → `智能` + `手机`），最后才逐字回退。
 * 有任何一个字查不到就返回 `undefined`，宁可没有也不要半截拼音。
 */
export function pinyinFromDicts(
  term: string,
  wordDict: WordPinyinDict | null | undefined,
  charDict: CharPinyinDict | null | undefined,
): string | undefined {
  if (!term) return undefined;
  const whole = firstReading(wordDict?.[term]);
  if (whole) return whole;

  const parts: string[] = [];
  let index = 0;

  while (index < term.length) {
    const char = term[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    let reading: string | undefined;
    let width = 1;

    // 先找这个词开头的词组（越长越准），找不到再退回单字。
    for (let length = Math.min(MAX_PHRASE_LENGTH, term.length - index); length >= 2; length -= 1) {
      const phrase = firstReading(wordDict?.[term.slice(index, index + length)]);
      if (phrase) {
        reading = phrase;
        width = length;
        break;
      }
    }

    if (!reading) {
      // 字表（pinyin-data）的首读音更贴近现代常用读法；词表的单字条目是词频统计，
      // 在多音字上会给出偏别的义项的读音（`弹` → tán，而「霰弹枪」要 dàn）。
      reading = charDict?.[char]?.trim() ?? firstReading(wordDict?.[char]);
    }
    if (!reading) return undefined;

    parts.push(reading);
    index += width;
  }

  return parts.length ? parts.join(" ") : undefined;
}
