import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "../../..");
const read = (relPath: string) => readFileSync(resolve(appRoot, relPath), "utf8");

/**
 * 启动底色一共三层，必须是同一个颜色，否则开机时中间那层会闪一下：
 *
 *   1. 原生启动窗口（`app.config.js` → prebuild 生成 values/values-night 资源）
 *   2. bootstrap 期间的占位视图（`src/App.tsx`）
 *   3. 动画启动图（`src/components/splash/AnimatedSplash.tsx`）
 *
 * 第 1 层没法 import 第 2、3 层用的常量（原生资源是 prebuild 从 app.config.js 生成的），
 * 所以只能靠这个测试把两边对起来：改了一边忘了另一边就红。
 */
describe("splash colours stay in sync", () => {
  const splashBlock = () => {
    const config = read("app.config.js");
    const block = /splash: \{([\s\S]*?)\n {4}\},/.exec(config)?.[1] ?? "";
    expect(block).toContain("dark:");
    return block;
  };

  it("app.config.js 的浅色 / 夜间底色与 splash-colors.ts 一致", () => {
    const block = splashBlock();
    const light = /backgroundColor:\s*"([^"]+)"/.exec(block)?.[1];
    const darkBlock = /dark:\s*\{([\s\S]*?)\}/.exec(block)?.[1] ?? "";
    const dark = /backgroundColor:\s*"([^"]+)"/.exec(darkBlock)?.[1];

    const colors = read("src/lib/splash-colors.ts");
    expect(light).toBe(/SPLASH_BACKGROUND_LIGHT = "([^"]+)"/.exec(colors)?.[1]);
    expect(dark).toBe(/SPLASH_BACKGROUND_DARK = "([^"]+)"/.exec(colors)?.[1]);

    // 夜间那层必须是深色，否则夜间模式反而闪白；两层也不能是同一个颜色，
    // 否则说明 dark 变体没生效。
    expect(light).toBe("#E0F0D7");
    expect(dark).toBe("#05042B");
  });

  it("两层 JS 启动图都从 splash-colors 取色，不写死品牌深蓝", () => {
    const app = read("src/App.tsx");
    expect(app).toContain("splashBackground(useColorScheme())");
    expect(app).not.toMatch(/!ready[\s\S]{0,240}backgroundColor: "#/);

    const splash = read("src/components/splash/AnimatedSplash.tsx");
    expect(splash).toContain("splashBackground(scheme)");
    expect(splash).not.toContain("#05042B");
    expect(splash).not.toContain("#F5F5F7");
  });
});
