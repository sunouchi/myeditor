// 書いた Markdown を、Slack の入力欄に貼ると整う形にする。画面には触らない。
// 返すもの: { html, text }。
//   text: Slack の入力欄が読める形にそろえた Markdown。Slack は、貼られた文字に Markdown の記号があると、
//         こちらを読んで、太字・箇条書き・入れ子・番号・リンクに整える（HTML の版より先に読む）
//   html: 書式つきで貼れる、ほかの相手用

import { parseLine } from "./lists.js";

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// 行の中の書式。先に見つかったものから順に置き換える。
//   `コード`  [文字](https://…)  **太字**  __太字__  *斜体*  _斜体_  ~~打ち消し~~
const INLINE =
  /(`+)(.+?)\1(?!`)|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|\*\*(?=\S)(.+?)(?<=\S)\*\*|(?<![A-Za-z0-9_])__(?=\S)(.+?)(?<=\S)__(?![A-Za-z0-9_])|\*(?=[^\s*])(.+?)(?<=[^\s*])\*|(?<![A-Za-z0-9_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![A-Za-z0-9_])|~~(?=\S)(.+?)(?<=\S)~~/g;

function inline(src) {
  let out = "";
  let last = 0;
  for (const m of src.matchAll(INLINE)) {
    out += escapeHtml(src.slice(last, m.index));
    last = m.index + m[0].length;
    const [, , code, linkText, url, bold1, bold2, italic1, italic2, strike] = m;
    if (code !== undefined) out += "<code>" + escapeHtml(code.trim()) + "</code>";
    else if (url !== undefined) out += '<a href="' + escapeHtml(url) + '">' + inline(linkText) + "</a>";
    else if (bold1 !== undefined || bold2 !== undefined) out += "<b>" + inline(bold1 ?? bold2) + "</b>";
    else if (italic1 !== undefined || italic2 !== undefined) out += "<i>" + inline(italic1 ?? italic2) + "</i>";
    else out += "<s>" + inline(strike) + "</s>";
  }
  return out + escapeHtml(src.slice(last));
}

function indentWidth(indent) {
  let w = 0;
  for (const ch of indent) w += ch === "\t" ? 4 : 1;
  return w;
}

// 文章を、かたまり（見出し・段落・リスト・引用・コード・空行）に分ける
export function parseBlocks(markdown) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = /^\s*(```+|~~~+)/.exec(line);
    if (fence) {
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith(fence[1])) body.push(lines[i++]);
      i++;
      blocks.push({ type: "code", lines: body });
      continue;
    }
    if (line.trim() === "") {
      if (blocks.length && blocks[blocks.length - 1].type !== "blank") blocks.push({ type: "blank" });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      // 区切り線は、空行として扱う
      if (blocks.length && blocks[blocks.length - 1].type !== "blank") blocks.push({ type: "blank" });
      i++;
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].replace(/\s+#+$/, "") });
      i++;
      continue;
    }
    if (parseLine(line).kind) {
      const items = [];
      const widths = [];
      while (i < lines.length && lines[i].trim() !== "") {
        const info = parseLine(lines[i]);
        if (!info.kind) {
          // リストの途中の、記号のない行。字下げがあれば前の項目の続き
          if (info.indent.length === 0 || items.length === 0) break;
          items[items.length - 1].more.push(info.content);
          i++;
          continue;
        }
        const w = indentWidth(info.indent);
        while (widths.length && widths[widths.length - 1] > w) widths.pop();
        if (!widths.length || widths[widths.length - 1] < w) widths.push(w);
        items.push({
          level: widths.length - 1,
          ordered: info.kind === "ordered",
          number: info.number,
          task: info.kind === "task",
          checked: info.checked,
          text: info.content,
          more: [],
        });
        i++;
      }
      blocks.push({ type: "list", items });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ type: "quote", lines: body });
      continue;
    }
    const body = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s*(```+|~~~+)/.test(lines[i]) &&
      !/^\s{0,3}#{1,6}\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !parseLine(lines[i]).kind
    ) {
      body.push(lines[i++].trim());
    }
    blocks.push({ type: "para", lines: body });
  }
  while (blocks.length && blocks[blocks.length - 1].type === "blank") blocks.pop();
  return blocks;
}

// チェックの項目は、記号つきにする（Slack は [ ] を文字のまま出すため）。済んだ項目には打ち消し線
function itemHtml(item) {
  const body = [item.text, ...item.more].map(inline).join("<br>");
  if (!item.task) return body;
  return item.checked ? "☑ <s>" + body + "</s>" : "☐ " + body;
}

function itemText(item) {
  const body = [item.text, ...item.more].join(" ");
  if (!item.task) return body;
  return item.checked ? "☑ ~~" + body + "~~" : "☐ " + body;
}

// リストを、入れ子の <ul> / <ol> にする
function listHtml(items) {
  let html = "";
  const open = []; // 開いているリストの種類（"ul" か "ol"）
  let liOpen = []; // その深さで <li> が開いているか
  const closeTo = (depth) => {
    while (open.length > depth) {
      if (liOpen[open.length - 1]) html += "</li>";
      html += "</" + open.pop() + ">";
      liOpen.pop();
    }
  };
  for (const item of items) {
    const tag = item.ordered ? "ol" : "ul";
    const depth = item.level + 1;
    closeTo(depth);
    if (open.length === depth && open[depth - 1] !== tag) {
      // 同じ深さで種類が変わったら、リストを作り直す
      closeTo(depth - 1);
    }
    while (open.length < depth) {
      const start = item.ordered && item.number > 1 && open.length === depth - 1 ? ' start="' + item.number + '"' : "";
      html += "<" + tag + start + ">";
      open.push(tag);
      liOpen.push(false);
    }
    if (liOpen[depth - 1]) html += "</li>";
    html += "<li>" + itemHtml(item);
    liOpen[depth - 1] = true;
  }
  closeTo(0);
  return html;
}

// リストを、Slack が読める Markdown にする。記号は「-」に、入れ子の字下げは深さごとに空白 4 つにそろえる
// （Slack は、記号が違うと別のリストにする）
function listText(items) {
  const counters = [];
  const out = [];
  for (const item of items) {
    counters.length = item.level + 1;
    let mark = "- ";
    if (item.ordered) {
      counters[item.level] = counters[item.level] ? counters[item.level] + 1 : item.number || 1;
      mark = counters[item.level] + ". ";
    } else {
      counters[item.level] = 0;
    }
    out.push("    ".repeat(item.level) + mark + itemText(item));
  }
  return out.join("\n");
}

// 文字の版で、あいだに空行が要る並び。空行が無いと、Slack は次のように読む
//   リスト・引用の直後の文 → 前の項目や引用の続き
//   文の直後の番号つきリスト → リストではなく、ただの文
const NEEDS_GAP = new Set(["list>para", "quote>para", "para>list"]);

export function toSlack(markdown) {
  const blocks = parseBlocks(markdown);
  const html = [];
  const text = [];
  let prev = null;
  for (const block of blocks) {
    if (prev && NEEDS_GAP.has(prev + ">" + block.type)) text.push("");
    prev = block.type;
    switch (block.type) {
      case "blank":
        html.push("<p><br></p>");
        text.push("");
        break;
      case "heading":
        html.push("<h" + block.level + ">" + inline(block.text) + "</h" + block.level + ">");
        // Slack で見出しになると確かめたのは 3 段まで
        text.push("#".repeat(Math.min(block.level, 3)) + " " + block.text);
        break;
      case "para":
        html.push("<p>" + block.lines.map(inline).join("<br>") + "</p>");
        text.push(block.lines.join("\n"));
        break;
      case "quote":
        html.push("<blockquote>" + block.lines.map(inline).join("<br>") + "</blockquote>");
        text.push(block.lines.map((line) => "> " + line).join("\n"));
        break;
      case "code":
        html.push("<pre>" + escapeHtml(block.lines.join("\n")) + "</pre>");
        text.push("```\n" + block.lines.join("\n") + "\n```");
        break;
      case "list":
        html.push(listHtml(block.items));
        text.push(listText(block.items));
        break;
    }
  }
  return { html: html.join(""), text: text.join("\n") };
}
