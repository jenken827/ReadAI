/**
 * Active-content sanitizer for book documents.
 *
 * Book files are untrusted input. Sections are rendered in an iframe that
 * must keep `allow-same-origin` (the app reaches into `contentDocument` for
 * selection, highlights and footnotes) and `allow-scripts` (WebKit needs it
 * for events), so any script that runs inside that iframe shares the host
 * origin and can reach the app's Tauri IPC bridge. The content therefore has
 * to be cleaned *before* it is serialized into the blob URL that the iframe
 * loads.
 *
 * The rules are deliberately conservative: only constructs that can execute
 * script or start a nested browsing context are removed, everything else is
 * left untouched so book rendering and layout are unaffected.
 */

const BLOCKED_ELEMENTS = new Set([
  "script",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "portal",
  "base",
]);

// Attributes whose value is a URL that the browser may execute.
const URL_ATTRIBUTES = new Set([
  "href",
  "src",
  "xlink:href",
  "action",
  "formaction",
  "poster",
  "background",
  "data",
  "dynsrc",
  "lowsrc",
]);

const REMOTE_URL = /^(?:javascript|vbscript):/i;
const ACTIVE_DATA_URL = /^data:(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)/i;

// Browsers ignore ASCII whitespace and control characters when parsing a URL,
// so `java\tscript:` still executes. Normalize before matching.
const stripUrlNoise = (value) =>
  Array.from(String(value ?? ""))
    .filter((ch) => ch.charCodeAt(0) > 0x20)
    .join("");

const isDangerousUrl = (value) => {
  const normalized = stripUrlNoise(value);
  return REMOTE_URL.test(normalized) || ACTIVE_DATA_URL.test(normalized);
};

export const isBlockedElement = (localName) =>
  BLOCKED_ELEMENTS.has(String(localName ?? "").toLowerCase());

export const isBlockedAttribute = (name, value) => {
  const attr = String(name ?? "").toLowerCase();
  // `on*` attributes are inline event handlers; `srcdoc` supplies the whole
  // child document of an iframe.
  if (attr.startsWith("on")) return true;
  if (attr === "srcdoc") return true;
  if (!URL_ATTRIBUTES.has(attr)) return false;
  return isDangerousUrl(value);
};

const isRefreshMeta = (el) =>
  el.localName === "meta" &&
  String(el.getAttribute("http-equiv") ?? "").toLowerCase() === "refresh";

// `<link rel="import">` (HTML imports) pulls in another document.
const isImportLink = (el) => {
  if (el.localName !== "link") return false;
  const rel = String(el.getAttribute("rel") ?? "").toLowerCase();
  return rel.split(/\s+/).includes("import");
};

// SVG animation can rewrite an href to a `javascript:` URL at runtime.
const isHrefAnimation = (el) => {
  if (el.localName !== "animate" && el.localName !== "set") return false;
  return /^(?:xlink:)?href$/i.test(String(el.getAttribute("attributeName") ?? "").trim());
};

/**
 * Remove active content from a parsed document (or element subtree) in place.
 * Accepts a `Document`, `DocumentFragment` or `Element`; returns it as is.
 * @param {ParentNode | null | undefined} root
 */
export const sanitizeContent = (root) => {
  if (!root || typeof root.querySelectorAll !== "function") return root;

  // The root itself is not covered by querySelectorAll.
  if (typeof root.localName === "string" && root.attributes) {
    for (const attr of Array.from(root.attributes)) {
      if (isBlockedAttribute(attr.localName ?? attr.name, attr.value)) {
        root.removeAttribute(attr.name);
      }
    }
  }

  for (const el of Array.from(root.querySelectorAll("*"))) {
    const name = String(el.localName ?? "").toLowerCase();
    if (!name) continue;
    if (isBlockedElement(name) || isRefreshMeta(el) || isImportLink(el) || isHrefAnimation(el)) {
      el.remove();
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      // localName so that a namespaced `x:onload` is still treated as `onload`
      if (isBlockedAttribute(attr.localName ?? attr.name, attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }

  return root;
};
