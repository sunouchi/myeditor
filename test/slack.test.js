import { test } from "node:test";
import assert from "node:assert/strict";
import { toSlack, parseBlocks } from "../app/src/slack.js";

test("箇条書きは <ul> になり、文字の版は「-」の箇条書きになる", () => {
  const { html, text } = toSlack("- 展示の案内文を書く\n- 棚の整理");
  assert.equal(html, "<ul><li>展示の案内文を書く</li><li>棚の整理</li></ul>");
  assert.equal(text, "- 展示の案内文を書く\n- 棚の整理");
});

test("入れ子の箇条書きは、入れ子の <ul> と、空白 4 つの字下げになる", () => {
  const { html, text } = toSlack("- 親\n  - 子 1\n  - 子 2\n- 次");
  assert.equal(html, "<ul><li>親<ul><li>子 1</li><li>子 2</li></ul></li><li>次</li></ul>");
  assert.equal(text, "- 親\n    - 子 1\n    - 子 2\n- 次");
});

test("番号つきは <ol> になる", () => {
  const { html, text } = toSlack("1. 下書き\n2. 写真を選ぶ\n3. 知らせを出す");
  assert.equal(html, "<ol><li>下書き</li><li>写真を選ぶ</li><li>知らせを出す</li></ol>");
  assert.equal(text, "1. 下書き\n2. 写真を選ぶ\n3. 知らせを出す");
});

test("箇条書きの中の番号つき", () => {
  const { html } = toSlack("- 親\n  1. 一\n  2. 二");
  assert.equal(html, "<ul><li>親<ol><li>一</li><li>二</li></ol></li></ul>");
});

test("同じ深さで種類が変わると、別のリストになる", () => {
  const { html } = toSlack("- 点\n1. 番号");
  assert.equal(html, "<ul><li>点</li></ul><ol><li>番号</li></ol>");
});

test("見出しは、見出しのまま渡す", () => {
  const { html, text } = toSlack("## 今週やること\n- 棚の整理");
  assert.equal(html, "<h2>今週やること</h2><ul><li>棚の整理</li></ul>");
  assert.equal(text, "## 今週やること\n- 棚の整理");
});

test("太字・斜体・打ち消し・コード・リンク。文字の版は、書いた Markdown のまま", () => {
  const source = "これは **大事** で、*少し* 違い、~~古い~~。`npm test` と [案内](https://example.com/a) を見る";
  const { html, text } = toSlack(source);
  assert.equal(
    html,
    '<p>これは <b>大事</b> で、<i>少し</i> 違い、<s>古い</s>。<code>npm test</code> と <a href="https://example.com/a">案内</a> を見る</p>',
  );
  assert.equal(text, source);
});

test("コードの中の記号は、書式として読まない", () => {
  const { html } = toSlack("`a * b * c` と **太字**");
  assert.equal(html, "<p><code>a * b * c</code> と <b>太字</b></p>");
});

test("掛け算や名前の中の記号は、書式にしない", () => {
  const { html } = toSlack("3 * 4 * 5 と file_name_here");
  assert.equal(html, "<p>3 * 4 * 5 と file_name_here</p>");
});

test("HTML の記号は、そのまま文字として出る", () => {
  const { html, text } = toSlack("a < b && c > d");
  assert.equal(html, "<p>a &lt; b &amp;&amp; c &gt; d</p>");
  assert.equal(text, "a < b && c > d");
});

test("チェックの項目は、記号つきの箇条書きになる", () => {
  const { html, text } = toSlack("- [x] 会場の下見\n- [ ] 印刷の見積もり");
  assert.equal(html, "<ul><li>☑ <s>会場の下見</s></li><li>☐ 印刷の見積もり</li></ul>");
  assert.equal(text, "- ☑ ~~会場の下見~~\n- ☐ 印刷の見積もり");
});

test("段落の中の改行は残り、空行は 1 行あく", () => {
  const { html, text } = toSlack("一行目\n二行目\n\n\n次の段落");
  assert.equal(html, "<p>一行目<br>二行目</p><p><br></p><p>次の段落</p>");
  assert.equal(text, "一行目\n二行目\n\n次の段落");
});

test("引用とコードのかたまり", () => {
  const { html, text } = toSlack("> 引用の文\n\n```\nconst a = 1 < 2;\n```");
  assert.equal(html, "<blockquote>引用の文</blockquote><p><br></p><pre>const a = 1 &lt; 2;</pre>");
  assert.equal(text, "> 引用の文\n\n```\nconst a = 1 < 2;\n```");
});

test("途中の番号から始まるリストは、その番号から", () => {
  const { html, text } = toSlack("3. 三つめ\n4. 四つめ");
  assert.equal(html, '<ol start="3"><li>三つめ</li><li>四つめ</li></ol>');
  assert.equal(text, "3. 三つめ\n4. 四つめ");
});

test("リストの直後の文は、空行で離す（前の項目に吸い込まれないように）", () => {
  assert.equal(toSlack("- 項目\n続きの文").text, "- 項目\n\n続きの文");
  assert.equal(toSlack("- 項目\n\n続きの文").text, "- 項目\n\n続きの文");
});

test("引用の直後の文は、空行で離す", () => {
  assert.equal(toSlack("> 引用\n次の文").text, "> 引用\n\n次の文");
});

test("文の直後のリストは、空行で離す（番号つきがリストとして読まれるように）", () => {
  assert.equal(toSlack("やること\n3. 三つめ\n4. 四つめ").text, "やること\n\n3. 三つめ\n4. 四つめ");
});

test("「*」と「+」の箇条書きは、「-」にそろえる", () => {
  assert.equal(toSlack("* 星\n+ 足す\n  * 子").text, "- 星\n- 足す\n    - 子");
});

test("文字の版の見出しは 3 段まで", () => {
  const { html, text } = toSlack("##### 深い見出し");
  assert.equal(html, "<h5>深い見出し</h5>");
  assert.equal(text, "### 深い見出し");
});

test("番号つきの下の箇条書き", () => {
  assert.equal(toSlack("1. 番号\n   - 子\n2. 次").text, "1. 番号\n    - 子\n2. 次");
});

test("かたまりの分け方: 終わりの空行は捨てる", () => {
  const blocks = parseBlocks("- 一\n\n");
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "list");
});
