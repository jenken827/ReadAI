/**
 * 启动过程的三层底色必须是同一个颜色，否则开机时会闪一下：
 *
 *   1. 原生启动窗口 —— `expo.splash.backgroundColor` / `dark.backgroundColor`
 *   2. bootstrap 期间的占位视图 —— `src/App.tsx`
 *   3. 动画启动图 —— `src/components/splash/AnimatedSplash.tsx`
 *
 * 所以颜色只在这里定义一次，第 2、3 层从这里取。第 1 层在 `app.config.js` 里
 * （原生资源由 prebuild 生成，没法 import 这个文件），
 * `src/components/splash/splash-colors.test.ts` 会把两边对起来 —— 改了这里就得改那边。
 */
export const SPLASH_BACKGROUND_LIGHT = "#ffffff";
export const SPLASH_BACKGROUND_DARK = "#05042B";

/** 品牌深蓝，浅色启动图上用作前景（标题/副标题）。 */
export const SPLASH_FOREGROUND_DARK = "#05042B";
/** 深色启动图上的前景色。 */
export const SPLASH_FOREGROUND_LIGHT = "#F5F5F7";

/** 按系统配色挑启动底色；夜间模式沿用品牌深蓝。 */
export function splashBackground(scheme: "light" | "dark" | null | undefined): string {
  return scheme === "dark" ? SPLASH_BACKGROUND_DARK : SPLASH_BACKGROUND_LIGHT;
}
