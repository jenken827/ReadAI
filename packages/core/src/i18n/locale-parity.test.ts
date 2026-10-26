import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * 文案守门人。
 *
 * 起因：日志页整页文案只写在内联 defaultValue 里，7 种语言的 locale 一个都没有，
 * 于是英/日/韩/西/法界面全显示中文。这个坑有两种形态，这里把两种都钉住：
 *
 *   1. 键只加进 en，忘了其它语言 —— 界面在该语言下回落到英文（键集缺口）；
 *   2. 键只出现在代码里，任何 locale 都没有 —— 界面永远显示内联默认值，甚至原始键名
 *      （stats.format.chars 在各语言里写成 {{count}}，而代码传的是 {{n}}，就是这类）。
 *
 * 所以：locale 之间键集必须完全一致，占位符必须与 en 一致，代码里用到的字面量键必须在 en 里。
 */
const i18nDir = dirname(fileURLToPath(import.meta.url));
const localesDir = resolve(i18nDir, "locales");
const repoRoot = resolve(i18nDir, "../../../..");
const REFERENCE = "en";
const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "es", "fr"];

/** 递归展开成 `namespace.a.b` → 文案；一个文件里可以有多个顶层命名空间。 */
function flatten(lang: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const file of readdirSync(join(localesDir, lang))) {
    if (!file.endsWith(".json")) continue;
    const data = JSON.parse(readFileSync(join(localesDir, lang, file), "utf8")) as Record<
      string,
      unknown
    >;
    const walk = (prefix: string, node: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(node)) {
        const path = `${prefix}.${key}`;
        if (value && typeof value === "object") walk(path, value as Record<string, unknown>);
        else out.set(path, String(value));
      }
    };
    for (const [namespace, body] of Object.entries(data)) {
      walk(namespace, body as Record<string, unknown>);
    }
  }
  return out;
}

const placeholders = (value: string) =>
  [...value.matchAll(/\{\{(\w+)\}\}/g)]
    .map((match) => match[1])
    .sort()
    .join(",");

const reference = flatten(REFERENCE);
const referenceKeys = [...reference.keys()];
const others = LOCALES.filter((lang) => lang !== REFERENCE);

/** 应用代码（桌面 + 移动 + core + cli）里的源文件，排除测试与构建产物。 */
function sourceFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (["node_modules", "dist", "build", ".expo", "release"].includes(entry.name)) continue;
        walk(join(dir, entry.name));
        continue;
      }
      if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) continue;
      found.push(join(dir, entry.name));
    }
  };
  try {
    walk(resolve(repoRoot, root));
  } catch {
    // 单独把 core 拿出来跑（没有同仓的应用代码）时跳过，不算失败。
    return [];
  }
  return found;
}

/**
 * 已知未翻译的键：代码里有内联默认值，但没有任何 locale 条目，界面在这些语言下显示默认值。
 *
 * 主体是「EPUB 精排工作区」这个还没收尾的桌面功能（连 epubDraft 命名空间都没有）。
 * 这份名单**只能变短**：补上翻译后请把对应条目删掉，不要往里面加东西。
 */
const UNTRANSLATED_PATTERNS = [/^epubDraft\./];
const UNTRANSLATED_KEYS = [
  "chat.citationBookNotFound",
  "chat.citationOpenFailed",
  "chat.dismissKeyboard",
  "common.noResults",
  "common.ok",
  "common.refresh",
  "common.saving",
  "common.warning",
  "feedback.detailLoadFailed",
  "feedback.hasNewReply",
  "feedback.noReplies",
  "feedback.openInBrowser",
  "feedback.replies",
  "library.detailsDraftOpenWorkspace",
  "library.detailsDraftTabTitle",
  "library.downloadInProgress",
  "settings.ai_modelsCount",
  "settings.ai_searchModelPlaceholder",
  "streaming.toolNoResult",
  "translation.microsoftHint",
  "vectorize.missingFileDesc",
  "vectorize.prepareFailed",
  "vectorize.unsupportedFormatDesc",
  "vectorize.unsupportedFormatTitle",
];

const isKnownUntranslated = (key: string) =>
  UNTRANSLATED_KEYS.includes(key) || UNTRANSLATED_PATTERNS.some((pattern) => pattern.test(key));

const KEY_CALL = /(?<![\w.$])t\(\s*(['"`])([^'"`]+)\1/g;
const I18N_KEY_CALL = /i18n\.t\(\s*(['"`])([^'"`]+)\1/g;
const TRANS_KEY = /i18nKey=(?:["']([^"']+)["']|\{["']([^"']+)["']\})/g;
/** 只认 `ns.key` 形状：过滤掉整句默认值、URL、`${}` 模板片段。 */
const LOOKS_LIKE_KEY = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

describe("locale 文案", () => {
  it("每种语言的键集都和 en 完全一致", () => {
    for (const lang of others) {
      const keys = flatten(lang);
      const missing = referenceKeys.filter((key) => !keys.has(key));
      const extra = [...keys.keys()].filter((key) => !reference.has(key));
      expect(
        missing,
        `${lang} 缺少这些键（补翻译，或删掉 en 里的键）: ${missing.join(", ")}`,
      ).toEqual([]);
      expect(extra, `${lang} 多出这些键（en 里没有，其它语言也没有）: ${extra.join(", ")}`).toEqual(
        [],
      );
    }
  });

  it("每处 {{占位符}} 都与 en 一致", () => {
    for (const lang of others) {
      const keys = flatten(lang);
      const mismatched: string[] = [];
      for (const key of referenceKeys) {
        const value = keys.get(key);
        if (value === undefined) continue;
        if (placeholders(value) !== placeholders(reference.get(key) ?? "")) {
          mismatched.push(`${key} (en: ${placeholders(reference.get(key) ?? "")})`);
        }
      }
      expect(mismatched, `${lang} 占位符与 en 不一致: ${mismatched.join(", ")}`).toEqual([]);
    }
  });

  it("日志页的那批文案每种语言都有实值", () => {
    const logKeys = referenceKeys.filter((key) =>
      /^(logs|syncLog)/.test(key.split(".").pop() ?? ""),
    );
    // 20 个键是日志页现在的词汇量；正则改坏了这个测试就白测了。
    expect(logKeys.length).toBeGreaterThanOrEqual(20);
    for (const lang of LOCALES) {
      const keys = flatten(lang);
      const empty = logKeys.filter((key) => !keys.get(key)?.trim());
      expect(empty, `${lang} 的日志文案为空: ${empty.join(", ")}`).toEqual([]);
    }
  });
});

describe("代码里用到的文案键", () => {
  const sources = [
    "packages/app/src",
    "packages/app-expo/src",
    "packages/core/src",
    "packages/cli/src",
  ]
    .flatMap(sourceFiles)
    .map((path) => readFileSync(path, "utf8"));

  const used = new Set<string>();
  for (const source of sources) {
    for (const pattern of [KEY_CALL, I18N_KEY_CALL]) {
      for (const match of source.matchAll(pattern)) {
        if (LOOKS_LIKE_KEY.test(match[2])) used.add(match[2]);
      }
    }
    for (const match of source.matchAll(TRANS_KEY)) {
      const key = match[1] ?? match[2];
      if (key && LOOKS_LIKE_KEY.test(key)) used.add(key);
    }
  }

  it("确实扫到了应用代码（路径写错会让下面的检查空过）", () => {
    expect(sources.length).toBeGreaterThan(200);
    expect(used.size).toBeGreaterThan(800);
  });

  it("都出现在 locale 里（已知未翻译的除外）", () => {
    const orphans = [...used].filter((key) => !reference.has(key) && !isKnownUntranslated(key));
    expect(
      orphans.sort(),
      "这些键在代码里用到了，但 en（以及所有语言）都没有：请补进 locale，或写进本文件的债务名单",
    ).toEqual([]);
  });
});
