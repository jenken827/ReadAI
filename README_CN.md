<p align="center">
  <img src="packages/app/public/logo.svg" alt="ReadAI Logo" width="120" height="120">
</p>

<h1 align="center">ReadAI</h1>

<p align="center">
  <strong>本地优先的 AI 电子书阅读器</strong><br>
  <sub>Android 与 Windows</sub>
</p>

## 关于

ReadAI 是一款电子书阅读器：书架、阅读进度和笔记都保存在你自己的设备上，并内置 AI 辅助。

代码从 [ReadAny](https://github.com/codedogQBY/ReadAny) 1.3.6 起步。

## 为什么有这个项目

ReadAI 不是要取代 ReadAny。上游更新较慢，这个项目首先是自用，同时给在 ReadAny 里
遇到问题、迟迟等不到修复的用户提供一个临时的解决方案。将来如果上游停止维护，
本项目也会继续维护下去。

本项目主要由 AI agent 开发和维护。

## 下载

| 平台 | 产物 |
|---|---|
| Android（arm64-v8a，Android 8+） | `ReadAI-<版本>-arm64-v8a.apk` |
| Windows（x64） | `ReadAI_<版本>_x64-setup.exe` |

见 [Releases](https://github.com/jenken827/ReadAI/releases)。桌面端自动更新读取同一 release 里的
`latest.json`；Android 端检查 release 里较新的 `arm64` APK。

目前不提供 macOS、iOS、Linux 构建。

### 安装前须知

ReadAI 使用独立的包名（`com.shifangyuan.readai`）和签名密钥，因此可以和 ReadAny 共存；
但也意味着**不能就地覆盖安装**，本地数据不会自动迁移。

想保留书架和笔记：先在当前使用的应用里配置好 WebDAV 同步（或导出数据），换到 ReadAI 后
从同一个远端恢复。

## 反馈问题

- 还在用 ReadAny 1.3.6？同样可以把问题提到本仓库。
- 已经在用 ReadAI？请提到本仓库，不要提到上游。本项目引入的问题不该记到 ReadAny 头上。

## 从源码构建

需要 Node.js 22、pnpm 9.15、JDK 17、Android SDK/NDK（安卓）或 Rust（桌面）。
具体命令与发布流程见本机文档仓库（与本项目同名的那份）。

```bash
pnpm install
pnpm --filter @readai/app-expo run build:reader   # 安卓阅读器资源
pnpm tauri build                                   # 桌面端
```

离线词典包在运行时从 `dict-v2` release 资产下载（中文拼音与释义、英文翻译、英中反查，
约 19MB）。构建时可用 `EXPO_PUBLIC_READAI_DICT_MIRROR` 指定一个或多个镜像 base（逗号
分隔），会排在 GitHub 地址前面依次尝试；GitHub 地址永远在最后，不设置时行为和原来一致。
AI 释义是可选的：打开词卡不会自动调用模型，点「AI 解释」按钮才会发请求。

## 版本

版本号用 `node scripts/bump-version.js x.y.z` 修改；发布标签为 `readai-v<版本>`
（例如 `readai-v1.3.6`）。发布细节见本机文档仓库（与本项目同名的那份）。

## 许可与溯源

ReadAI 基于 ReadAny 1.3.6，遵循 **GPL-3.0-or-later**（见 [LICENSE](./LICENSE)）。
保留上游的版权声明；此处的修改以同一许可证发布。

离线词典包由 [CC-CEDICT](https://www.mdbg.net/chinese/dictionary?page=cc-cedict)（CC BY-SA 4.0）、
[chinese-dictionary](https://github.com/mapull/chinese-dictionary)（MIT）和
[ECDICT](https://github.com/skywind3000/ECDICT)（MIT）生成。

<p align="center">
  <sub>GPL-3.0 · 不提供任何担保</sub>
</p>
