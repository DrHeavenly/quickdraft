import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInline, renderLine, renderDoc, escapeHtml } from "../src/markdown.js";

test("escapeHtml neutralizes injection", () => {
  assert.equal(
    escapeHtml(`<script>alert("x")</script>`),
    "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"
  );
});

test("inline: bold, italic, both, unclosed left alone", () => {
  assert.equal(parseInline("**b**"), "<strong>b</strong>");
  assert.equal(parseInline("*i*"), "<em>i</em>");
  assert.equal(parseInline("**b** and *i*"), "<strong>b</strong> and <em>i</em>");
  assert.equal(parseInline("**unclosed"), "**unclosed");
  assert.equal(parseInline("a * b"), "a * b"); // lone asterisk untouched
});

test("inline: wiki-links render as anchors with data-target", () => {
  assert.equal(
    parseInline("see [[The Villain]]"),
    'see <a class="wikilink" data-target="The Villain" href="#">The Villain</a>'
  );
  // link inside bold
  assert.ok(parseInline("**[[X]]**").includes("<strong>"));
});

test("inline: html inside link name stays escaped", () => {
  const out = parseInline("[[<img src=x>]]");
  assert.ok(!out.includes("<img"));
});

test("lines: headings h1-h3, #### not a heading", () => {
  assert.equal(renderLine("# T").type, "h1");
  assert.equal(renderLine("### T").type, "h3");
  assert.equal(renderLine("#### T").type, "p");
  assert.equal(renderLine("#nospace").type, "p");
});

test("lines: blockquote, hr, lists, blank, plain", () => {
  assert.equal(renderLine("> q").type, "blockquote");
  assert.equal(renderLine("---").type, "hr");
  assert.equal(renderLine("- item").type, "li");
  assert.equal(renderLine("2. item").type, "li");
  assert.equal(renderLine("   ").type, "blank");
  assert.equal(renderLine("words").type, "p");
});

test("renderDoc joins lines and preserves blank paragraphs", () => {
  const html = renderDoc("# T\n\nbody");
  assert.ok(html.includes("<h1>T</h1>"));
  assert.ok(html.includes('class="blank"'));
  assert.ok(html.includes("<p>body</p>"));
});
