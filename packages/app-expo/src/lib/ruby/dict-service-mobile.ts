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

// 词典包镜像（构建期注入，和离线词典包共用一个变量 `EXPO_PUBLIC_READAI_DICT_MIRROR`）。
// 国内对 jsDelivr / unpkg / raw.githubusercontent 的可达性都不稳定，而且有时会返回
// **200 的拦截页**——所以镜像排最前，并且每个源下载完都要校验内容，不合格就换下一个。
const MIRROR_BASE = (process.env.EXPO_PUBLIC_READAI_DICT_MIRROR ?? "").trim().replace(/\/+$/, "");

function withMirror(path: string, urls: string[]): string[] {
  return MIRROR_BASE ? [`${MIRROR_BASE}/${path}`, ...urls] : urls;
}

const PINYIN_WORD_DICT_URLS = withMirror("pinyin/modern.json", [
  "https://cdn.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json",
  "https://fastly.jsdelivr.net/npm/@pinyin-pro/data@1.3.1/json/modern.json",
  "https://unpkg.com/@pinyin-pro/data@1.3.1/json/modern.json",
]);
const PINYIN_CHAR_DICT_URLS = withMirror("pinyin/pinyin.txt", [
  "https://raw.githubusercontent.com/mozillazg/pinyin-data/master/pinyin.txt",
  "https://cdn.jsdelivr.net/gh/mozillazg/pinyin-data@master/pinyin.txt",
]);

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

async function downloadWithTimeout(url: string, dest: string, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      FileSystem.downloadAsync(url, dest),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`超时（${timeoutMs / 1000} 秒）`)), timeoutMs);
      }),
    ]);
    if (result.status !== 200) throw new Error(`HTTP ${result.status}`);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * 依次试每条镜像，全失败时报错里带上每个域名失败的原因。
 *
 * `validate` 在每次下载成功后立刻跑：HTTP 200 不代表拿到了想要的文件
 * （国内常见 DNS 污染 / 拦截页，jsDelivr 也会回 HTML 错误页），
 * 校验不过就删掉文件换下一个源，而不是直接判死。
 */
async function downloadFirstAvailable(
  urls: string[],
  dest: string,
  validate: (path: string) => Promise<void>,
  timeoutMs = DOWNLOAD_TIMEOUT_MS,
): Promise<void> {
  const failures: string[] = [];
  for (const url of urls) {
    try {
      await downloadWithTimeout(url, dest, timeoutMs);
      await validate(dest);
      return;
    } catch (error) {
      const host = url.replace(/^https?:\/\//, "").split("/")[0];
      failures.push(`${host}: ${error instanceof Error ? error.message : String(error)}`);
      await FileSystem.deleteAsync(dest, { idempotent: true }).catch(() => {});
    }
  }
  throw new Error(`所有镜像都下载失败（${failures.join("；")}）`);
}

/** 词库必须是 JSON 对象；200 的 HTML 拦截页 / 错误页在这里被挡掉。 */
async function validateWordDict(path: string): Promise<void> {
  const head = await FileSystem.readAsStringAsync(path, { length: 1 });
  if (head.trim() !== "{") {
    throw new Error("词库内容异常（可能下到了错误页）");
  }
}

/** 字库（逐字读音）可选：失败只影响多音字覆盖率，不改下载状态。 */
async function refreshChineseCharDict(): Promise<void> {
  const rawPath = `${DICT_DIR}pinyin-raw.txt`;
  try {
    await downloadFirstAvailable(
      PINYIN_CHAR_DICT_URLS,
      rawPath,
      async (path) => {
        const rawText = await FileSystem.readAsStringAsync(path);
        const charJson = parsePinyinTxt(rawText);
        if (charJson === "{}") throw new Error("拼音数据为空（可能下到了错误页）");
        await FileSystem.writeAsStringAsync(`${DICT_DIR}${CHAR_DICT_FILENAME}`, charJson);
      },
      15_000,
    );
  } catch (error) {
    console.warn("[RubyDict] char dict unavailable; word dict already covers pinyin:", error);
  } finally {
    await FileSystem.deleteAsync(rawPath, { idempotent: true }).catch(() => {});
  }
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
    await downloadFirstAvailable(PINYIN_WORD_DICT_URLS, wordPath, validateWordDict);

    // 词库本身已经带单字读音，拼音已经够用了；字库（逐字读音，raw.githubusercontent）
    // 只提高多音字覆盖率，放到后台补。之前把它当必需步骤，网络不通就会卡在 70%。
    store.setDictState("zh", { status: "ready", progress: 100, error: undefined });
    void refreshChineseCharDict();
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
    if (wordInfo.exists) {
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
