import type { DictEntry, DictSource } from "@readai/core/dict";
import { DICT_PACK_FORMAT } from "@readai/core/dict/pack-meta";
/**
 * 移动端词典库 —— 离线词典包 + AI 释义缓存，一个 SQLite 文件。
 *
 * 为什么不塞进主库：词典是可丢弃的（删了重下即可），主库要同步、有迁移，
 * 把几十万行词条混进去只会让备份、同步、迁移都变慢变脆。
 *
 * 表结构见 `ensureSchema`。包文件格式见 `scripts/build-dict-pack.mjs`：
 * gzip 过的 TSV，首行 `META`，`Z` 行是中文词条，`E` 行是英文词条，`R` 行是英文反查。
 */
import { gunzipSync, strFromU8 } from "fflate";

const DICT_DB_NAME = "readai-dict.db";

/** 缓存最多留多少条（同一个词条 + 来源算一条）。 */
const CACHE_MAX_ROWS = 5000;
/** 缓存最长保留时间。 */
const CACHE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
/** 导入时每批多少行提交一次，兼顾速度与进度回调。 */
const IMPORT_CHUNK = 2000;

type DictDatabase = Awaited<ReturnType<typeof import("expo-sqlite").openDatabaseAsync>>;

interface EntryRow {
  term: string;
  lang: "zh" | "en";
  pinyin: string | null;
  phonetic: string | null;
  zh: string | null;
  en: string | null;
}

interface CacheRow {
  payload: string;
}

let dbPromise: Promise<DictDatabase> | null = null;

async function ensureSchema(db: DictDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS dict_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS dict_entry (
      term TEXT PRIMARY KEY,
      lang TEXT NOT NULL DEFAULT 'zh',
      pinyin TEXT,
      phonetic TEXT,
      zh TEXT,
      en TEXT
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS dict_reverse (
      word TEXT PRIMARY KEY,
      terms TEXT NOT NULL
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS dict_cache (
      term TEXT NOT NULL,
      source TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (term, source)
    ) WITHOUT ROWID;
  `);
}

/** 旧包只有 `(term, pinyin, defs)` 三列；升级后列对不上就整表重建（缓存保留）。 */
async function migrateSchema(db: DictDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>("PRAGMA table_info(dict_entry)");
  const names = new Set(columns.map((column) => column.name));
  if (names.has("zh") && names.has("en") && names.has("phonetic")) return;
  if (columns.length === 0) return;
  await db.execAsync(
    "DROP TABLE IF EXISTS dict_entry; DROP TABLE IF EXISTS dict_reverse; DELETE FROM dict_meta;",
  );
}

export async function getDictDb(): Promise<DictDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const SQLite = await import("expo-sqlite");
      const db = await SQLite.openDatabaseAsync(DICT_DB_NAME);
      await migrateSchema(db);
      await ensureSchema(db);
      return db;
    })().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

export async function countDictRows(): Promise<{ entryCount: number; reverseCount: number }> {
  const db = await getDictDb();
  const entry = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM dict_entry",
  );
  const reverse = await db.getFirstAsync<{ count: number }>(
    "SELECT COUNT(*) AS count FROM dict_reverse",
  );
  return { entryCount: entry?.count ?? 0, reverseCount: reverse?.count ?? 0 };
}

/** 精确查词条；`WITHOUT ROWID` + 主键，命中就是一次 b-tree 查找。 */
export async function queryDictEntry(term: string): Promise<EntryRow | null> {
  const db = await getDictDb();
  const row = await db.getFirstAsync<EntryRow>(
    "SELECT term, lang, pinyin, phonetic, zh, en FROM dict_entry WHERE term = ?",
    term,
  );
  return row ?? null;
}

/** 英文反查：只见词表，取回来还要按候选词条回表。 */
export async function queryReverseTerms(word: string): Promise<string[]> {
  const db = await getDictDb();
  const row = await db.getFirstAsync<{ terms: string }>(
    "SELECT terms FROM dict_reverse WHERE word = ?",
    word,
  );
  return row?.terms ? row.terms.split(/\s+/).filter(Boolean) : [];
}

/** 首字开头的短词条，给「整词没查到」时补几条相关词。 */
export async function queryRelatedTerms(char: string, limit = 5): Promise<string[]> {
  const db = await getDictDb();
  const rows = await db.getAllAsync<{ term: string }>(
    "SELECT term FROM dict_entry WHERE term >= ? AND term < ? ORDER BY LENGTH(term), term LIMIT ?",
    char,
    `${char}\uffff`,
    limit,
  );
  return rows.map((row) => row.term);
}

export async function readDictCache(term: string, source: DictSource): Promise<DictEntry | null> {
  const db = await getDictDb();
  const row = await db.getFirstAsync<CacheRow>(
    "SELECT payload FROM dict_cache WHERE term = ? AND source = ?",
    term,
    source,
  );
  if (!row?.payload) return null;
  try {
    return JSON.parse(row.payload) as DictEntry;
  } catch {
    return null;
  }
}

export async function writeDictCache(term: string, entry: DictEntry): Promise<void> {
  const db = await getDictDb();
  await db.runAsync(
    "INSERT OR REPLACE INTO dict_cache (term, source, payload, created_at) VALUES (?, ?, ?, ?)",
    term,
    entry.source,
    JSON.stringify(entry),
    Date.now(),
  );
}

/** 按条数与时间双阈值清理；在写入之后顺手调用即可。 */
export async function pruneDictCache(): Promise<void> {
  const db = await getDictDb();
  await db.runAsync("DELETE FROM dict_cache WHERE created_at < ?", Date.now() - CACHE_MAX_AGE_MS);
  await db.runAsync(
    `DELETE FROM dict_cache WHERE (term, source) NOT IN (
       SELECT term, source FROM dict_cache ORDER BY created_at DESC LIMIT ?
     )`,
    CACHE_MAX_ROWS,
  );
}

export async function clearDictCache(): Promise<void> {
  const db = await getDictDb();
  await db.runAsync("DELETE FROM dict_cache");
}

/** 删掉词条与反查（保留缓存：换个包也不影响已经查过的释义）。 */
export async function clearDictPack(): Promise<void> {
  const db = await getDictDb();
  await db.execAsync("DELETE FROM dict_entry; DELETE FROM dict_reverse; DELETE FROM dict_meta;");
  await db.execAsync("VACUUM;");
}

interface PackMetaLine {
  format: number;
  entryCount: number;
  enCount?: number;
  reverseCount: number;
  createdAt?: string;
  sourceDate?: string;
  license?: string;
}

/**
 * 解压并导入词典包。
 *
 * 内存里只留解压后的整段文本（格式 2 约 43MB），逐行解析、每 2000 行让出一次
 * 事件循环，所以进度条是真的进度，不是假动画。
 */
export async function importDictPack(
  compressed: Uint8Array,
  onProgress?: (ratio: number) => void,
): Promise<PackMetaLine> {
  const text = strFromU8(gunzipSync(compressed));
  const db = await getDictDb();

  // 首行是 META；后面逐行扫，不再把几十万行放进数组（格式 2 解压后 40MB+，省内存）。
  const firstBreak = text.indexOf("\n");
  const metaLine = firstBreak < 0 ? text : text.slice(0, firstBreak);
  if (!metaLine.startsWith("META\t")) throw new Error("词典包缺少 META 行");
  const meta = JSON.parse(metaLine.slice(5)) as PackMetaLine;
  if (meta.format !== DICT_PACK_FORMAT) {
    throw new Error(`词典包格式不兼容（${meta.format} ≠ ${DICT_PACK_FORMAT}）`);
  }

  await db.execAsync("DELETE FROM dict_entry; DELETE FROM dict_reverse; DELETE FROM dict_meta;");

  const entryStmt = await db.prepareAsync(
    "INSERT OR REPLACE INTO dict_entry (term, lang, pinyin, phonetic, zh, en) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const reverseStmt = await db.prepareAsync(
    "INSERT OR REPLACE INTO dict_reverse (word, terms) VALUES (?, ?)",
  );

  try {
    await db.withTransactionAsync(async () => {
      let cursor = firstBreak < 0 ? text.length : firstBreak + 1;
      let processed = 0;
      while (cursor < text.length) {
        const newline = text.indexOf("\n", cursor);
        const end = newline < 0 ? text.length : newline;
        const line = text.slice(cursor, end);
        cursor = end + 1;
        if (!line) continue;

        const fields = line.split("\t");
        if (fields[0] === "Z") {
          await entryStmt.executeAsync([
            fields[1] ?? "",
            "zh",
            fields[2] || null,
            null,
            fields[3] || null,
            fields[4] || null,
          ]);
        } else if (fields[0] === "E") {
          await entryStmt.executeAsync([
            fields[1] ?? "",
            "en",
            null,
            fields[2] || null,
            fields[3] || null,
            fields[4] || null,
          ]);
        } else if (fields[0] === "R") {
          await reverseStmt.executeAsync([fields[1] ?? "", fields[2] ?? ""]);
        } else {
          continue;
        }
        processed += 1;
        if (processed % IMPORT_CHUNK === 0) {
          onProgress?.(cursor / text.length);
          // 让出事件循环，进度条与取消操作才有机会跑。
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
    });
  } finally {
    await entryStmt.finalizeAsync();
    await reverseStmt.finalizeAsync();
  }

  await db.runAsync(
    "INSERT OR REPLACE INTO dict_meta (key, value) VALUES ('pack', ?)",
    JSON.stringify({ ...meta, importedAt: new Date().toISOString() }),
  );
  onProgress?.(1);

  const counts = await countDictRows();
  return { ...meta, ...counts } as PackMetaLine;
}
