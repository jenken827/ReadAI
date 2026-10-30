# 划词词典（词卡）设计

> 状态：**移动端 P1 + P2 已实现**，桌面端与生词本浏览页在 P3（见 §11）。
> 目标是把「划词 → 跳到 AI 对话里手打提示词」换成「划词 → 原地出一张词典卡」。
> 参照对象是墨水屏阅读器自带的划词词典（多来源并列 + 底部划词菜单）。

## 一、要解决的问题

改造前，划词后弹出工具条（高亮 / 笔记 / 复制 / 翻译 / AI / 朗读），查一个词只有两条路：

- **翻译**：打开底部 `TranslationPanel`，带语言与翻译服务商选择器，走机器翻译链路 —— 不产拼音、不分词性、没有「词」这个单位；
- **AI**：跳 `BookChatScreen`，选中文本只当作引用塞进上下文，用户还得自己打「输出拼音和意思」。

两者都不是词典：都要多一步，都不给拼音，都不缓存，第二次查同一个词还是全新一轮。

目标：

1. 划词 → 卡片**原地**出现，不换页面、不弹键盘；
2. 卡片里有：词条、拼音、中文释义、英文对应、朗读、加入生词本；
3. 第二次查同一个词 **< 50ms** 出结果（缓存）；
4. 断网 / 没配模型也能查（离线词典包）；
5. 墨水屏上不拖影、不闪、不滚动。

## 二、对照参考实现

| 参考实现里的元素 | 我们的做法 |
|---|---|
| 划词后卡片自动弹出，划词菜单保留在卡片底部 | 采纳：卡片底部就是 `SelectionActions` 动作条（与浮层同一份组件） |
| 头部：词条 + 发音 + 「打开词典」 | 头部：词条 + 拼音 + 发音；「打开词典」改成卡片内展开，不外跳 |
| 正文按词典来源分块并列（汉英双解 / 汉语 / 古汉语 …） | 按**来源**分块：离线词典（汉英）、AI 释义。每块带来源小标签 |
| 「词典选择」页：勾选启用哪些词典 | 设置 → 词典：来源开关 + 离线包管理 |
| 底部：加入生词本 / 打开生词本 | 「加入生词本」已实现；生词本浏览页见 P3 |
| 正文超长时左右翻页 `‹ 1/2 ›` | 暂用卡片内滚动（`ScrollView`），分页留作后续（见 §11） |
| 只支持划中的字/词 | 一句/一段不弹词典卡，退回原浮层（句子走翻译）；浮层上有「查词典」按钮可手动开 |

## 三、交互规格

### 3.1 触发

- 选区稳定 300ms（沿用 `reader.template.html` 现有的 `selectionchange` 防抖）后：
  - 1–4 个汉字，或 1–2 个英文词 → **自动弹出词卡**（设置项「划词后自动查词」，默认开）；
  - 其他（整句 / 跨段 / 带标点）→ 只弹原工具条；此时工具条上的「查词典」按钮可以强制开卡。
- 卡片底部直接内嵌动作条，不会「先小工具条、再变大卡片」两段跳。
- 卡片打开时先出已缓存/离线内容（毫秒级），AI 释义到了再补一块（§7）。

### 3.2 线框

```
┌────────────────────────────────────────────┐
│ 霰  xiàn 🔊                           ✕    │  ← 词条 22sp / 拼音 18sp / 触摸区 40
├────────────────────────────────────────────┤
│ 离线词典                                    │
│ graupel；snow pellet；soft hail            │
│                                            │
│ AI 释义 · 已缓存                            │
│ 名                                          │
│ 空中水蒸气遇冷凝成的小冰粒，多在雪前雪后降落。│
│ 例 霰雪雨雹，一时皆下。（《柳毅传》）        │
├────────────────────────────────────────────┤
│ [加入生词本] [整段翻译]                     │
├────────────────────────────────────────────┤
│  划线   笔记   复制   翻译   AI   朗读     │  ← 与浮层同一套 SelectionActions
└────────────────────────────────────────────┘
```

- 宽：`min(屏宽 - 20, 560)`；高：内容自适应，上限 `0.74 × 屏高`，超出滚动。
- 位置：优先锚在选区下方，放不下换上方，两头都放不下贴顶部（卡片很高时锚定没有意义）。
- 关闭：点卡片外、点 ✕、翻页；**墨水屏上关闭时请求一次全刷**清残影（不支持的硬件安静返回）。
- 墨水屏约束：不用 `Modal`（避免弹层动画 + 半透明蒙层）、无阴影、无骨架动画，查询中就是一行静止的「查询中…」。

### 3.3 设置项（设置 → 词典）

| 设置 | 键 | 默认 |
|---|---|---|
| 离线词典来源 | `dict-store.sources.offline` | 开 |
| AI 释义来源 | `dict-store.sources.ai` | 开 |
| 划词后自动查词 | `readSettings.autoDictLookup` | 开 |
| 把所在句子发给 AI | `readSettings.dictSendContext` | 开 |
| 离线词典包下载 / 导入 / 删除 | `dict-store.pack*` | 未下载 |

## 四、词条规范化与路由

```ts
type DictQuery = { kind: "zh" | "en"; term: string; raw: string; context: string };
```

规范化（`packages/core/src/dict/normalize.ts`，纯函数）：

1. 折叠空白（跨行选择压成一行）；
2. 首尾剥掉标点/括号/引号（`【】《》「」『』""''()（）[]、。，；：！？…—~·` 等），剥两遍（`（ 芥蒂 ）` → `芥蒂`）；
3. 拉丁词内部的 `-` `'` 保留（`well-known`、`don't`）。

路由：

| 条件 | kind | 处理 |
|---|---|---|
| 全汉字且 1–4 字 | `zh` | 离线包（整词 → 首字回退）→ AI |
| `^[A-Za-z][A-Za-z'’-]*( 词){0,1}$` | `en` | 离线包反查表 → AI |
| 5 字以上 / 含标点 / 跨段 | `sentence` | 不弹词卡，走翻译面板 |

`context` 由阅读器 WebView 在 `postToRN("selection")` 里带出（`getSelectionContext()`：取选区最近块级祖先的文本，压成一行、限 200 字，以选中文字为锚点截中间），只用于 AI 消歧，**不进缓存键**。

## 五、拼音

拼音优先本地数据，绝不让模型生成 —— 多音字上模型错得很多，错一个声调就毁掉整个词条。

`DictEntry.pinyinOrigin` 标明来源，优先级 `offline(1) > local(0) > ai(2)`（`pickPinyin`）：

1. 离线包 `entry.pinyin`（CC-CEDICT 词/字级条目，多个读音合并成 `hǎo；hào`；`银行 → yín háng` 天然消歧）；
2. 注音词典（`{appData}/dicts/zh/pinyin-words.json`，pinyin-pro `modern.json`，词级 + 词频，注音功能下载的那份）；
3. 都没有才用 AI 给的拼音。

实测：`霰 → xiàn`、`芥蒂 → jiè dì`、`银行 → yín háng`；数字调 → 带调（`xian4 → xiàn`、`lu:4 → lǜ`、`de5 → de`）在 core 与建包脚本两边各有一份实现，`dict-pack-builder.test.ts` 拿同一组音节钉住两边结果一致。

## 六、离线词典包

### 6.1 数据源

CC-CEDICT（汉英，CC BY-SA 4.0），官方导出 `cedict_1_0_ts_utf-8_mdbg.txt.gz`。实测（2026-10-29 源）：

| 指标 | 实测 |
|---|---|
| 条目行数 / 去重后词条 | 125,324 / **121,558**（3,133 个词条有多读音或多义，**必须合并**而不是 `OR IGNORE`） |
| 源文件 | CRLF，9.87MB 纯文本 / 3.98MB gzip |
| 生成的 TSV（释义取前 6 条） | **9.99MB** |
| gzip 后下发 | **4.43MB** |
| 反查词 | 53,632 |
| 导入后 SQLite | 约 13–16MB（设备上生成，不下载） |

结论：**不进 APK**，可选下载（约 4.4MB 下载 / 15MB 落盘）。中文释义不来自这个包（见 §6.5）。

### 6.2 建包（`packages/app-expo/scripts/build-dict-pack.mjs`）

1. 下载 CEDICT（按魔数判断 gz，不看扩展名）；
2. **去掉行尾 `\r`**（官方导出是 CRLF，不去掉整包几乎匹配不到，只出 1 条）；
3. 按简体合并多行：读音去重并列，释义按出现顺序去重、每条词条最多 6 条；
4. 数字调 → 带调；
5. 建英文反查表；
6. 产出 `zh-dict.tsv.gz` + `zh-dict.manifest.json`（条目数、字节数、sha256、许可、源日期）。

**为什么是 TSV 而不是直接生成 SQLite**：构建端不必装 SQLite 依赖，包体也小（4.4MB 对 6–7MB）；导入在设备上做一次（几秒到十几秒，取决于设备，有真进度）。

**反查表排序**（`buildReverseIndex`）是最容易做错的一步，实测踩了两次：

- 只按「词条长度」排 → `bank` 给出 `厓 圯 坋 垠 培 塄`，最该出现的「银行」排在十名开外；
- 引入词频（同 `@pinyin-pro/data` 的 `modern.json`，只用来排序）后 → `bank → 银行 贷款 岸 …`、`book → 书`、`run → 走`、`walk → 走`、`apple → 苹果`。

排序键：词频降序 → 命中主释义优先 → 词条长度升序，取前 8 条。

### 6.3 运行时导入

`packages/app-expo/src/lib/dict/dict-db.ts`：

```sql
dict_entry(term TEXT PK, pinyin TEXT, defs TEXT) WITHOUT ROWID
dict_reverse(word TEXT PK, terms TEXT NOT NULL) WITHOUT ROWID
dict_meta(key TEXT PK, value TEXT NOT NULL) WITHOUT ROWID
dict_cache(term TEXT, source TEXT, payload TEXT, created_at INTEGER, PRIMARY KEY(term, source)) WITHOUT ROWID
```

- 独立库 `readai-dict.db`，**不碰主库**（可丢弃、不参与同步、不参与迁移）；
- 导入：`gunzip`（fflate）→ 逐行解析 → 预编译语句 + 事务，每 2000 行回调一次进度；
- 查询：主键命中；中文整词没有就退回首字；英文走反查表再回表取前 5 条；
- 缓存只存 AI 结果（离线本来就快），保留 5000 条 / 90 天。

### 6.4 分发

- URL 在 `packages/core/src/dict/pack-meta.ts`，指向本项目 release 的固定 tag `dict-v1`（与 `readai-v*` 分开，跟应用版本解耦）；
- `.github/workflows/dict-pack.yml` 手动触发：构建 → 传 artifact → 挂到 `dict-v1`；
- 也支持「从文件导入」（`DocumentPicker`），没网 / 自建镜像都能用；
- 许可：关于页与设置页都标注 CC BY-SA 4.0 + CC-CEDICT 出处；我们只做格式转换与合并。

### 6.5 中文释义的来源限制

| 数据源 | 内容 | 许可 | 结论 |
|---|---|---|---|
| CC-CEDICT | 拼音 + 英文释义 | CC BY-SA 4.0 ✅ | 就是离线包 |
| 《重编国语辞典》（萌典） | 中文释义，繁体 | CC **BY-ND**（禁止改作，转简体属灰区） | 不内置 |
| 新华字典 / 汉典 | 中文释义最好 | 版权数据 | 不内置 |
| 中文维基词典 | 中文释义 | CC BY-SA ✅ | 待评估（质量参差、要蒸馏） |
| **AI** | 中文释义、词性、例句 | — | **当前方案** |

所以卡片里「拼音 + 英文」离线可得，「中文释义」由 AI 提供；没配模型时卡片仍然可用（只是没有中文释义）。

## 七、AI 兜底

`temperature: 0`、`maxTokens: 400`、`streaming: false`，用设置里当前激活的端点（`createChatModelFromEndpoint`）。

**System**

```
你是精简词典。只输出 JSON，不要 markdown，不要解释。
```

**User**

```
词条：{{term}}
上下文：{{context}}
按此 JSON schema 输出：
{"pinyin":string,"pos":string[],"defs":string[],"en":string[],"example":{"text":string,"source":string}}
规则：
1. 释义用简体中文，最多 3 条，每条不超过 80 字；
2. defs 按该词在当前上下文里的义项排序，最可能的放第一条；
3. en 给 1–3 个英文对应词或短语；
4. example 可选，只能取自上下文里已有的句子，不要自造；
5. 词条是中文：defs 用简体中文，en 给英文对应；词条是英文时互换；
6. 不要解释词典本身，不要输出 JSON 以外的任何字符。
```

实现要点：

- zod 校验结构；去 ```json 围栏、取第一个 `{...}`；释义截断到 80 字、最多 3 条；
- 失败不抛给用户：卡片显示「AI 释义暂不可用 + 重试」，离线/拼音照常显示；
- 缓存命中直接标「（已缓存）」，不再发请求；
- 隐私开关 `dictSendContext` 关掉后只发词条、不发句子；
- 模型没配 / 没 key：卡片显示「未开启 AI 释义」，不算错误。

## 八、生词本

不另建表：一条 `Note` 打上 `VOCAB_TAG`（`生词`）就是生词，`title` 是词条、`content` 是拼音+释义+英文+例句、`cfi` / `bookId` / `chapterTitle` 照写。同步、导出、搜索、统计全部现成。

浏览页（`screens/notes/VocabularyScreen.tsx`）、复习、Anki 导出是 P3。

## 九、代码落点（已实现）

新增 `packages/core/src/dict/`：

| 文件 | 内容 |
|---|---|
| `types.ts` | `DictEntry` / `DictQuery` / `DictKind` |
| `normalize.ts` | 词条抽取、路由、上下文裁剪 |
| `pinyin.ts` | 数字调 → 带调、多读音合并、词级拼音 |
| `offline.ts` | 包内行解析、候选计划、反查候选 |
| `ai-dict.ts` | prompt、zod 校验、一次调用 |
| `lookup.ts` | 编排：离线 → 缓存 → AI，分段回调 |
| `pack-meta.ts` | 包地址 / 格式版本 / 许可 |
| `__tests__/{normalize,pinyin,dict}.test.ts` | 43 个用例 |

新增 `packages/core/src/stores/dict-store.ts`（包状态 + 来源开关，persist）。
`core` 的 `package.json` 增加 `./dict`、`./dict/*` 导出。

新增移动端：

| 文件 | 内容 |
|---|---|
| `lib/dict/dict-db.ts` | 独立 SQLite：导入、查询、缓存 |
| `lib/dict/dict-pack-service.ts` | 下载（带进度）/ 本地导入 / 删除 / 启动对账 |
| `lib/dict/dict-lookup-mobile.ts` | 装配离线查询、拼音、AI invoker |
| `hooks/use-dict-lookup.ts` | 卡片的数据状态机（分段渲染 + 重试） |
| `components/reader/DictionaryCard.tsx` | 词卡 |
| `components/reader/SelectionActions.tsx` | 抽出的动作条（浮层与词卡共用） |
| `components/reader/SelectionNoteModal.tsx` | 抽出的笔记弹窗（同上） |
| `screens/settings/DictSettingsScreen.tsx` | 设置 → 词典 |
| `scripts/build-dict-pack.mjs` | 建包 |
| `src/lib/dict/dict-pack-builder.test.ts` | 建包脚本与 core 的一致性测试 |

改动：

| 文件 | 改动 |
|---|---|
| `assets/reader/reader.template.html` | `getSelectionContext()`，`selection` 消息多带 `context`；重新生成 `reader.html` |
| `hooks/use-reader-bridge.ts` | `SelectionEvent.context?: string` |
| `components/reader/SelectionPopover.tsx` | 改用抽出的动作条 + 笔记弹窗；新增「查词典」按钮 |
| `screens/ReaderScreen.tsx` | 短词 → 词卡 / 整句 → 浮层；生词本写入；进页面时对账词典包 |
| `screens/settings/ProfileScreen.tsx`、`navigation/RootNavigator.tsx` | 新增「词典」入口与路由 |
| `types/book.ts` | `autoDictLookup`、`dictSendContext` |
| `types/annotation.ts` | `VOCAB_TAG` |
| `i18n/locales/*/{reader,settings}.json` | 7 种语言的新文案（locale parity 测试盯着） |
| `package.json`（app-expo） | `fflate` 依赖、`build:dict-pack` 脚本 |

## 十、验收

已完成的自检：

- `pnpm --filter @readai/core test`：704 通过（含新增 43）；
- `pnpm --filter @readai/app-expo test`：45 通过（含建包 8）；
- `tsc --noEmit`：core / app-expo 均通过；
- `biome lint`：新增文件无 error；
- `build:reader` 重新生成 `reader.html`；
- 建包实测：121,558 词条 / 53,632 反查 / 4.43MB。

实机验收清单（需要在真机上过一遍）：

1. 选「芥蒂」→ 卡片原地出现，拼音 `jiè dì` 立刻显示；有模型时 1–3s 补出中文释义；
2. 再选同一个词 → 卡片立刻出（AI 那份标「已缓存」）；
3. 飞行模式 + 已装包 → 仍有拼音与英文；未装包 → 一行提示，不崩；
4. 选整句 → 不出卡，浮层照旧；浮层「查词典」能开卡；
5. 关掉「划词后自动查词」→ 划词只出浮层；
6. 墨水屏上：卡片出现/关闭是否残影明显、关闭后全刷是否可接受；
7. 生词本：加入后到笔记页能看到带「生词」标签的条目。

## 十一、后续（P3 及未尽事项）

- **生词本页**：列表、按书筛选、复习、Anki/CSV 导出；
- **桌面端**：`packages/app/src/components/reader/SelectionPopover.tsx` 换成同一张卡（core 已平台无关，只差 UI 与 SQL 适配）；
- **长内容分页**：现在是卡片内滚动；墨水屏上滚动会连续局部刷新，改成 `‹ 1/2 ›` 更好；
- **自定义词典导入**：用户自备 StarDict（`packages/foliate-js/dict.js` 里已有读取器，只是没接线）或 MDict（要新解析器）；
- **中文释义离线化**：若要断网也有中文释义，接中文维基词典（CC BY-SA）蒸馏包。

## 十二、风险与坑（实测）

- **多音字**：拼音必须词级取；单字要显示全部读音（`hǎo；hào`）。
- **CEDICT 是 CRLF**：不去 `\r` 会把整包解析成 1 条。
- **反查排序**：只按长度排会把生僻字顶到最前（`bank → 厓`），必须带词频。
- **同名条目要合并**：`苹果` 有「apple」和「Apple（公司）」两条，`行` 有 háng/xíng。
- **墨水屏**：卡片出现/消失各触发一次局部刷新；不要滚动动画、不要骨架；关闭后主动全刷一次。
- **WebView 内存**：词典数据只在 RN 侧，不注入阅读器 WebView。
- **自动弹的误触**：长按选词可能伴随一次「点空白」，现有 `selectionTapGuard` 已处理，卡片不要再抢触摸。
- **隐私**：AI 释义默认会把词条 + 所在句子发给模型，设置里可关。

## 十三、不做的事

- 不内置任何版权词典（新华字典/现代汉语词典/汉典数据）；
- 不做云端词典服务（要维护、要备案，也和「本地优先」冲突）；
- 不为查词单独做搜索页：查词历史从生词本里看。
