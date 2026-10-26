const { withAndroidStyles, withDangerousMod } = require("@expo/config-plugins");
const fs = require("node:fs");
const path = require("node:path");

const STYLE_NAME = "Theme.App.SplashScreen";
const ITEM_NAME = "android:windowLightStatusBar";
const BOOL_NAME = "splashscreen_light_status_bar";

/**
 * 启动窗口的状态栏图标颜色。
 *
 * `Theme.SplashScreen` 自己不设 `windowLightStatusBar`，于是从父主题
 * （`Theme.DeviceDefault.NoActionBar`，深色）继承 false —— 也就是白色图标。
 * 浅色启动图配白色图标等于看不见，所以按 light / dark 两种配置分别给值。
 *
 * 绕一层 `@bool/` 是因为 style 在 `values-night` 下是**整体替换**而不是合并：
 * 直接写死 `true` 就没法在夜间模式变回 `false`，而把 expo 生成的那串 item 在
 * `values-night` 里再抄一遍又太脆（expo 一升级就漂）。给个 bool 资源，两边各写一份。
 */
function setLightStatusBar(styles) {
  const style = (styles.resources.style ?? []).find((s) => s.$?.name === STYLE_NAME);
  if (!style) {
    throw new Error(`withSplashStatusBar: 未找到 ${STYLE_NAME}（expo-splash-screen 没生效？）`);
  }
  const items = style.item ?? [];
  const existing = items.find((it) => it.$?.name === ITEM_NAME);
  if (existing) {
    existing._ = `@bool/${BOOL_NAME}`;
  } else {
    items.push({ $: { name: ITEM_NAME }, _: `@bool/${BOOL_NAME}` });
  }
  style.item = items;
  return styles;
}

const boolsXml = (value) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <bool name="${BOOL_NAME}">${value}</bool>\n</resources>\n`;

module.exports = function withSplashStatusBar(config) {
  const withStyles = withAndroidStyles(config, (cfg) => {
    cfg.modResults = setLightStatusBar(cfg.modResults);
    return cfg;
  });

  return withDangerousMod(withStyles, [
    "android",
    async (cfg) => {
      const resDir = path.join(cfg.modRequest.platformProjectRoot, "app", "src", "main", "res");
      for (const [dir, value] of [
        ["values", "true"],
        ["values-night", "false"],
      ]) {
        const target = path.join(resDir, dir, "bools.xml");
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, boolsXml(value), "utf8");
      }
      return cfg;
    },
  ]);
};
