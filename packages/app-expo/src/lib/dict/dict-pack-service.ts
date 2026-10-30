import { DICT_PACK_URL } from "@readai/core/dict/pack-meta";
import { useDictStore } from "@readai/core/stores/dict-store";
/**
 * 离线词典包的下载 / 导入 / 删除。
 *
 * 和注音词典（`lib/ruby/dict-service-mobile.ts`）一个套路：包不内置，
 * 用户按需下载，落在缓存目录，导入进 `readai-dict.db` 之后就把压缩包删掉。
 * 之所以要「导入」而不是直接查包：查词要的是索引与随机访问，
 * 每次都解压 7MB 文本会慢得没法用。
 */
import { File } from "expo-file-system";
import * as FileSystem from "expo-file-system/legacy";
import { clearDictPack, countDictRows, importDictPack } from "./dict-db";

const DOWNLOAD_PATH = `${FileSystem.cacheDirectory}zh-dict.tsv.gz`;

/** 下载阶段占总进度的比例，剩下的留给导入。 */
const DOWNLOAD_SHARE = 70;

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
    reverseCount,
    bytes: 0,
    license: "CC BY-SA 4.0",
  });
  setStore({ packStatus: "ready", packProgress: 100 });
}

/** 下载并导入。失败时状态停在 `error`，界面上给重试或手动导入。 */
export async function downloadDictPack(): Promise<void> {
  setStore({ packStatus: "downloading", packProgress: 0 });
  try {
    const target = new File(DOWNLOAD_PATH);
    if (target.exists) target.delete();

    const resumable = FileSystem.createDownloadResumable(
      DICT_PACK_URL,
      DOWNLOAD_PATH,
      {},
      (event) => {
        if (!event.totalBytesExpectedToWrite) return;
        const ratio = event.totalBytesWritten / event.totalBytesExpectedToWrite;
        setStore({
          packStatus: "downloading",
          packProgress: Math.min(DOWNLOAD_SHARE, Math.round(ratio * DOWNLOAD_SHARE)),
        });
      },
    );

    const result = await resumable.downloadAsync();
    if (!result?.uri) throw new Error("下载失败");
    if (result.status !== 200) {
      throw new Error(
        `词典包地址返回 HTTP ${result.status}（发布资产可能还没上传，可改用「从文件导入」）`,
      );
    }

    const compressed = await new File(result.uri).bytes();
    if (compressed.length < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
      throw new Error("下载到的不是 gzip 数据（地址可能返回了网页或空文件），可改用「从文件导入」");
    }
    await importCompressed(compressed);
    new File(result.uri).delete();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStore({ packStatus: "error", packProgress: 0, packError: message });
    throw error;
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
