import { useRubyStore } from "@readai/core/stores/ruby-store";
/**
 * Mobile Ruby Dictionary Service — downloads and manages pinyin dictionaries.
 *
 * Uses expo-file-system for downloads and storage.
 * The dict JSON is read from disk and passed to the WebView via bridge.
 */
import * as FileSystem from "expo-file-system/legacy";

const DICT_DIR = `${FileSystem.documentDirectory}dicts/zh/`;
const WORD_DICT_FILENAME = "pinyin-words.json";
const CHAR_DICT_FILENAME = "pinyin-chars.json";

// 词库镜像（和桌面端同一份数据）。国内网络对 jsDelivr / raw.githubusercontent 的
// 可达性都不稳定，所以每个文件都配一条备用链；单条超时或失败就换下一条。
const PINYIN_WORD_DICT_URLS = [
  "https://cdn.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json",
  "https://fastly.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json",
  "https://unpkg.com/@pinyin-pro/data@1.3.1/json/modern.json",
];
const PINYIN_CHAR_DICT_URLS = [
  "https://raw.githubusercontent.com/mozillazg/pinyin-data/master/pinyin.txt",
  "https://cdn.jsdelivr.net/gh/mozillazg/pinyin-data@master/pinyin.txt",
];

/** 单条链路的超时。没有超时的话，被墙的域名会让下载按钮永远停在「没反应」。 */
const DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * Parse mozillazg/pinyin-data format (pinyin.txt) into a char→pinyin JSON string.
 */
function parsePinyinTxt(text: string): string {
  const dict: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx < 0) continue;
    const cpStr = trimmed.slice(0, colonIdx).trim();
    const rest = trimmed
      .slice(colonIdx + 1)
      .split("#")[0]
      .trim();
    try {
      const cp = Number.parseInt(cpStr.replace("U+", ""), 16);
      if (
        (cp >= 0x4e00 && cp <= 0x9fff) ||
        (cp >= 0x3400 && cp <= 0x4dbf) ||
        (cp >= 0xf900 && cp <= 0xfaff)
      ) {
        const char = String.fromCodePoint(cp);
        const pinyin = rest.split(",")[0].trim();
        if (pinyin) dict[char] = pinyin;
      }
    } catch {
      // Skip
    }
  }
  return JSON.stringify(dict);
}

async function downloadWithTimeout(url: string, dest: string): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      FileSystem.downloadAsync(url, dest),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`超时（${DOWNLOAD_TIMEOUT_MS / 1000} 秒）`)),
          DOWNLOAD_TIMEOUT_MS,
        );
      }),
    ]);
    if (result.status !== 200) throw new Error(`HTTP ${result.status}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 依次试每条镜像，全失败时报错里带上每个域名失败的原因。 */
async function downloadFirstAvailable(urls: string[], dest: string): Promise<void> {
  const failures: string[] = [];
  for (const url of urls) {
    try {
      await downloadWithTimeout(url, dest);
      return;
    } catch (error) {
      const host = url.replace(/^https?:\/\//, "").split("/")[0];
      failures.push(`${host}: ${error instanceof Error ? error.message : String(error)}`);
      await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    }
  }
  throw new Error(`所有镜像都下载失败（${failures.join("；")}）`);
}

/**
 * Download Chinese dictionaries (word + char).
 */
export async function downloadChineseDictMobile(): Promise<void> {
  const store = useRubyStore.getState();
  store.setDictState("zh", { status: "downloading", progress: 0, error: undefined });

  try {
    // Ensure directory exists
    const dirInfo = await FileSystem.getInfoAsync(DICT_DIR);
    if (!dirInfo.exists) {
      await FileSystem.makeDirectoryAsync(DICT_DIR, { intermediates: true });
    }

    // Download word dict (~1.9MB)
    store.setDictState("zh", { progress: 10 });
    const wordPath = `${DICT_DIR}${WORD_DICT_FILENAME}`;
    await downloadFirstAvailable(PINYIN_WORD_DICT_URLS, wordPath);
    const wordHead = await FileSystem.readAsStringAsync(wordPath, { length: 1 });
    if (wordHead.trim() !== "{") {
      throw new Error("词库内容异常（可能下到了错误页）");
    }

    store.setDictState("zh", { progress: 70 });

    // Download char dict (text format, ~600KB) → parse → save as JSON
    const rawPath = `${DICT_DIR}pinyin-raw.txt`;
    await downloadFirstAvailable(PINYIN_CHAR_DICT_URLS, rawPath);

    store.setDictState("zh", { progress: 85 });

    // Parse and save
    const rawText = await FileSystem.readAsStringAsync(rawPath);
    const charJson = parsePinyinTxt(rawText);
    if (charJson === "{}") {
      throw new Error("拼音数据为空（可能下到了错误页）");
    }
    await FileSystem.writeAsStringAsync(`${DICT_DIR}${CHAR_DICT_FILENAME}`, charJson);

    // Clean up raw file
    await FileSystem.deleteAsync(rawPath, { idempotent: true });

    store.setDictState("zh", { status: "ready", progress: 100, error: undefined });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.setDictState("zh", { status: "error", error: message, progress: 0 });
    throw err;
  }
}

/**
 * Delete Chinese dictionaries.
 */
export async function deleteChineseDictMobile(): Promise<void> {
  try {
    await FileSystem.deleteAsync(DICT_DIR, { idempotent: true });
  } catch {
    // Ignore
  }
  useRubyStore.getState().setDictState("zh", { status: "idle", progress: 0, error: undefined });
}

/**
 * Check if dictionaries exist on disk.
 * If yes, mark store as "ready" (dict data loaded later on demand).
 */
export async function checkExistingDictMobile(): Promise<boolean> {
  try {
    const wordInfo = await FileSystem.getInfoAsync(`${DICT_DIR}${WORD_DICT_FILENAME}`);
    const charInfo = await FileSystem.getInfoAsync(`${DICT_DIR}${CHAR_DICT_FILENAME}`);
    if (wordInfo.exists && charInfo.exists) {
      useRubyStore.getState().setDictState("zh", { status: "ready", progress: 100 });
      return true;
    }
  } catch {
    // Not available
  }
  return false;
}

/**
 * Read dict files from disk and return as JSON strings (to pass to WebView).
 * Returns null if not available.
 */
export async function readDictStrings(): Promise<{
  wordDict: string | null;
  charDict: string | null;
}> {
  try {
    const wordDict = await FileSystem.readAsStringAsync(`${DICT_DIR}${WORD_DICT_FILENAME}`);
    const charDict = await FileSystem.readAsStringAsync(`${DICT_DIR}${CHAR_DICT_FILENAME}`);
    return { wordDict, charDict };
  } catch {
    return { wordDict: null, charDict: null };
  }
}
