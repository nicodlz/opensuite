// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  htmlToText,
  markdownToHtml,
  sanitizeComposerHtml,
  textToHtml,
} from "../src/mail/composer-body.ts";
import {
  needsConversion,
  parseComposerHtml,
  serializeComposerDoc,
} from "../src/mail/composer-schema.ts";

describe("composer body", () => {
  it("keeps plain text literal and formats Markdown with readable link destinations", () => {
    expect(markdownToHtml("Hello <world>\nnext")).toBe(
      "Hello &lt;world&gt;<br>next",
    );
    const html = markdownToHtml(
      "**Bold** and [site](https://example.test/path)",
    );
    expect(html).toContain("<strong>Bold</strong>");
    expect(markdownToHtml("A *word* here")).toContain("<em>word</em>");
    expect(markdownToHtml("- one\n- two")).toContain("<li>one</li>");
    expect(htmlToText(html)).toContain("site (https://example.test/path)");
    expect(
      htmlToText('<a href="https://example.test">https://example.test</a>'),
    ).toBe("https://example.test");
  });
  it("removes active content, dangerous links and resource fetching, while retaining passive tables", () => {
    const html = sanitizeComposerHtml(
      '<table><tr><td style="color:red;background-image:url(https://evil.test/x)">Hi</td></tr></table><img src="https://evil.test/x"><script>alert(1)</script><a href="javascript:alert(1)" onclick="alert(1)">bad</a>',
    );
    expect(html).toContain("<table>");
    expect(html).toContain("color: red");
    expect(html).not.toMatch(/evil\.test|script|javascript:|onclick|<img/i);
    expect(needsConversion("<p>Hello <strong>there</strong></p>")).toBe(false);
    expect(needsConversion('<p>Hi<img src="https://evil.test/x"></p>')).toBe(
      true,
    );
  });
  it("formats Markdown tables, horizontal rules and underline headings", () => {
    const table = markdownToHtml(
      "| Name | Phone |\n| --- | --- |\n| Ada | +33 |",
    );
    expect(table).toContain("<table>");
    expect(table).toContain("<td>+33</td>");
    expect(markdownToHtml("---")).toContain("<hr>");
    expect(markdownToHtml("Heading\n=======")).toContain("<h1>Heading</h1>");
  });
  it("preserves table cell boundaries in the plain-text alternative", () => {
    const table =
      "<table><tr><th>Name</th><th>Phone</th></tr><tr><td>Ada</td><td>+33</td></tr></table>";
    expect(htmlToText(table)).toBe("Name\tPhone\nAda\t+33");
    const markdown = "| Name | Phone |\n| --- | --- |\n| Ada | +33 |";
    expect(htmlToText(markdownToHtml(markdown)).trim()).toBe(
      "Name\tPhone\nAda\t+33",
    );
  });
  it("formats explicit Markdown autolinks", () => {
    expect(markdownToHtml("<https://example.test/path>")).toContain(
      '<a href="https://example.test/path">https://example.test/path</a>',
    );
    expect(markdownToHtml("<ada@example.test>")).toContain(
      '<a href="mailto:ada@example.test">ada@example.test</a>',
    );
  });
  it("preserves strikethrough, checklist state and ordered list numbers through the editor", () => {
    const markdown =
      "~~obsolete~~\n\n- [x] done\n- [ ] open\n\n3. Third\n4. Fourth";
    const html = serializeComposerDoc(
      parseComposerHtml(markdownToHtml(markdown)),
    );
    expect(html).toContain("<s>obsolete</s>");
    expect(html).toContain("[x] done");
    expect(html).toContain("[ ] open");
    expect(html).toContain('<ol start="3">');
    const text = htmlToText(html);
    expect(text).toContain("[x] done");
    expect(text).toContain("[ ] open");
    expect(text).toMatch(/3\. Third\s+4\. Fourth/);
    expect(htmlToText("<ol><li>First</li><li>Second</li></ol>")).toMatch(
      /1\. First\s+2\. Second/,
    );
  });
  it("retains safe image destinations as links without loading images", () => {
    const html = markdownToHtml("![diagram](https://example.test/image.png)");
    expect(html).toContain(
      '<a href="https://example.test/image.png">diagram</a>',
    );
    expect(htmlToText(html)).toContain(
      "diagram (https://example.test/image.png)",
    );
    expect(markdownToHtml("![](https://example.test/image.png)")).toContain(
      '<a href="https://example.test/image.png">https://example.test/image.png</a>',
    );
    expect(markdownToHtml("![bad](javascript:alert(1))")).not.toMatch(
      /<img|href="javascript:/i,
    );
  });
  it("requires consent for safe HTML that the editor schema cannot round-trip", () => {
    expect(needsConversion('<p><span title="keep">Text</span></p>')).toBe(true);
    expect(needsConversion("<p><sup>2</sup></p>")).toBe(true);
    expect(needsConversion("<p><strong>Text</strong></p>")).toBe(false);
  });
  it("escapes literal input and preserves line breaks", () => {
    expect(textToHtml("<b>&\nnext")).toBe("&lt;b&gt;&amp;<br>next");
    expect(htmlToText("<p>One<br>two</p><p>Three</p>")).toBe("One\ntwo\nThree");
  });
});
