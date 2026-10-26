import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(resolve(here, "../../../assets/reader/reader.template.html"), "utf8");
const built = readFileSync(resolve(here, "../../../assets/reader/reader.html"), "utf8");

// Classic inline scripts only, matching scripts/build-reader.js: `src=` is not
// inline, and `type="module"` is parsed under different rules.
const INLINE_SCRIPT_RE =
  /<script(?![^>]*\bsrc=)(?![^>]*\btype=["']module["'])[^>]*>([\s\S]*?)<\/script>/gi;

function inlineScripts(html: string): string[] {
  return [...html.matchAll(INLINE_SCRIPT_RE)].map((match) => match[1]);
}

/**
 * The reader's own script is copied into reader.html verbatim — only the foliate
 * bundle goes through esbuild — so nothing used to parse it. A typo in it (a
 * backtick inside a template literal was the one that shipped) left the whole
 * reader inert: no `ready`, no `openBook`, just a loading screen and no error,
 * because a script that fails to parse never runs far enough to report anything.
 */
describe("reader.html inline scripts", () => {
  it("parses the template's inline scripts the way a browser would", () => {
    const scripts = inlineScripts(template);
    expect(scripts.length).toBeGreaterThan(0);
    for (const [index, code] of scripts.entries()) {
      expect(
        () => new Script(code, { filename: `reader.template.html#inline-script-${index}` }),
        `inline script #${index} of the template does not parse`,
      ).not.toThrow();
    }
  });

  it("parses every inline script that ships in reader.html", () => {
    const scripts = inlineScripts(built);
    expect(scripts.length).toBeGreaterThan(0);
    for (const [index, code] of scripts.entries()) {
      expect(
        () => new Script(code, { filename: `reader.html#inline-script-${index}` }),
        `inline script #${index} of reader.html does not parse`,
      ).not.toThrow();
    }
  });

  it("was rebuilt after the last template edit", () => {
    // The build copies the template through untouched, so each of its inline
    // scripts must still be present in the output verbatim.
    for (const code of inlineScripts(template)) {
      expect(built).toContain(code);
    }
    expect(built).not.toContain("__READANY_FOLIATE_BUNDLE_INSERT_POINT_7f3a9b2e__");
    expect(built).toContain("foliate-view");
  });
});
