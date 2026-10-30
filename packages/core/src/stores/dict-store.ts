/**
 * 词典 store — 离线包状态与来源开关。
 *
 * 和注音词典一样，离线词典包**不进安装包**：用户按需下载，状态在这里统一，
 * 下载/导入的具体 I/O 留在各端（移动端 `expo-file-system`，桌面端另写）。
 */
import type { DictPackManifest } from "../dict/pack-meta";
import { create } from "zustand";
import { withPersist } from "./persist";

export type DictPackStatus = "idle" | "downloading" | "importing" | "ready" | "error";

export interface DictSources {
  /** 离线词典包（拼音 + 英文释义）。 */
  offline: boolean;
  /** AI 释义（中文释义、词性、例句）。 */
  ai: boolean;
}

export interface DictStoreState {
  packStatus: DictPackStatus;
  /** 下载 / 导入进度，0–100。 */
  packProgress: number;
  packError?: string;
  /** 已导入的词条数与反查词数。 */
  entryCount: number;
  reverseCount: number;
  manifest?: DictPackManifest;
  sources: DictSources;

  setPackState: (
    partial: Partial<Pick<DictStoreState, "packStatus" | "packProgress" | "packError">>,
  ) => void;
  setPackCounts: (entryCount: number, reverseCount: number) => void;
  setManifest: (manifest: DictPackManifest | undefined) => void;
  setSources: (partial: Partial<DictSources>) => void;
  resetPack: () => void;
}

export const useDictStore = create<DictStoreState>()(
  withPersist<DictStoreState>(
    "dict-store",
    (set) => ({
      packStatus: "idle",
      packProgress: 0,
      entryCount: 0,
      reverseCount: 0,
      sources: { offline: true, ai: true },

      setPackState: (partial) =>
        set((state) => ({
          ...state,
          ...partial,
          // 状态变化时把上一次的错误/进度收拾干净，避免界面显示旧值。
          ...(partial.packStatus && partial.packStatus !== "error" ? { packError: undefined } : {}),
        })),

      setPackCounts: (entryCount, reverseCount) => set({ entryCount, reverseCount }),

      setManifest: (manifest) => set({ manifest }),

      setSources: (partial) =>
        set((state) => ({ sources: { ...state.sources, ...partial } })),

      resetPack: () =>
        set({
          packStatus: "idle",
          packProgress: 0,
          packError: undefined,
          entryCount: 0,
          reverseCount: 0,
          manifest: undefined,
        }),
    }),
  ),
);
