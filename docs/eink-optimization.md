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

## 七、P1 / P2：动效收敛、全刷入口、常亮、后台落盘

### 7.1 弹层与自动隐藏动效（P1）

墨水屏上"动一下"的代价是整块面板重画一次，所以**任何过渡都不值得**。
统一原则：**e-ink 下直接跳到终态**，不是缩短时长。

| 位置 | 原行为 | 墨水屏下 |
|---|---|---|
| 阅读器工具栏/底部坞自动隐藏 | 180ms 位移过渡 | `setValue` 直接落位 |
| 阅读器各弹层（设置 / 目录 / 笔记 / 页笔记 / 翻译 / 划词 / 章节翻译 / 音色 / TTS） | `animationType="slide"`（或 `fade`） | `"none"`，一次画完 |
| **章节切换** | foliate 把整屏淡出再淡入（`#container` 有 `transition: opacity 50ms`） | 不淡，一次性揭示（见下） |
| 进度条滑块 | 拖动时弹簧放大 1.5× | 直接改尺寸 |
| 书签飘带 | 弹簧滑入 | 直接到位 |
| 拉书签回弹 | 180ms 复位 | 直接复位（该手势在墨水屏下本就不过桥） |
| 笔记跳转高亮 | 闪 3 次（每次 = 加/删标注两次重绘） | 闪 1 次 |

章节切换那一项**必须改 `packages/foliate-js`**：`#container` 在 closed shadow root
里，模板的样式够不到。做法是用 foliate 自己的 `eink` 属性当守卫，跳过两处淡入淡出：

- `#display()`（首次载入 / 书写方向变化）：`const fade = !this.hasAttribute('eink')`；
- 复用已加载视图那条路径：`const blank = (!this.scrolled || this.noContinuousScroll)
  && !this.hasAttribute('eink')`（原来那句注释已经说了滚动模式为什么不淡，
  墨水屏是同一个理由——淡出就是**整屏白闪**）。

桌面端从不设 `eink`，所以桌面端行为一行没变；这条守卫由
`src/lib/eink/reader-eink.test.ts` 盯着，同时校验 `reader.html` 确实重新打包过。

`useEinkModalAnimation()` 是弹层的统一入口；它和 `useEink()` 都读**合并结果**，
所以设置里手动开关能立即生效（也就能在普通手机上预览）。

### 7.2 高亮块改 `difference` 蒙层（P1）

半透明色块在灰阶上等于没有。墨水屏下改为**反色蒙层**：

```css
html[data-eink='true'] {
  --overlayer-highlight-opacity: 1;
  --overlayer-highlight-blend-mode: difference;
}
```

foliate 的 `Overlayer.highlight` 与模板自己的 `drawTTSHighlight` 本来就读这两个
自定义属性（默认 `1` / `normal`），只是从来没人设置过——所以这里不需要改 foliate。
配套地，e-ink 下**填充色强制成不透明白**（`draw-annotation` 处理器），
白底 `difference` 就是干净的"黑块白字"；笔记的波浪线也改成白色，
否则黑线画在反色后的黑底上看不见。

副作用（可接受）：墨水屏上高亮不再表达颜色。灰阶面板上本来也区分不出来。

### 7.3 设置页入口（P1）

- **「全刷屏幕」**：调原生 `refreshScreen()`，是唯一值得交给用户的全刷时机——
  有没有残影只有他自己看得见。不支持时如实显示「此设备不支持全刷」。
- **「阅读时保持常亮」**：阅读设置项，墨水屏默认开。原生用
  `FLAG_KEEP_SCREEN_ON` 而不是 WakeLock——不需要权限，且作用域是当前窗口，
  就算 JS 忘了关也会随 Activity 一起消失。

### 7.4 亮度和对比度（P2，能拿到才做）

没有公开 API，只能反射厂商打在 `android.view.View` 上的方法。与全刷不同的是，
这里**猜错会被用户看见**，所以规则更严：

- 只调用**确实存在**的方法，并且**不用** `setBrightness` 这种通用名
  （无关的 View 子类可能有同名不同义的方法）；
- 先探测、再决定是否显示控件：探测不到就**不显示**，而不是显示一个无效控件；
- 档位按 0–255 发（Rockchip 系常见约定），步进式加减，**只有用户按了才下发**，
  打开设置页不会擅自改动亮度。

探测结果与每次下发的值都打 `ReadAnyEink` 日志，真机上一眼能看出走没走通。

对比度同理。两者在多数机型上都探测不到，这是正常结果。

### 7.5 后台落盘（P2）

进度保存是 5 秒节流 + 尾调用。**App 切到后台后定时器不再运行**，所以
"翻完页立刻切后台/被杀"这一段进度会丢。现在 `AppState` 离开 `active` 时
调用节流器的 `flush()` 立即落盘（`throttle` 因此新增了 `flush` / `cancel`，
桌面端不受影响）。

为什么是 `AppState` 而不是 WebView 里的 `visibilitychange`：**待落盘的数据只在 RN 侧**。
阅读器每次翻页都立刻 `postToRN('relocate')`，WebView 里不攒任何东西，它也没有
写库的能力；攒着的是 RN 那个 5 秒节流器。而 WebView 变 hidden 的两种情形——
App 切后台、阅读页被弹层盖住——前者正是 `AppState` 报的，后者 RN 的定时器照常跑，
不会丢。所以真正需要"藏起来之前赶紧写一次"的时机就是 `AppState`，
在 WebView 里再挂一个 `visibilitychange` 只会重复上报同一个进度。

### 7.6 纵向排版与 PDF 的 `scrolled` 模式（P2）

查证后**没有需要改的地方**，但把结论固定下来：

- 纵向排版与 PDF 的滚动模式都走同一个 `applyRendererFlowMode()`，而 `eink`
  属性在该函数**最开头**重设，三种渲染器形态（分页 / 滚动 / 固定版式）都覆盖到了；
- `ink` 主题**不进** `PDF_THEME_FILTERS`。那张表只有 `dark` / `sepia` 两项，
  作用是让白纸页面匹配深色外壳；墨水屏本来就是白底，`!filter` 分支让页面
  原样渲染（不反色，也省掉一次全屏重绘）；
- 滚动模式本来就不淡（复用已加载视图那条路径里，作者已经为滚动模式关掉了淡入淡出，
  理由正是"淡出会造成整屏白闪"）。纵向排版 / PDF 走的就是这条路径，所以章节切换的
  白闪只在**分页模式**下发生，修法见 7.1。

---

## 八、P3：启动图浅色化

启动过程其实是**三层**，颜色必须完全一致，否则任何一层换色都会闪一下：

| 层 | 位置 | 颜色来自 |
|---|---|---|
| 原生启动窗口 | `app.config.js` → prebuild 生成 `values` / `values-night` 资源 | `expo.splash.backgroundColor` / `dark.backgroundColor` |
| bootstrap 占位视图 | `src/App.tsx` | `src/lib/splash-colors.ts` |
| 动画启动图 | `src/components/splash/AnimatedSplash.tsx` | 同上 |

第 1 层没法 import 第 2、3 层用的常量（原生资源是 prebuild 从 `app.config.js`
生成的），所以颜色在第 2、3 层只定义一次，第 1 层由
`src/components/splash/splash-colors.test.ts` 对着 `app.config.js` 做一致性检查 ——
改了一边忘了另一边就会红。

**不做成"一律浅色"**：`userInterfaceStyle` 是 `automatic`，夜间模式下浅色启动图
反而变成闪白。所以走 `values-night`：浅色模式 `#ffffff`，夜间模式沿用品牌深蓝
`#05042B`（`splash.dark`）。墨水屏设备现实中都在浅色模式，因此拿到的是浅色启动图。

顺带两件事：

- **启动图图标**：`assets/splash-icon.png` 是"深蓝圆角方块 + 白色幽灵"，本身带
  圆角透明。prebuild 会把它按 `backgroundColor` 合成成不透明位图，所以浅色模式下
  得到的正好是"白底 + 深蓝圆角块"，和桌面图标一致 —— 不需要新素材。
- **状态栏图标**：`Theme.SplashScreen` 自己不设 `windowLightStatusBar`，于是从
  父主题（`Theme.DeviceDefault.NoActionBar`，深色）继承 `false` = 白色图标。
  浅色启动图配白色图标等于看不见，所以加了 `plugins/withSplashStatusBar`，
  按 light / dark 分别给 `@bool/splashscreen_light_status_bar`。
  绕一层 `@bool/` 是因为 style 在 `values-night` 下是**整体替换**而非合并。
  它只作用在 `Theme.App.SplashScreen`，不影响 `AppTheme`（应用内状态栏由
  edge-to-edge + `expo-status-bar` 运行时决定）。

**已知残留**：若把墨水屏设备的系统设成深色模式，原生启动图仍会是深蓝（因为原生
启动窗口在 `onCreate` 之前就画好了，JS 层的 e-ink 判定赶不上），这一下闪白消不掉。
属于系统配色与设备能力冲突，不打算再动。

---

## 九、踩过的坑

- **看图说话前先确认现状**。最初以为翻页有动画，实际移动端从未设置 `animated`，
  翻页本来就是瞬时的；真正的问题是持续重绘、整屏位移和对比度，
  方向搞错会白做很多改动。
- **`data-eink` 光设不写 CSS 等于没做**。属性必须落到每个书内 iframe 上，
  否则 `::selection` 在正文里仍然是主题块的半透明蓝。
- **`getprop` 探测要放在最后**，并且**不要在 `isEinkDevice()` 的日志里调 `deviceInfo()`**——
  后者内部会回头调 `isEinkDevice()`，直接自递归。日志只读 `Build.*` 字段。
- **改 `assets/reader/reader.template.html` 后必须跑 `build:reader`**。
  `reader.html` 是提交进仓库的构建产物，忘了这一步等于没改。
- **模板的内联脚本构建期原本不解析，一个反引号就能让整个阅读器静默失效**。
  `build-reader.js` 只把 foliate 打进占位符，模板自带的那段 `<script>` 是**原样拷过去**的：
  在 `EINK_DOC_CSS` 这种模板字符串的注释里写了带反引号的词，模板字符串会提前结束，
  整段脚本解析失败——WebView 既不报错也不回 `ready`/`openBook`，点开书只会一直停在
  加载界面，日志里什么都没有。现在 `build:reader` 会用 `vm.Script` 校验模板与产物的
  每个内联脚本（`reader-template-syntax.test.ts` 同样锁住），这类错误会在构建期直接失败；
  即便如此，**模板里的注释也不要再用反引号**。
- **`packages/foliate-js` 是桌面端与移动端共用的**。任何改动都要 `isEink` 守卫，
  否则会给桌面端引入莫名其妙的行为。
- **新增阅读设置字段要同时改两处默认值来源**：移动端
  `packages/app-expo/src/stores/settings-store.ts` 与桌面端
  `packages/core/src/stores/settings-store.ts`。
- **在真机验证全刷**：`EinkRefreshController` 的三条反射路径只在部分机型上确认过，
  汉王（大概率 Rockchip）需要真机跑一遍并看日志
  （过滤 tag `ReadAnyEink`），据此判断走的是哪条路径。
- **foliate 的 `eink` 属性在"翻页动效"这件事上是空转的**。它在那几处都串在
  `this.hasAttribute('animated')` 之后，而移动端从不设置 `animated`，所以
  "翻页瞬时"本来就成立，`eink` 只是把这件事写明确；**不要把它当成唯一的保障**，
  也不要因为设了它就以为拖拽/回弹一定关掉了。它真正起作用的地方是 7.1 里那个
  章节切换的淡入淡出守卫（`!this.hasAttribute('eink')`）。
- **foliate 的 shadow root 是 `mode: 'closed'`**。`renderer.shadowRoot` 从外面读是
  `null`，分页器内部的样式（例如 `#container` 的 50ms 透明度过渡）**无法从模板覆盖**。
  要动那一层只能改 `packages/foliate-js`，所以改之前先确认两件事：桌面端会不会受影响、
  这个改动是不是非做不可。章节切换的淡入淡出就是这种情况——它是**每换一章白屏闪一下**，
  属于必须做的，于是用 foliate 自己的 `eink` 属性（只有移动端会设）当守卫，
  桌面端一行行为都没变。
- **`data-eink` 要写在 `documentElement` 上**。自定义属性靠继承传进正文，
  写在 `body` 上虽然 `html[...]` 选择器也能命中（因为 `html` 是根元素），
  但 `--overlayer-*` 这类要往下继承的变量必须落在根上才不会被中间层覆盖。
- **反射控制类接口（亮度/对比度）不能只判"方法存在"**。方法存在不代表知道量程，
  所以控件必须满足两条：探测不到就不显示；只有用户按了才下发值。
  永远不要在页面加载时"顺手应用一下当前值"。
- **节流器要能 `flush`**。任何"定时器 + 尾调用"的持久化，在移动端都要考虑
  切后台后定时器停摆；`AppState` 离开 `active` 时手动 flush 是标准解法。
