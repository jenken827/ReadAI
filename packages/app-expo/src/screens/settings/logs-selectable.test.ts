import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "LogsScreen.tsx"),
  "utf8",
);

/**
 * Regression guard for the reported request: the logs screen could only hand over
 * the *whole* file (复制全部), because the body was a plain `<Text>` — React Native
 * text is not selectable unless asked. Long-press + the selection handles are the
 * only way to lift the two or three lines a bug report actually needs.
 *
 * Invariant: the raw log body (and the log directory path, which you often want to
 * paste somewhere) render as selectable text; the bulk-copy button stays as the
 * "give me everything" escape hatch.
 */
describe("LogsScreen text selection", () => {
  it("renders the log body as selectable text", () => {
    expect(source).toMatch(/<Text selectable style=\{s\.logText\}>/);
  });

  it("renders the log directory path as selectable text", () => {
    expect(source).toMatch(/<Text selectable style=\{s\.dir\}>/);
  });

  it("keeps the whole-file copy as a separate action", () => {
    expect(source).toMatch(/await getPlatformService\(\)\.copyToClipboard\(visibleText\)/);
  });
});
