import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const template = readFileSync(resolve(here, "../../../assets/reader/reader.template.html"), "utf8");
const built = readFileSync(resolve(here, "../../../assets/reader/reader.html"), "utf8");
const paginator = readFileSync(resolve(here, "../../../../foliate-js/paginator.js"), "utf8");

/**
 * Structural locks for the e-ink presentation inside the WebView.
 *
 * The reader has two independent knobs — foliate's `eink` attribute on the
 * renderer and a `data-eink` attribute on each document — and both are easy to
 * lose silently: the attribute has to be re-asserted whenever the renderer is
 * replaced, and the document attribute has to reach the book iframes, not just
 * the reader shell. These assertions pin the wiring, not the pixel result.
 */
describe("mobile reader e-ink presentation", () => {
  it("writes the attribute on both the shell and every book document", () => {
    expect(template).toMatch(
      /doc\.documentElement\.setAttribute\('data-eink', currentEinkMode \? 'true' : 'false'\);/,
    );
    expect(template).toMatch(
      /function applyEinkEverywhere\(\) \{[\s\S]*?applyEinkToDoc\(document\);[\s\S]*?applyEinkToRenderer\(view\.renderer\);[\s\S]*?for \(const content of getRendererContents\(\)\) applyEinkToDoc\(content\.doc\);/,
    );
  });

  it("re-asserts the renderer attribute on every flow-mode change", () => {
    // Paginated, scrolled and fixed-layout each replace the renderer element, so
    // the attribute has to be re-applied at the one place all three funnel
    // through — before the branches, not inside one of them.
    const fn = template.indexOf("function applyRendererFlowMode(renderer) {");
    expect(fn).toBeGreaterThan(-1);
    const reassert = template.indexOf("applyEinkToRenderer(renderer);", fn);
    const scrolled = template.indexOf("renderer.setAttribute('flow', 'scrolled')", fn);
    const fixedLayout = template.indexOf("if (view.isFixedLayout) {", fn);
    expect(reassert).toBeGreaterThan(fn);
    expect(reassert).toBeLessThan(fixedLayout);
    expect(reassert).toBeLessThan(scrolled);
  });

  it("injects the e-ink document CSS unconditionally, guarded by the attribute", () => {
    // Unconditional injection is what makes toggling the mode free: no CSS
    // rebuild, the selector simply stops matching.
    expect(template).toMatch(/const EINK_DOC_CSS = `[\s\S]*?html\[data-eink='true'\]/);
    const uses = template.match(/EINK_DOC_CSS/g) ?? [];
    expect(uses.length).toBeGreaterThanOrEqual(3);
  });

  it("inverts highlights instead of tinting them", () => {
    // A translucent wash is invisible in greyscale, so the overlay blends with
    // `difference` and fills with opaque white — a clean inverted block.
    expect(template).toMatch(
      /html\[data-eink='true'\] \{\s*\n\s*--overlayer-highlight-opacity: 1;\s*\n\s*--overlayer-highlight-blend-mode: difference;/,
    );
    expect(template).toMatch(/const highlightColor = currentEinkMode\s*\n?\s*\? '#ffffff'/);
    expect(template).toMatch(/const ttsColor = currentEinkMode \? '#ffffff'/);
    expect(template).toMatch(
      /draw\(Overlayer\.squiggly, \{ color: currentEinkMode \? '#ffffff' : '#000000', width: 1\.5 \}\);/,
    );
  });

  it("never filters PDF pages in the ink theme", () => {
    // The dark/sepia filters exist to make white paper match a dark shell. The
    // ink theme is already white, and inverting a page would be both wrong and
    // a full-panel repaint, so `ink` must stay out of the table and the no-filter
    // branch must win.
    const table = /var PDF_THEME_FILTERS = \{[\s\S]*?\n {4}\};/.exec(template)?.[0] ?? "";
    expect(table).toContain("dark:");
    expect(table).toContain("sepia:");
    expect(table).not.toMatch(/\bink:/);
    expect(template).toMatch(
      /if \(!filter\) \{\s*\n\s*doc\.documentElement\.style\.setProperty\('--readany-pdf-filter', 'none'\);/,
    );
  });

  it("keeps the attribute current as sections are loaded", () => {
    expect(template).toMatch(
      /function applyDocStyles\(doc\) \{[\s\S]{0,200}?applyEinkToDoc\(doc\);/,
    );
  });

  it("does not bridge the pull-bookmark gesture to the host", () => {
    expect(template).toMatch(/if \(!currentEinkMode\) \{\s*\n\s*postToRN\('bookmarkPull'/);
  });

  it("stops the loading spinner from animating", () => {
    expect(template).toMatch(/:root\[data-eink='true'\] \.spinner \{\s*\n\s*animation: none;/);
  });

  it("ships the same e-ink layer in the generated reader.html", () => {
    for (const needle of [
      "data-eink",
      "--overlayer-highlight-blend-mode",
      "function applyEinkEverywhere()",
    ]) {
      expect(built).toContain(needle);
    }
  });

  it("keeps foliate's section-change fade off the panel", () => {
    // `#container` carries `transition: opacity 50ms`, so a fade paints a blank
    // panel and then repaints the content — a white flash per section change.
    // The guard lives in the vendored paginator and only fires for `eink`, so a
    // re-vendor that drops it would silently bring the flash back.
    expect(paginator).toContain("const fade = !this.hasAttribute('eink')");
    expect(paginator).toMatch(/if \(fade\) this\.#container\.style\.opacity = '0'/);
    expect(paginator).toMatch(/if \(fade\) this\.#container\.style\.opacity = '1'/);
    expect(paginator).toMatch(
      /const blank = \(!this\.scrolled \|\| this\.noContinuousScroll\) && !this\.hasAttribute\('eink'\)/,
    );
    // The desktop reader never sets `eink`, so it keeps the fade.
    expect(paginator).not.toMatch(/hasAttribute\('eink'\)\) \{\s*\n\s*this\.#container/);
    // The bundle is what actually ships, so check it was rebuilt from the source
    // above — a forgotten `build:reader` would leave the flash in place.
    // esbuild renames locals but keeps the member call, so match that.
    expect(built.match(/!this\.hasAttribute\("eink"\)/g) ?? []).not.toHaveLength(0);
    expect(built).toMatch(/!this\.hasAttribute\("eink"\)[;,]?\w+&&\(/);
    expect(built).toMatch(/&&!this\.hasAttribute\("eink"\)/);
  });
});
