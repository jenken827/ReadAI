#!/usr/bin/env node
/**
 * 从 CC-CEDICT 生成离线词典包。
 *
 * 产物（都不入库，作为 release 资产发布）：
 *   zh-dict.tsv.gz          gzip 过的 TSV，App 下载后导入本地 SQLite
 *   zh-dict.manifest.json   条目数、字节数、sha256、许可与源日期
 *
 * 为什么是 TSV 而不是直接生成 SQLite：构建端就不必装任何 SQLite 依赖，
 * 包也更小（约 2.5MB 对 6MB），导入在设备上做一次即可。
 *
 * 用法：
 *   node scripts/build-dict-pack.mjs
 *   node scripts/build-dict-pack.mjs --source ./cedict.txt.gz --out ../../release/dict
 *   node scripts/build-dict-pack.mjs --source https://… --limit-defs 4
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

/** 包格式版本，必须与 `packages/core/src/dict/pack-meta.ts` 的 DICT_PACK_FORMAT 一致。 */
export const PACK_FORMAT = 1;

const DEFAULT_SOURCE = "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.txt.gz";
/** 词频来源（与注音功能同一份数据），只用来给英文反查的结果排序。 */
const DEFAULT_FREQ_SOURCE = "https://cdn.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json";
const DEFAULT_OUT = path.resolve(process.cwd(), "../../release/dict");
const DEFAULT_REVERSE_LIMIT = 8;
const LICENSE = "CC BY-SA 4.0";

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
  return pinyin
    .split(/\s+/)
    .filter(Boolean)
    .map(syllableToToneMark)
    .join(" ");
}

const LINE_RE = /^(\S+) (\S+) \[([^\]]+)\] \/(.*)\/$/;

function pushUnique(list, value) {
  if (value && !list.includes(value)) list.push(value);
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
    console.warn(`词频表不可用（${error instanceof Error ? error.message : error}），反查排序只用长度`);
  }
  return freq;
}

export function buildTsv(entries, reverseIndex, meta) {
  const lines = [`META\t${JSON.stringify(meta)}`];
  const sorted = [...entries.values()].sort((a, b) => (a.term < b.term ? -1 : a.term > b.term ? 1 : 0));
  for (const entry of sorted) {
    lines.push(`E\t${entry.term}\t${entry.readings.join("；")}\t${entry.defs.join("；")}`);
  }
  for (const [word, terms] of reverseIndex) {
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
  // 允许 .gz，也允许已经解压的 .txt / .json：按魔数判断，不靠扩展名。
  if (raw[0] === 0x1f && raw[1] === 0x8b) return gunzipSync(raw).toString("utf8");
  return raw.toString("utf8");
}

export async function buildPack({
  source,
  out,
  limitDefs = 6,
  reverseLimit = DEFAULT_REVERSE_LIMIT,
  freqSource = DEFAULT_FREQ_SOURCE,
}) {
  const text = await readSource(source);
  const { entries, sourceDate } = parseCedict(text, { limitDefs });
  const freq = await loadFrequencies(freqSource);
  const reverseIndex = buildReverseIndex(entries, { limit: reverseLimit, freq });

  const meta = {
    format: PACK_FORMAT,
    createdAt: new Date().toISOString(),
    ...(sourceDate ? { sourceDate } : {}),
    entryCount: entries.size,
    reverseCount: reverseIndex.size,
    license: LICENSE,
  };
  const tsv = buildTsv(entries, reverseIndex, meta);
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
    out: DEFAULT_OUT,
    limitDefs: 6,
    reverseLimit: DEFAULT_REVERSE_LIMIT,
    freqSource: DEFAULT_FREQ_SOURCE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === "--source") args.source = value;
    else if (key === "--out") args.out = value;
    else if (key === "--limit-defs") args.limitDefs = Number(value);
    else if (key === "--reverse-limit") args.reverseLimit = Number(value);
    else if (key === "--freq") args.freqSource = value;
  }
  return args;
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const args = parseArgs(process.argv.slice(2));
  buildPack(args)
    .then(({ packPath, manifestPath, manifest }) => {
      const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(2)}MB`;
      console.log(`词条 ${manifest.entryCount}，反查词 ${manifest.reverseCount}`);
      console.log(`TSV ${mb(manifest.bytes)} → gzip ${mb(manifest.gzipBytes)}`);
      console.log(`包：${packPath}`);
      console.log(`清单：${manifestPath}`);
      console.log(`sha256 ${manifest.sha256}`);
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 1;
    });
}
