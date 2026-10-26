import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "LogsScreen.tsx"),
  "utf8",
);

/**
 * Regression guard for "the logs page can only hand over the whole file".
 *
 * The body is a FlatList of one row per line so the long press belongs to us and
 * can copy 这一行 / 前后各 30 行. The selection engine must NOT get that press back:
 * React Native maps `selectable` to `setTextIsSelectable` on Android, and a
 * selectable node swallows the long press — the copy menu would silently stop
 * working. Free-form selection stays where it is useful and conflict-free: the log
 * directory path.
 */
describe("LogsScreen line-copy contract", () => {
  it("renders the body as virtualized rows instead of one scrolling <Text>", () => {
    expect(source).toMatch(/<FlatList\b/);
    expect(source).not.toMatch(/<ScrollView\b/);
    expect(source).toMatch(/renderItem=\{renderLine\}/);
  });

  it("keeps the long press for the per-line copy menu", () => {
    expect(source).toMatch(/onLongPress=\{\(\) => showLineActions\(item\.index\)\}/);
    // The exact regression: a selectable log line would eat onLongPress on Android.
    expect(source).not.toMatch(/<Text selectable style=\{s\.logLine\}>/);
    expect(source).toMatch(/<Text style=\{s\.logLine\}>/);
  });

  it("offers both the single line and the context around it", () => {
    expect(source).toMatch(/t\("settings\.logsCopyLine"/);
    expect(source).toMatch(/t\("settings\.logsCopyContext"/);
    // Pasted text reads chronologically even though the list can be newest-first.
    expect(source).toMatch(
      /const context = \(newestFirst \? \[\.\.\.chunk\]\.reverse\(\) : chunk\)\.join\("\\n"\);/,
    );
  });

  it("still renders the log directory path as selectable text", () => {
    expect(source).toMatch(/<Text selectable style=\{s\.dir\}>/);
  });

  it("keeps the whole-file copy as a separate action", () => {
    expect(source).toMatch(/await copyText\(\s*visibleText,/);
    expect(source).toMatch(/await getPlatformService\(\)\.copyToClipboard\(text\)/);
  });
});
