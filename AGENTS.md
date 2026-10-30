# AGENTS.md

本文件说明**怎么在这个仓库里干活**。项目背景与下载见 `README.md` / `README_CN.md`。

## 定位

- 本项目是基于 ReadAny v1.3.6 起步、独立维护的 AI 电子书阅读器，只发布 **Android arm64-v8a** 与 **Windows x64**。
- 版本、功能、更新源与发布节奏都由本项目自己决定；上游 ReadAny 只作为代码来源与 GPL 溯源出现在 README / LICENSE。
- Issue 口径：ReadAny 1.3.6 用户可以把问题提到本仓库；ReadAI 用户的问题必须提到本仓库，
  不要提到上游，避免本项目的 bug 被算到 ReadAny 头上。

## 身份与更新源（改一处要同步全部）

| 值 | 位置 |
|---|---|
| 应用名、包名、更新源仓库、tag 前缀 | `packages/core/src/app-identity.ts` |
| 显示名 / bundleId / scheme（dev、preview、production） | `packages/app-expo/scripts/app-variant.js` |
| Expo slug、权限文案、`android.versionCode` | `packages/app-expo/app.config.js` |
| 桌面产品名、identifier、窗口标题、updater endpoint + 公钥 | `packages/app/src-tauri/tauri.conf.json` |
| README 的溯源与许可声明 | `README.md` / `README_CN.md` |

`app-identity.ts` 是桌面端、移动端、更新检查共用的唯一来源；`tauri.conf.json` 无法 import，
必须手工保持一致。改 owner / 仓库名时，除上面几处，还要改 CI、README 链接，
并跑 `node scripts/check-identity.js` 确认没漏。

## 不要改名（兼容性红线）

远程数据沿用 `readany` 命名空间，改了会读不到旧数据，也会破坏新旧版本互相同步：

- WebDAV / S3 的逻辑路径：`/readany/sync`、`/readany/data`，以及 S3 前缀映射里的 `readany`
- 远端根目录默认值 `readany`（`DEFAULT_WEBDAV_REMOTE_ROOT` / `DEFAULT_S3_REMOTE_ROOT` 与设置页默认值）
- LAN 同步协议标识 `readany-lan-sync`

其余标识已统一为 `readai`：workspace 包名 `@readai/*`、CLI 二进制 `readai`、`READAI_HOME`、
数据库文件名 `readai.db` / `readai_local.db`、SecureStore / CSS / DOM 前缀
（`readai-*`、`__readai_*`）。判断标准：只有跨设备或云端已经存在的数据才算红线。

只改**用户可见身份**：显示名、包名、窗口标题、更新源、文案、媒体元数据、导出标题。

## 版本与发布

- `node scripts/bump-version.js x.y.z` 一次改齐 5 个文件，`--check` 用于 CI 校验；
  `node scripts/check-identity.js` 校验各配置的身份一致。
  Android `versionCode` 由 CI 按 `major*1000000 + minor*1000 + patch` 注入。
- 发布标签：`readai-v<version>`（例：`readai-v1.3.6`）。
- CI：`.github/workflows/release.yml`
  - `windows` job：Tauri 构建 → 创建 release、上传安装包与 `latest.json`（桌面自动更新源）。
  - `android` job：`expo prebuild` → 注入 release 签名 → Gradle `assembleRelease` → 校验签名
    （含 `Android Debug` 直接失败）→ 把 APK 附到同一个 release。APK 资产名必须含 `arm64`，
    移动端更新检查按这个规则挑资产。
- 必需的仓库 secrets：`TAURI_SIGNING_PRIVATE_KEY`、`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`、
  `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。
- 签名材料（keystore、updater 私钥、密码）**永不入库**，只放 CI secrets 与密码管理器。
  `release/`、`*.apk`、`*.exe`、`latest.json` 已在 `.gitignore` 里。
- 发布前自检：`node scripts/bump-version.js --check`、`node scripts/check-identity.js`、
  `pnpm --filter @readai/core exec tsc --noEmit`（core / app / app-expo / cli 各跑一遍）、
  `pnpm --filter @readai/core test`、`pnpm --filter @readai/app-expo test`。
- 本地打 Android 包需要先 `expo prebuild`，再用
  `packages/app-expo/scripts/configure-release-signing.js` 注入签名（环境变量见脚本头注释）。
  不要用 debug keystore 发布。

## 代码约定

- pnpm workspace； Biome 负责 lint/format：`pnpm lint`、`pnpm lint:fix`。
- 测试：`pnpm --filter @readai/core test`、`pnpm --filter @readai/app-expo test`、`pnpm --filter @readai/cli test`。
- 阅读器资源由 `pnpm --filter @readai/app-expo run build:reader` 生成，别手改 `reader.html`。
- 品牌资源：logo 母版是 `packages/app/public/logo.svg`；`pnpm branding` 由它重新生成
  favicon / PWA / Expo（icon、adaptive、splash）/ Tauri 全套图标，别手改生成出来的 PNG。
- 提交前必须跑泄漏检查（脚本在本机文档仓库，仓库里不写本机路径、域名、服务名、密钥）。

## 安全

- 不要把本机路径、域名、内网地址、服务名、密钥写进代码/文档/提交信息。
- 反馈功能默认本地可用（不配置 worker 地址就不会外发）；不要指回上游的 worker。
- `.claude/settings.local.json` 是上游带进仓库的本机设置，提交前应 `git rm --cached` 并加入忽略。
- `website/` 与 `docs/` 尚未适配本发行版（站点未部署）：启用站点前先改名、改链接。
