#!/usr/bin/env node
/**
 * 生成离线词典包。
 *
 * 词条来源：
 *   - CC-CEDICT（中 → 英，带拼音），英文反查表也由它生成
 *   - 中文词语/汉字释义数据（中 → 中，带拼音）
 *   - ECDICT（英 → 中，带音标和英文释义）
 *
 * 产物（都不入库，作为 release 资产发布）：
 *   zh-dict.tsv.gz          gzip 过的 TSV，App 下载后导入本地 SQLite
 *   zh-dict.manifest.json   条目数、字节数、sha256、许可与源日期
 *
 * 为什么是 TSV 而不是直接生成 SQLite：构建端就不必装任何 SQLite 依赖，
 * 导入在设备上做一次即可。
 *
 * 用法：
 *   node scripts/build-dict-pack.mjs
 *   node scripts/build-dict-pack.mjs --source ./cedict.txt.gz --out ../../release/dict
 *   node scripts/build-dict-pack.mjs --source https://… --limit-defs 4
 *   node scripts/build-dict-pack.mjs --zh-source ./word.json --zh-char-source ./char_detail.json --en-source ./ecdict.csv
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

/** 包格式版本，必须与 `packages/core/src/dict/pack-meta.ts` 的 DICT_PACK_FORMAT 一致。 */
export const PACK_FORMAT = 2;

const DEFAULT_SOURCE = "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz";
const DEFAULT_ZH_SOURCE =
  "https://raw.githubusercontent.com/mapull/chinese-dictionary/main/word/word.json";
const DEFAULT_ZH_CHAR_SOURCE =
  "https://raw.githubusercontent.com/mapull/chinese-dictionary/main/character/char_detail.json";
const DEFAULT_EN_SOURCE = "https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv";
/** 词频来源（与注音功能同一份数据），只用来给英文反查的结果排序。 */
const DEFAULT_FREQ_SOURCE = "https://cdn.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json";
const DEFAULT_OUT = path.resolve(process.cwd(), "../../release/dict");
const DEFAULT_REVERSE_LIMIT = 8;
/** ECDICT 只收常用词：按 BNC/COCA 词频排名筛，外加牛津/柯林斯标记。 */
const DEFAULT_EN_RANK = 50000;
const LICENSE = "CC BY-SA 4.0 + MIT（中文释义、ECDICT）";

const TONE_MARKS = {
  a: ["ā", "á", "ǎ", "à"],
  e: ["ē", "é", "ě", "è"],
  i: ["ī", "í", "ǐ", "ì"],
  o: ["ō", "ó", "ǒ", "ò"],
  u: ["ū", "ú", "ǔ", "ù"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ"],
};

const SYLLABLE_RE = /^([A-Za-z:ü]+)([0-5])$/;

/**
 * `xian4` → `xiàn`。
 *
 * 与 `packages/core/src/dict/pinyin.ts` 的实现保持一致（有测试盯着两边结果相同）：
 * 构建端不能 import TS，所以才有一份。
 */
export function syllableToToneMark(syllable) {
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
  const marks = TONE_MARKS[base[index]];
  if (!marks) return base;
  return base.slice(0, index) + marks[tone - 1] + base.slice(index + 1);
}

export function pinyinToToneMarks(pinyin) {
  return pinyin.split(/\s+/).filter(Boolean).map(syllableToToneMark).join(" ");
}

const LINE_RE = /^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/$/;

function pushUnique(list, value) {
  if (value && !list.includes(value)) list.push(value);
}

/** 去掉 tsV 不能承载的字符，压掉多余空白。 */
function cleanField(value) {
  return String(value ?? "")
    .replace(/[\t\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** 释义切分：分号分割、去掉示例段（`|` 之后）、限条数与单条长度。 */
export function splitSenses(value, options = {}) {
  const limit = options.limit ?? 4;
  const maxLength = options.maxLength ?? 200;
  const text = String(value ?? "")
    .split("|")[0]
    .replace(/\\n/g, "\n");
  const senses = [];
  for (const raw of text.split(/[；;\n]+/)) {
    const sense = cleanField(raw);
    if (!sense) continue;
    pushUnique(senses, sense.length > maxLength ? `${sense.slice(0, maxLength)}…` : sense);
    if (senses.length >= limit) break;
  }
  return senses;
}

/**
 * 解析 CEDICT 文本，按简体合并。
 *
 * 同名条目必须合并：`苹果` 有「apple」和「Apple（公司）」两条，`行` 有 háng/xíng，
 * 简单 `OR IGNORE` 会只剩第一条，查出来是错的。
 */
export function parseCedict(text, options = {}) {
  const limitDefs = options.limitDefs ?? 6;
  const entries = new Map();
  let sourceDate = "";

  // 官方导出是 CRLF：不去掉 \r，行尾的 `/` 就匹配不上，整包会变成空的。
  for (const rawLine of text.split("\n")) {
    const line = rawLine.replace(/\r$/, "");
    if (line.startsWith("#!")) {
      const match = line.match(/date=([^\s]+)/);
      if (match && !sourceDate) sourceDate = match[1];
      continue;
    }
    if (!line || line.startsWith("#")) continue;

    const match = LINE_RE.exec(line);
    if (!match) continue;
    const [, trad, simp, numericPinyin, rawDefs] = match;

    let entry = entries.get(simp);
    if (!entry) {
      entry = { term: simp, trad, readings: [], defs: [] };
      entries.set(simp, entry);
    }
    pushUnique(entry.readings, pinyinToToneMarks(numericPinyin));
    for (const gloss of rawDefs.split("/")) {
      const cleaned = gloss.replace(/[\t\r\n]+/g, " ").trim();
      if (cleaned) pushUnique(entry.defs, cleaned);
    }
    if (entry.defs.length > limitDefs) entry.defs.length = limitDefs;
  }

  return { entries, sourceDate };
}

/**
 * 解析中文词语数据（JSON 数组：`{word, pinyin, explanation}`）。
 *
 * 返回 term → `{term, readings, defs}`，与 CEDICT 的词条结构保持一致。
 */
export function parseZhWords(text, options = {}) {
  const limitDefs = options.limitDefs ?? 4;
  const maxLength = options.maxExplanationLength ?? 200;
  const maxTermLength = options.maxTermLength ?? 12;
  const entries = new Map();

  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`中文词语数据不是合法 JSON：${error instanceof Error ? error.message : error}`);
  }
  if (!Array.isArray(data)) throw new Error("中文词语数据格式不对（应为数组）");

  for (const item of data) {
    const term = cleanField(item?.word);
    if (!term || term.length > maxTermLength) continue;
    const defs = splitSenses(item?.explanation, { limit: limitDefs, maxLength });
    if (defs.length === 0) continue;
    const readings = cleanField(item?.pinyin)
      .split(/[，,；;\/]+/)
      .map((reading) => cleanField(reading))
      .filter(Boolean)
      .slice(0, 3);
    entries.set(term, { term, readings, defs });
  }
  return entries;
}

/**
 * 解析汉字释义数据（每行一个 JSON：`{char, pronunciations:[{pinyin, explanations:[{content}]}]}`）。
 */
export function parseZhChars(text, options = {}) {
  const limitDefs = options.limitDefs ?? 4;
  const maxLength = options.maxExplanationLength ?? 200;
  const entries = new Map();

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    let item;
    try {
      // 源文件每行末尾带一个逗号（近乎 JSONL），去掉再解析。
      item = JSON.parse(line.replace(/,\s*$/, ""));
    } catch {
      continue;
    }
    const term = cleanField(item?.char);
    if (!term) continue;
    const readings = [];
    const defs = [];
    for (const pronunciation of item?.pronunciations ?? []) {
      pushUnique(readings, cleanField(pronunciation?.pinyin));
      for (const explanation of pronunciation?.explanations ?? []) {
        for (const sense of splitSenses(explanation?.content, { limit: 1, maxLength })) {
          pushUnique(defs, sense);
        }
      }
    }
    if (defs.length === 0) continue;
    entries.set(term, {
      term,
      readings: readings.slice(0, 3),
      defs: defs.slice(0, limitDefs),
    });
  }
  return entries;
}

/** 极简 CSV 解析：支持引号、逗号、换行，够吃 ECDICT 的导出。 */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const EN_WORD_RE = /^[A-Za-z][A-Za-z'’.\- ]*$/;

/**
 * 解析 ECDICT（`word,phonetic,definition,translation,pos,collins,oxford,tag,bnc,frq,exchange,detail,audio`）。
 *
 * 只保留常用词（词频排名在 `rankLimit` 内，或带牛津/柯林斯标记），
 * 控制包体；翻译作为中文释义，英文定义留作「英文释义」按钮里的内容。
 */
export function parseEcdict(text, options = {}) {
  const rankLimit = options.rankLimit ?? DEFAULT_EN_RANK;
  const limitDefs = options.limitDefs ?? 6;
  const maxLength = options.maxLength ?? 200;
  const maxTermLength = options.maxTermLength ?? 40;
  const entries = new Map();

  const rows = parseCsv(text);
  if (rows.length === 0) return entries;
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const col = (name) => header.indexOf(name);
  const iWord = col("word");
  const iPhonetic = col("phonetic");
  const iDefinition = col("definition");
  const iTranslation = col("translation");
  const iCollins = col("collins");
  const iOxford = col("oxford");
  const iBnc = col("bnc");
  const iFrq = col("frq");
  if (iWord < 0 || iTranslation < 0) throw new Error("ECDICT 表头缺少 word/translation 列");

  for (let r = 1; r < rows.length; r += 1) {
    const row = rows[r];
    const word = cleanField(row[iWord]);
    if (!word || word.length > maxTermLength || !EN_WORD_RE.test(word)) continue;

    const translation = row[iTranslation] ?? "";
    if (!cleanField(translation)) continue;

    const collins = Number(row[iCollins] ?? 0) || 0;
    const oxford = Number(row[iOxford] ?? 0) || 0;
    const bnc = Number(row[iBnc] ?? 0) || 0;
    const frq = Number(row[iFrq] ?? 0) || 0;
    const ranks = [bnc, frq].filter((rank) => rank > 0);
    const bestRank = ranks.length > 0 ? Math.min(...ranks) : Number.POSITIVE_INFINITY;
    if (!(collins > 0 || oxford > 0 || bestRank <= rankLimit)) continue;

    const zh = splitSenses(translation, { limit: limitDefs, maxLength });
    if (zh.length === 0) continue;
    const en = splitSenses(row[iDefinition] ?? "", { limit: limitDefs, maxLength });
    const phonetic = cleanField(row[iPhonetic]).replace(/^\/|\/$/g, "");
    entries.set(word.toLowerCase(), {
      term: word,
      phonetic,
      zh,
      en,
    });
  }
  return entries;
}

const WORD_RE = /[a-z][a-z'-]{1,}/g;

/**
 * 英文反查表：英文释义里的词 → 中文词条。
 *
 * 高频词（`bank` 出现在两百多条释义里）不能因为「候选太多就丢掉」，
 * 那正好是最常查的词；改成按词条长度排序取前 N，保证短词条（银行、岸）先出现。
 */
export function buildReverseIndex(entries, options = {}) {
  const limit = options.limit ?? DEFAULT_REVERSE_LIMIT;
  const freq = options.freq ?? new Map();

  // word → (term → 该词出现在第几条释义；0 是主释义)
  const index = new Map();
  for (const entry of entries.values()) {
    entry.defs.forEach((gloss, glossIndex) => {
      for (const word of gloss.toLowerCase().match(WORD_RE) ?? []) {
        let byTerm = index.get(word);
        if (!byTerm) {
          byTerm = new Map();
          index.set(word, byTerm);
        }
        const previous = byTerm.get(entry.term);
        if (previous === undefined || glossIndex < previous) byTerm.set(entry.term, glossIndex);
      }
    });
  }

  const capped = new Map();
  for (const [word, byTerm] of index) {
    // 排序只看三件事：这个词条常不常用（词频）、是不是主释义、词条短不短。
    // 少了词频，`bank` 会先给出「厓」这种生僻字，而最该出现的「银行」排在十名开外。
    const ranked = [...byTerm.entries()]
      .sort((a, b) => {
        const freqA = freq.get(a[0]) ?? 0;
        const freqB = freq.get(b[0]) ?? 0;
        if (freqA !== freqB) return freqB - freqA;
        if (a[1] !== b[1]) return a[1] - b[1];
        return a[0].length - b[0].length || a[0].localeCompare(b[0]);
      })
      .map(([term]) => term);
    capped.set(word, ranked.slice(0, limit));
  }
  return capped;
}

/** 读词频表；拿不到就返回空表（排序退化成「主释义 + 词条长度」）。 */
export async function loadFrequencies(source) {
  const freq = new Map();
  if (!source) return freq;
  try {
    const raw = await readSource(source);
    const data = JSON.parse(raw);
    for (const [word, value] of Object.entries(data)) {
      const weight = Array.isArray(value) ? Number(value[1]) : Number(value);
      if (Number.isFinite(weight)) freq.set(word, weight);
    }
  } catch (error) {
    console.warn(
      `词频表不可用（${error instanceof Error ? error.message : error}），反查排序只用长度`,
    );
  }
  return freq;
}

/**
 * 生成 TSV（格式 2）。
 *
 *   META\t{...}
 *   Z\t词条\t拼音\t中文释义\t英文释义
 *   E\tword\t音标\t中文释义\t英文释义
 *   R\t英文词\t候选中文词条（空格分隔）
 */
export function buildTsv(entries, reverseIndex, meta, english = new Map()) {
  const lines = [`META\t${JSON.stringify(meta)}`];
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

  const chinese = [...entries.values()].sort((a, b) => cmp(a.term, b.term));
  for (const entry of chinese) {
    lines.push(
      `Z\t${entry.term}\t${(entry.readings ?? []).join("；")}\t${(entry.defs ?? []).join("；")}\t${(entry.en ?? []).join("；")}`,
    );
  }

  const englishEntries = [...english.values()].sort((a, b) => cmp(a.term, b.term));
  for (const entry of englishEntries) {
    lines.push(
      `E\t${entry.term}\t${entry.phonetic ?? ""}\t${(entry.zh ?? []).join("；")}\t${(entry.en ?? []).join("；")}`,
    );
  }

  const reverse = [...reverseIndex.entries()].sort((a, b) => cmp(a[0], b[0]));
  for (const [word, terms] of reverse) {
    lines.push(`R\t${word}\t${terms.join(" ")}`);
  }
  return `${lines.join("\n")}\n`;
}

async function readSource(source) {
  let raw;
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok) throw new Error(`下载失败：HTTP ${response.status}`);
    raw = Buffer.from(await response.arrayBuffer());
  } else {
    raw = await readFile(source);
  }
  // 允许 .gz，也允许已经解压的文件：按魔数判断，不靠扩展名。
  if (raw[0] === 0x1f && raw[1] === 0x8b) return gunzipSync(raw).toString("utf8");
  return raw.toString("utf8");
}

/** 可选的附加词源：不给就跳过（测试与离线构建用）。 */
async function loadOptional(source, parser) {
  if (!source) return new Map();
  const text = await readSource(source);
  return parser(text);
}

export async function buildPack({
  source,
  zhSource = DEFAULT_ZH_SOURCE,
  zhCharSource = DEFAULT_ZH_CHAR_SOURCE,
  enSource = DEFAULT_EN_SOURCE,
  out,
  limitDefs = 6,
  reverseLimit = DEFAULT_REVERSE_LIMIT,
  freqSource = DEFAULT_FREQ_SOURCE,
  enRank = DEFAULT_EN_RANK,
}) {
  const text = await readSource(source);
  const { entries: cedict, sourceDate } = parseCedict(text, { limitDefs });
  const zhWords = await loadOptional(zhSource, (raw) => parseZhWords(raw, { limitDefs: 4 }));
  const zhChars = await loadOptional(zhCharSource, (raw) => parseZhChars(raw));
  const enEntries = await loadOptional(enSource, (raw) => parseEcdict(raw, { rankLimit: enRank }));
  const freq = await loadFrequencies(freqSource);
  const reverseIndex = buildReverseIndex(cedict, { limit: reverseLimit, freq });

  // 合并中文词条：CEDICT 提供英文释义与拼音，中文数据补中文释义。
  // 中文释义优先用词语数据，单字再用汉字释义补；英文释义保持 CEDICT 原样。
  const merged = new Map();
  for (const [term, entry] of cedict) {
    merged.set(term, {
      term,
      readings: [...entry.readings],
      defs: [],
      en: [...entry.defs],
    });
  }
  for (const [term, entry] of zhWords) {
    const existing = merged.get(term);
    if (existing) {
      if (existing.defs.length === 0) existing.defs = [...entry.defs];
      if (existing.readings.length === 0) existing.readings = [...entry.readings];
    } else {
      merged.set(term, {
        term,
        readings: [...entry.readings],
        defs: [...entry.defs],
        en: [],
      });
    }
  }
  for (const [term, entry] of zhChars) {
    const existing = merged.get(term);
    if (existing) {
      if (existing.defs.length === 0) existing.defs = [...entry.defs];
      if (existing.readings.length === 0) existing.readings = [...entry.readings];
    } else {
      merged.set(term, {
        term,
        readings: [...entry.readings],
        defs: [...entry.defs],
        en: [],
      });
    }
  }

  const meta = {
    format: PACK_FORMAT,
    createdAt: new Date().toISOString(),
    ...(sourceDate ? { sourceDate } : {}),
    entryCount: merged.size,
    enCount: enEntries.size,
    reverseCount: reverseIndex.size,
    license: LICENSE,
  };
  const tsv = buildTsv(merged, reverseIndex, meta, enEntries);
  const gz = gzipSync(Buffer.from(tsv, "utf8"), { level: 9 });

  await mkdir(out, { recursive: true });
  const packPath = path.join(out, "zh-dict.tsv.gz");
  const manifestPath = path.join(out, "zh-dict.manifest.json");
  await writeFile(packPath, gz);

  const manifest = {
    ...meta,
    bytes: Buffer.byteLength(tsv, "utf8"),
    gzipBytes: gz.length,
    sha256: createHash("sha256").update(gz).digest("hex"),
    sourceUrl: /^https?:\/\//i.test(source) ? source : "(local file)",
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  return { packPath, manifestPath, manifest };
}

function parseArgs(argv) {
  const args = {
    source: DEFAULT_SOURCE,
    zhSource: DEFAULT_ZH_SOURCE,
    zhCharSource: DEFAULT_ZH_CHAR_SOURCE,
    enSource: DEFAULT_EN_SOURCE,
    out: DEFAULT_OUT,
    limitDefs: 6,
    reverseLimit: DEFAULT_REVERSE_LIMIT,
    freqSource: DEFAULT_FREQ_SOURCE,
    enRank: DEFAULT_EN_RANK,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === "--source") args.source = value;
    else if (key === "--zh-source") args.zhSource = value;
    else if (key === "--zh-char-source") args.zhCharSource = value;
    else if (key === "--en-source") args.enSource = value;
    else if (key === "--out") args.out = value;
    else if (key === "--limit-defs") args.limitDefs = Number(value);
    else if (key === "--reverse-limit") args.reverseLimit = Number(value);
    else if (key === "--freq") args.freqSource = value;
    else if (key === "--en-rank") args.enRank = Number(value);
    else if (key === "--no-zh") args.zhSource = "";
    else if (key === "--no-zh-char") args.zhCharSource = "";
    else if (key === "--no-en") args.enSource = "";
  }
  return args;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = parseArgs(process.argv.slice(2));
  buildPack(args)
    .then(({ packPath, manifestPath, manifest }) => {
      console.log(`词典包已生成：${packPath}`);
      console.log(`manifest：${manifestPath}`);
      console.log(
        `中文词条 ${manifest.entryCount}，英文词条 ${manifest.enCount}，反查 ${manifest.reverseCount}，` +
          `gzip ${(manifest.gzipBytes / 1024 / 1024).toFixed(2)}MB`,
      );
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
