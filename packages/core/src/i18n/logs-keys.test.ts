import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The log screens (desktop settings tab + mobile page) shipped with inline
 * `defaultValue` strings only: `settings.logsDesc`, `settings.syncLogCopy` and
 * friends existed in no locale file, so every non-Chinese UI showed Chinese.
 *
 * This guard keeps the log vocabulary translated: English is the reference set,
 * every other locale must carry the same log keys, and the `{{placeholders}}` must
 * survive translation (a dropped `{{count}}` renders a sentence with a hole).
 */
const localesDir = resolve(dirname(fileURLToPath(import.meta.url)), "locales");
const LOCALES = ["en", "zh", "zh-TW", "ja", "ko", "es", "fr"];
const LOG_KEY = /^(logs|syncLog)/;

function settings(lang: string): Record<string, string> {
  return JSON.parse(readFileSync(resolve(localesDir, lang, "settings.json"), "utf8")).settings;
}

const reference = settings("en");
const logKeys = Object.keys(reference).filter((key) => LOG_KEY.test(key));
const placeholders = (value: string) =>
  [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();

describe("log screen translations", () => {
  it("finds the log vocabulary in the reference locale", () => {
    // 19 keys are the current log vocabulary; a rename that dodges this regex is a bug.
    expect(logKeys.length).toBeGreaterThanOrEqual(19);
  });

  for (const lang of LOCALES.filter((item) => item !== "en")) {
    it(`${lang} carries every log key with a non-empty value`, () => {
      const target = settings(lang);
      const missing = logKeys.filter((key) => !target[key]);
      expect(missing, `${lang} missing: ${missing.join(", ")}`).toEqual([]);
    });

    it(`${lang} keeps the placeholders of the log keys`, () => {
      const target = settings(lang);
      // Key order matters to the reader only; compare as sets by sorting.
      const mismatched = logKeys
        .filter((key) => target[key])
        .filter(
          (key) => placeholders(target[key]).join(",") !== placeholders(reference[key]).join(","),
        )
        .map((key) => `${key}: ${JSON.stringify(placeholders(target[key]))}`);
      expect(mismatched, `${lang} placeholder mismatch: ${mismatched.join(" | ")}`).toEqual([]);
    });
  }
});
