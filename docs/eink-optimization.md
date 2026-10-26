# 墨水屏（E-ink）适配设计

目标：让移动端在墨水屏阅读器上有可用的阅读体验。

墨水屏和普通屏幕的差别不是"颜色少"，而是三条物理约束：

1. **刷新慢**（一次全刷数百毫秒），所以任何"持续动画"都会变成拖影；
2. **局部刷新有残影**，需要偶尔全刷（GC16）清场；
3. **无背光时对比度塌陷**，浅灰文字、半透明蒙层、阴影基本看不见。

这三点决定了适配的优先级：**先消掉无意义的连续重绘，再谈配色和美化**。
读得下去比好看重要。

---

## 一、设备识别

Android 没有公开 API 能问"我是不是墨水屏"，唯一可移植的信号是设备标识：
墨水屏阅读器集中在少数品牌，`Build.MANUFACTURER` / `Build.MODEL` 相对稳定。

原生模块 `modules/eink-display`（Android，Expo local module）提供三个方法：

| 方法 | 说明 |
|---|---|
| `isEinkDevice(): boolean` | 同步，按厂商/机型串判断，结果缓存到进程 |
| `getDeviceInfo(): Record<string,string>` | 原始标识串，仅用于诊断与日志 |
| `refreshScreen(): Promise<boolean>` | 请求一次全刷除残影，不支持时安静返回 `false` |

判断顺序（命中即返回）：

1. 厂商/品牌在墨水屏品牌表里（`onyx` / `boox` / `kobo` / `remarkable` /
   `pocketbook` / `boyue` / `likebook` / `dasung` / `bigme` / `amazon` /
   `hanvon` / `tolino` / `bookeen` / `supernote` / `mobiscribe` / `meebook` …）；
2. 既做墨水屏又做普通手机的品牌（`hisense` / `xiaomi` / `ireader` / `duokan`）
   必须机型串也对得上，否则不算；
3. 机型串单独命中（`kindle` / `inkpalm` / `eink` / `note air` / `tab ultra` …）；
4. 固件线索：`ro.eink.support` 为 `1`/`true`，或存在 `ro.onyx.devicename`。

`android.os.SystemProperties` 是隐藏 API，现代 Android 上反射会被拒，
所以固件属性走 `getprop` 子进程读取，且只在前面几步都没命中时才调用。

**识别只是默认值，不是判定。** 认不出来（汉王这类小众机型有概率漏）时，
设置里的「墨水屏模式」一键手动开启即可，代价是一次点击。

### 为什么不用原生层做显示判定

App 的绝大部分 UI 是 RN 组件，原生层只能猜；把"是不是墨水屏"这一条事实
在 App 启动时问一次、然后由 JS 决定怎么表现，比在原生层逐控件判断简单得多，
也才能同时覆盖 WebView 内的阅读器。

---

## 二、"设备事实"与"用户偏好"分离

```
einkMode: "auto" | "on" | "off"        ← 用户偏好，存在 readSettings 里（仅本机）
isEinkHardware(): boolean              ← 设备事实，原生探测，进程内缓存
resolveEinkEnabled(mode) -> boolean    ← 合并：auto 跟随探测，on/off 永远优先
```

- **默认阅读值**（字号、行高、单双栏、页边距、音量键翻页、底部时钟）挂钩
  **设备事实**。即使用户关掉了墨水屏表现，一本在墨水屏上打开的书依然应该有
  合适的排版——排版是阅读舒适度问题，不是渲染问题。
- **表现层**（关动画、去阴影、高对比配色、全刷按钮）挂钩 **合并结果**。
  用户说关就关。

`einkMode` 是**本机字段**。它描述的是"这台设备长什么样"，
换设备没有任何意义，所以不进云端同步，也不应被同步覆盖。

副作用（有意保留）：手动开/关这个开关同时成了**在普通手机上预览墨水屏样式**的入口。

---

## 三、阅读器侧：foliate 的 `eink` 属性

`packages/foliate-js` 上游本身带一个 `eink` 属性（paginator：有它就不做
拖动跟随、不做回弹、不做动画滚动，翻页退化成整页替换）。移动端此前从未设置它，
等于白送的一行优化。

阅读器（`assets/reader/reader.template.html`）新增：

- `setEinkMode(enabled)`：唯一的开关入口，落两件事——
  - `renderer` 上 `eink` 属性（**每次 flow 模式变化都要重设**，因为
    分页/滚动切换会换掉 renderer 元素）；
  - 每个文档（顶层 + 书内所有 iframe）的 `data-eink` 属性，供 CSS 分支。

两个属性值**都要写**（`'true'` 和 `'false'`），这样非墨水屏那一半规则也能共享选择器。

RN → WebView 的传递走既有的 `applySettings` 链路：`{ eink: boolean }`。
该分支在 `applySettings` 里放在 renderer 判空**之前**——设置可能在书渲染完成前
到达，那时候必须先记住这个值。

### 什么时候重设

`applyRendererFlowMode()` 是渲染器形态变化的唯一收口，`eink` 属性在那里重设，
覆盖三个调用点（章节加载、applySettings、PDF/固定版式分支）。

---

## 四、消掉持续重绘（P0 主体）

按"每帧都在刷面板"的严重程度排序：

| 位置 | 原行为 | 墨水屏下 |
|---|---|---|
| 阅读器拉书签 | 每个 touchmove 过桥一次，宿主整屏 `translateY` 跟手 | 不过桥，只留本地提示气泡；抬手时宿主复位一次 |
| 书卡加载态 | 1s/圈 无限旋转 | 静态图标 |
| 同步按钮 | 同步期间无限旋转 | 静态图标 |
| 同步设置 | 数据库阶段透明度来回脉动 | 静态 |
| TTS 迷你条 | 播放中 600ms 缩放脉动 | 静态 |
| TTS 悬浮球 | 两层 1.6s 涟漪缩放+淡出 | 静态 |
| 阅读器加载态 | 两层 `ActivityIndicator` | 纯文案 |
| 启动动画 | 深色底 + 无限浮动/倾斜 | 直接跳过，立即交接 |

"整屏位移"是最伤的：内容跟手意味着每个 touchmove 都让整块面板重画一次，
而墨水屏一次刷新要几百毫秒，手指还没松就已经糊成一片。
本地小气泡只是局部刷新，可以留。

---

## 五、配色与对比度

新增 `ink` 主题（`styles/ThemeContext.tsx`），纯黑白灰：

- 前景压到 `#000000`，装饰性灰从 `#7c7c82` 提到 `#333333`
  （原色在无背光墨水屏上几乎看不见）；
- 强调色、危险色一律降到黑，用**字重和边框**表达层级；
- 高亮色变成灰阶阶梯——墨水屏上任何色相都渲染成同一档灰，
  色板不应该承诺颜色；
- 墨水屏为默认主题；**已保存过的主题选择依然生效**（用户选过就听用户的）。

阅读器内额外注入（`EINK_DOC_CSS`）：

```css
html[data-eink='true'] ::selection { background: #000 !important; color: #fff !important; }
html[data-eink='true'] a { text-decoration: underline !important; }
```

两个细节值得记住：

- 半透明高亮在灰阶上等于没有，选中改为**反色**；
- 这段 CSS **无条件注入**——选择器自带 `data-eink` 守卫，非墨水屏下是空规则，
  于是切换模式不需要重建 CSS；
- 必须带 `html[...]` 前缀提高优先级：主题块里的 `::selection`
  是用 `!important` 写的，只有优先级更高才能在同时 `!important` 时胜出。

---

## 六、全刷（除残影）

`EinkRefreshController` 用反射依次尝试三种厂商补丁，命中第一个即返回：

| 入口 | 来自 |
|---|---|
| `View.refreshScreen(l,t,r,b,mode)` | Qualcomm / Onyx BOOX |
| `View.postInvalidateDelayed(delay,l,t,r,b,mode)` | NTX / Freescale |
| `View.requestEpdMode(View.EINK_MODE, boolean)` | Rockchip 系 |

刻意**不做**两件事：

- **不打包厂商 SDK**。那些类在没装 SDK 的机器上不存在，这条路必然失败；
- **不接管刷新循环**（例如 Onyx 的 `setWaveformAndScheme`）。
  自己拥有整条更新链路才该这么干，否则一旦没接好，之后所有刷新都可能被冻住。

拿不到就返回 `false`，是"没有这个能力"，不是错误。

---

## 七、待办

- **P1**：设置面板自动隐藏动画、章节切换、笔记跳转高亮闪动（3 次）在墨水屏下收敛；
  高亮块改 `difference` 蒙层；设置页提供「全刷」入口；阅读时保持常亮。
- **P2**：亮度和对比度调节（依赖厂商接口，能拿到才做）；
  进度在 `visibilitychange` 时落盘，避免切后台丢进度；
  纵向排版 / PDF 的 `scrolled` 模式适配。
- **P3**：启动图浅色化（当前原生启动图是深色，会闪一下黑；
  这是品牌决策，影响全部设备，需要单独定）。

---

## 八、踩过的坑

- **看图说话前先确认现状**。最初以为翻页有动画，实际移动端从未设置 `animated`，
  翻页本来就是瞬时的；真正的问题是持续重绘、整屏位移和对比度，
  方向搞错会白做很多改动。
- **`data-eink` 光设不写 CSS 等于没做**。属性必须落到每个书内 iframe 上，
  否则 `::selection` 在正文里仍然是主题块的半透明蓝。
- **`getprop` 探测要放在最后**，并且**不要在 `isEinkDevice()` 的日志里调 `deviceInfo()`**——
  后者内部会回头调 `isEinkDevice()`，直接自递归。日志只读 `Build.*` 字段。
- **改 `assets/reader/reader.template.html` 后必须跑 `build:reader`**。
  `reader.html` 是提交进仓库的构建产物，忘了这一步等于没改。
- **`packages/foliate-js` 是桌面端与移动端共用的**。任何改动都要 `isEink` 守卫，
  否则会给桌面端引入莫名其妙的行为。
- **新增阅读设置字段要同时改两处默认值来源**：移动端
  `packages/app-expo/src/stores/settings-store.ts` 与桌面端
  `packages/core/src/stores/settings-store.ts`。
- **在真机验证全刷**：`EinkRefreshController` 的三条反射路径只在部分机型上确认过，
  汉王（大概率 Rockchip）需要真机跑一遍并看日志
  （过滤 tag `ReadAnyEink`），据此判断走的是哪条路径。
