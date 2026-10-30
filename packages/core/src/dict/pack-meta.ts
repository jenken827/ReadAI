/**
 * 离线词典包的下载地址与许可信息。
 *
 * 包不进 APK / 安装包：体积（下载约 8MB）和更新频率都不适合跟着应用走。
 * 包由 `scripts/build-dict-pack.mjs` 从 CC-CEDICT 生成，作为本项目 release 的
 * 固定 tag 资产发布 —— 不依赖任何第三方 CDN，也不会因为上游改动而失效。
 */

import { RELEASE_REPO } from "../app-identity";

/** 词典包的发布 tag，与应用的 `readai-v*` 分开，避免跟着版本号漂。 */
export const DICT_PACK_TAG = "dict-v1";

/** 包内文件格式版本；解析逻辑变了就 +1，旧包会被判为不兼容。 */
export const DICT_PACK_FORMAT = 1;

export const DICT_PACK_FILENAME = "zh-dict.tsv.gz";
export const DICT_PACK_MANIFEST_FILENAME = "zh-dict.manifest.json";

const DICT_PACK_BASE = `https://github.com/${RELEASE_REPO}/releases/download/${DICT_PACK_TAG}`;

export const DICT_PACK_URL = `${DICT_PACK_BASE}/${DICT_PACK_FILENAME}`;
export const DICT_PACK_MANIFEST_URL = `${DICT_PACK_BASE}/${DICT_PACK_MANIFEST_FILENAME}`;

export const DICT_PACK_LICENSE = "CC BY-SA 4.0";
export const DICT_PACK_SOURCE_NAME = "CC-CEDICT";
export const DICT_PACK_SOURCE_URL = "https://www.mdbg.net/chinese/dictionary?page=cc-cedict";

/** 用户看到的体积提示（约数，构建脚本会打印精确值）。 */
export const DICT_PACK_SIZE_HINT = "约 8MB";

export interface DictPackManifest {
  format: number;
  createdAt: string;
  sourceDate?: string;
  entryCount: number;
  reverseCount: number;
  bytes: number;
  license: string;
}
