import DOMPurify from "dompurify";
import { marked } from "marked";

const allowedTags = [
  "p",
  "br",
  "div",
  "span",
  "strong",
  "b",
  "em",
  "i",
  "u",
  "s",
  "del",
  "blockquote",
  "pre",
  "code",
  "ul",
  "ol",
  "li",
  "a",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "sub",
  "sup",
  "dl",
  "dt",
  "dd",
  "figure",
  "figcaption",
];
const safeProperties = new Set([
  "color",
  "background-color",
  "font-weight",
  "font-style",
  "text-decoration",
  "text-align",
  "font-size",
  "font-family",
  "white-space",
  "border",
  "border-color",
  "border-style",
  "border-width",
  "padding",
  "margin",
]);

function sanitizeStyles(container: HTMLElement) {
  for (const element of container.querySelectorAll<HTMLElement>("[style]")) {
    const style = element.style;
    for (const name of Array.from(style)) {
      const value = style.getPropertyValue(name);
      if (
        !safeProperties.has(name) ||
        /url\s*\(|expression\s*\(|var\s*\(|[\\]/i.test(value)
      )
        style.removeProperty(name);
    }
    if (!style.length) element.removeAttribute("style");
  }
}

/** Only allow passive mail markup; never attach unsanitized HTML to the page. */
export function sanitizeComposerHtml(html: string): string {
  const clean = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: allowedTags,
    ALLOWED_ATTR: [
      "href",
      "title",
      "colspan",
      "rowspan",
      "scope",
      "style",
      "start",
    ],
    ALLOW_DATA_ATTR: false,
  });
  const container = document.createElement("div");
  container.innerHTML = clean;
  sanitizeStyles(container);
  for (const link of container.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    if (!/^(?:https?:\/\/|mailto:)/i.test(href)) link.removeAttribute("href");
  }
  return container.innerHTML;
}

export function textToHtml(text: string): string {
  const element = document.createElement("div");
  element.textContent = text;
  return element.innerHTML.replaceAll("\n", "<br>");
}

export function markdownToHtml(text: string): string {
  // A plain paste stays inline and does not acquire paragraph boundaries.
  const tokens = marked.lexer(text, { gfm: true, breaks: true });
  const hasMarkdownBlock = tokens.some(
    (token) => !["paragraph", "text", "space", "html"].includes(token.type),
  );
  const hasMarkdownLink = tokens.some(
    (token) =>
      token.type === "paragraph" &&
      token.tokens?.some(
        (inline) => inline.type === "link" || inline.type === "image",
      ) === true,
  );
  if (
    !hasMarkdownBlock &&
    !hasMarkdownLink &&
    !/(?:^|\n)\s*(?:#{1,6}\s|[-+*]\s|\d+[.)]\s|>|```)|(?:\*\*|__|~~|`|\[[^\]]+\]\(|\*[^\s*][^*]*\*|_[^\s_][^_]*_)/m.test(
      text,
    )
  )
    return textToHtml(text);
  const renderer = new marked.Renderer();
  renderer.html = ({ text: raw }) => textToHtml(raw);
  renderer.checkbox = ({ checked }) => (checked ? "[x] " : "[ ] ");
  renderer.image = ({ href, text: alt }) => {
    if (!/^https?:\/\//i.test(href)) return textToHtml(alt);
    const link = document.createElement("a");
    link.setAttribute("href", href);
    link.textContent = alt || href;
    return link.outerHTML;
  };
  return sanitizeComposerHtml(
    marked.parse(text, { renderer, async: false, breaks: true }),
  );
}

function listItemPrefix(node: Element): string {
  if (node.tagName !== "LI") return "";
  const parent = node.parentElement;
  if (parent?.tagName !== "OL") return "• ";
  const value = Number(parent.getAttribute("start") ?? "1");
  const start = Number.isSafeInteger(value) ? value : 1;
  const index = Array.from(parent.children)
    .filter((child) => child.tagName === "LI")
    .indexOf(node);
  return `${String(start + index)}. `;
}

/** Extract readable text without depending on layout or browser innerText support. */
export function htmlToText(html: string): string {
  const container = document.createElement("div");
  container.innerHTML = sanitizeComposerHtml(html);
  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (!(node instanceof Element)) return "";
    if (node.tagName === "BR") return "\n";
    if (node.tagName === "TR") {
      const cells = Array.from(node.children).filter((child) =>
        /^(TH|TD)$/.test(child.tagName),
      );
      if (cells.length)
        return `${cells.map((cell) => walk(cell).replace(/\n+$/, "")).join("\t")}\n`;
    }
    if (/^(TABLE|THEAD|TBODY|TFOOT)$/.test(node.tagName)) {
      return Array.from(node.childNodes)
        .filter(
          (child) =>
            child.nodeType !== Node.TEXT_NODE || child.textContent?.trim(),
        )
        .map(walk)
        .join("");
    }
    const content = Array.from(node.childNodes, walk).join("");
    if (node.tagName === "A") {
      const href = node.getAttribute("href");
      return href && content.trim() !== href ? `${content} (${href})` : content;
    }
    const prefix = listItemPrefix(node);
    return /^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|UL|OL|HR|TR|CAPTION|DT|DD)$/.test(
      node.tagName,
    )
      ? `${prefix}${content}\n`
      : content;
  };
  return Array.from(container.childNodes, walk)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\n$/, "");
}
