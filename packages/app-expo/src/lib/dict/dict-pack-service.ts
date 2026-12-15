import { dictPackDownloadUrls } from "@readai/core/dict/pack-meta";
import { useDictStore } from "@readai/core/stores/dict-store";
/**
 * 离线词典包的下载 / 导入 / 删除。
 *
 * 和注音词典（`lib/ruby/dict-service-mobile.ts`）一个套路：包不内置，
 * 用户按需下载，落在缓存目录，导入进 `readai-dict.db` 之后就把压缩包删掉。
 * 之所以要「导入」而不是直接查包：查词要的是索引与随机访问，
 * 每次都解压几十 MB 文本会慢得没法用。
 */
import { File } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import { clearDictPack, countDictRows, importDictPack } from "./dict-db";

const DOWNLOAD_PATH = `${FileSystem.cacheDirectory}zh-dict.tsv.gz`;

/** 下载阶段占总进度的比例，剩下的留给导入。 */
const DOWNLOAD_SHARE = 70;

/**
 * 下载源列表：构建期注入的镜像在前，官方地址兜底。
 * 镜像通过 `EXPO_PUBLIC_READAI_DICT_MIRROR` 注入（逗号分隔），
 * 没注入时只有一个官方地址，行为和以前一致。
 */
const DOWNLOAD_URLS = dictPackDownloadUrls(
  (process.env.EXPO_PUBLIC_READAI_DICT_MIRROR ?? "").split(","),
);

function setStore(
  partial: Parameters<ReturnType<typeof useDictStore.getState>["setPackState"]>[0],
) {
  useDictStore.getState().setPackState(partial);
}

/** 启动或进入阅读器时对一次账：库里有没有词条决定包是否可用。 */
export async function refreshDictPackState(): Promise<boolean> {
  try {
    const { entryCount, reverseCount } = await countDictRows();
    useDictStore.getState().setPackCounts(entryCount, reverseCount);
    if (entryCount > 0) {
      setStore({ packStatus: "ready", packProgress: 100 });
      return true;
    }
    setStore({ packStatus: "idle", packProgress: 0 });
    return false;
  } catch (error) {
    console.warn("[dict] refresh pack state failed:", error);
    setStore({ packStatus: "idle", packProgress: 0 });
    return false;
  }
}

async function importCompressed(compressed: Uint8Array): Promise<void> {
  setStore({ packStatus: "importing", packProgress: DOWNLOAD_SHARE });
  let meta: Awaited<ReturnType<typeof importDictPack>>;
  try {
    meta = await importDictPack(compressed, (ratio) => {
      setStore({
        packStatus: "importing",
        packProgress: Math.round(DOWNLOAD_SHARE + ratio * (100 - DOWNLOAD_SHARE)),
      });
    });
  } catch (error) {
    throw new Error(
      `词典包解析失败（文件损坏或下载不完整）：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const { entryCount, reverseCount } = await countDictRows();
  useDictStore.getState().setPackCounts(entryCount, reverseCount);
  useDictStore.getState().setManifest({
    format: meta.format,
    createdAt: meta.createdAt ?? new Date().toISOString(),
    sourceDate: meta.sourceDate,
    entryCount,
    ...(meta.enCount !== undefined ? { enCount: meta.enCount } : {}),
    reverseCount,
    bytes: 0,
    license: meta.license ?? "CC BY-SA 4.0 + MIT（中文释义、ECDICT）",
  });
  setStore({ packStatus: "ready", packProgress: 100 });
}

/** 下载并导入。失败时状态停在 `error`，界面上给重试或手动导入。 */
export async function downloadDictPack(): Promise<void> {
  setStore({ packStatus: "downloading", packProgress: 0 });
  const failures: string[] = [];
  try {
    for (const [index, url] of DOWNLOAD_URLS.entries()) {
      const slice = DOWNLOAD_SHARE / DOWNLOAD_URLS.length;
      const from = Math.round(index * slice);
      const to = Math.round((index + 1) * slice);
      try {
        setStore({ packProgress: from });
        const compressed = await downloadPackBytes(url, (ratio) => {
          setStore({
            packStatus: "downloading",
            packProgress: Math.min(to, Math.round(from + ratio * (to - from))),
          });
        });
        await importCompressed(compressed);
        return;
      } catch (error) {
        failures.push(
          `${describeSource(url)}：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    throw new Error(
      `词典包下载失败（已尝试 ${DOWNLOAD_URLS.length} 个下载源 —— ${failures.join("；")}）。可稍后重试，或改用「从文件导入」。`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStore({ packStatus: "error", packProgress: 0, packError: message });
    throw error;
  }
}

/** 只留主机名，报错时别把整条带签名/路径的 URL 糊到界面上。 */
function describeSource(url: string): string {
  return url.replace(/^https?:\/\//, "").split("/")[0] ?? url;
}

/** 从单个源拉一次，成功则返回校验过的 gzip 字节，失败抛出可读原因。 */
async function downloadPackBytes(
  url: string,
  onProgress: (ratio: number) => void,
): Promise<Uint8Array> {
  const target = new File(DOWNLOAD_PATH);
  if (target.exists) target.delete();

  const resumable = FileSystem.createDownloadResumable(url, DOWNLOAD_PATH, {}, (event) => {
    if (!event.totalBytesExpectedToWrite) return;
    onProgress(event.totalBytesWritten / event.totalBytesExpectedToWrite);
  });

  const result = await resumable.downloadAsync();
  if (!result?.uri) throw new Error("下载中断，未拿到文件");
  const file = new File(result.uri);
  try {
    if (result.status !== 200) throw new Error(`HTTP ${result.status}`);
    const bytes = await file.bytes();
    if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
      throw new Error("返回的不是 gzip 数据（可能是网页或错误页）");
    }
    return bytes;
  } finally {
    if (file.exists) file.delete();
  }
}

/** 本地文件导入：给没有网络、或想自己打包的用户留的口子。 */
export async function importDictPackFromUri(uri: string): Promise<void> {
  setStore({ packStatus: "importing", packProgress: 0 });
  try {
    const compressed = await new File(uri).bytes();
    await importCompressed(compressed);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStore({ packStatus: "error", packProgress: 0, packError: message });
    throw error;
  }
}

export async function removeDictPack(): Promise<void> {
  try {
    const target = new File(DOWNLOAD_PATH);
    if (target.exists) target.delete();
  } catch {
    // 缓存文件删不掉不影响主流程
  }
  await clearDictPack();
  useDictStore.getState().resetPack();
}
