import { test } from "node:test";
import assert from "node:assert/strict";
import { lineMarks, nextFence } from "../app/src/markdown.js";

// 印の付いた所の文字を、種類ごとに抜き出す
function pick(text, fence) {
  const r = lineMarks(text, fence);
  return { line: r.line, fence: r.fence, parts: r.spans.map((s) => s.cls + ":" + text.slice(s.from, s.to)) };
}

test("見出しは行全体が太く、記号は薄い", () => {
  assert.deepEqual(pick("## 今週やること"), { line: "hd", fence: null, parts: ["mk:## "] });
  assert.deepEqual(pick("# 週の段取り").parts, ["mk:# "]);
});

test("「#」のすぐ後ろに文字が続く行は、見出しにしない", () => {
  assert.equal(pick("#メモ").line, null);
  assert.deepEqual(pick("#メモ").parts, []);
});

test("箇条書き・番号つき・チェックの記号は薄い", () => {
  assert.deepEqual(pick("- 棚の整理").parts, ["mk:- "]);
  assert.deepEqual(pick("  - 写真は 3 枚まで").parts, ["mk:- "]);
  assert.deepEqual(pick("12. 知らせを出す").parts, ["mk:12. "]);
  assert.deepEqual(pick("- [ ] 印刷の見積もり").parts, ["mk:- [ ] "]);
});

test("済んだ項目は、中身にも印が付く", () => {
  assert.deepEqual(pick("- [x] 会場の下見").parts, ["mk:- [x] ", "done:会場の下見"]);
});

test("ふつうの行には、何も付かない", () => {
  assert.deepEqual(pick("2026-12-19 14:05 案内文は金曜までに"), { line: null, fence: null, parts: [] });
});

test("太字とコードは、記号が薄く、中身に印が付く", () => {
  assert.deepEqual(pick("ここは **大事** です").parts, ["mk:**", "b:大事", "mk:**"]);
  assert.deepEqual(pick("`npm test` を打つ").parts, ["mk:`", "cd:npm test", "mk:`"]);
  assert.deepEqual(pick("- **先に** 決める").parts, ["mk:- ", "mk:**", "b:先に", "mk:**"]);
});

test("引用の記号は薄い", () => {
  assert.deepEqual(pick("> 引用の文").parts, ["mk:> "]);
});

test("コードのかたまり: 囲みの行は薄く、中の行は記号として読まない", () => {
  const open = pick("```js");
  assert.deepEqual(open, { line: null, fence: "```", parts: ["mk:```js"] });
  const inside = pick("- これは箇条書きではない", open.fence);
  assert.deepEqual(inside, { line: "code", fence: "```", parts: [] });
  const close = pick("```", inside.fence);
  assert.deepEqual(close, { line: null, fence: null, parts: ["mk:```"] });
});

test("コードのかたまりの中の、短い囲みや別の記号では閉じない", () => {
  assert.equal(pick("~~~", "```").fence, "```");
  assert.equal(pick("``` と書いた行", "```").fence, "```");
  assert.equal(nextFence("````", "```"), null);
});

test("状態だけを進める関数は、行の読み方と同じ結果になる", () => {
  const lines = ["文", "```", "# 見出しではない", "```", "# 見出し"];
  let a = null;
  let b = null;
  for (const text of lines) {
    a = lineMarks(text, a).fence;
    b = nextFence(text, b);
    assert.equal(a, b);
  }
  assert.equal(a, null);
});
