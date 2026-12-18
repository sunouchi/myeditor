// 書いている文字の、どこを薄く・太く見せるかを決める。画面には触らない。
// 1 行ずつ読む。コードのかたまり（``` で囲んだ所）の中かどうかだけ、前の行から引き継ぐ。

import { parseLine } from "./lists.js";

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^(\s{0,3}#{1,6})(\s+|$)/;
const QUOTE = /^\s*>\s?/;
const INLINE = /(`+)(?!`)(.+?)\1(?!`)|\*\*(?=\S)(.+?)(?<=\S)\*\*/g;

// 返すもの: { line, spans, fence }
//   line  : 行全体の見せ方。"hd"（見出し）、"code"（コードのかたまりの中）、null
//   spans : [{ from, to, cls }]。cls は "mk"（記号。薄く）、"b"（太字）、"cd"（コード）、"done"（済んだ項目）
//   fence : 次の行に引き継ぐ状態。コードのかたまりの中なら、始まりの記号。外なら null
export function lineMarks(text, fence = null) {
  const f = FENCE.exec(text);
  if (fence) {
    const closes = f && f[1][0] === fence[0] && f[1].length >= fence.length && text.trim() === f[1];
    if (closes) return { line: null, spans: [{ from: 0, to: text.length, cls: "mk" }], fence: null };
    return { line: "code", spans: [], fence };
  }
  if (f) return { line: null, spans: [{ from: 0, to: text.length, cls: "mk" }], fence: f[1] };

  const spans = [];
  let line = null;
  let start = 0;
  const h = HEADING.exec(text);
  const q = h ? null : QUOTE.exec(text);
  if (h) {
    line = "hd";
    start = h[0].length;
    spans.push({ from: 0, to: start, cls: "mk" });
  } else if (q) {
    start = q[0].length;
    spans.push({ from: 0, to: start, cls: "mk" });
  } else {
    const info = parseLine(text);
    if (info.kind) {
      start = info.prefix.length;
      spans.push({ from: info.indent.length, to: start, cls: "mk" });
      if (info.checked) spans.push({ from: start, to: text.length, cls: "done" });
    }
  }

  for (const m of text.slice(start).matchAll(INLINE)) {
    const from = start + m.index;
    const to = from + m[0].length;
    const n = m[1] !== undefined ? m[1].length : 2;
    spans.push({ from, to: from + n, cls: "mk" });
    spans.push({ from: from + n, to: to - n, cls: m[1] !== undefined ? "cd" : "b" });
    spans.push({ from: to - n, to, cls: "mk" });
  }
  return { line, spans: spans.filter((s) => s.from < s.to), fence: null };
}

// 行をまたぐ状態だけを進める（画面に出ていない行を読み飛ばすときに使う）
export function nextFence(text, fence = null) {
  const f = FENCE.exec(text);
  if (!f) return fence;
  if (!fence) return f[1];
  const closes = f[1][0] === fence[0] && f[1].length >= fence.length && text.trim() === f[1];
  return closes ? null : fence;
}
