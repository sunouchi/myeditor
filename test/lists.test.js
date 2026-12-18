import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLine, enter, indent, renumber, mapCol } from "../app/src/lists.js";

// 結果を行の配列に当てはめる（画面の側がやることの写し）
function apply(lines, result) {
  return lines.slice(0, result.fromLine).concat(result.lines, lines.slice(result.toLine + 1));
}

test("行を読む: 箇条書き・番号つき・チェック・ふつうの行", () => {
  assert.equal(parseLine("- りんご").kind, "bullet");
  assert.equal(parseLine("- りんご").prefix, "- ");
  assert.equal(parseLine("  * みかん").prefix, "  * ");
  assert.equal(parseLine("12. 項目").kind, "ordered");
  assert.equal(parseLine("12. 項目").number, 12);
  assert.equal(parseLine("3) 項目").delim, ")");
  assert.equal(parseLine("- [ ] やること").kind, "task");
  assert.equal(parseLine("- [ ] やること").prefix, "- [ ] ");
  assert.equal(parseLine("- [x] 済んだこと").checked, true);
  assert.equal(parseLine("- [ ] やること").content, "やること");
  assert.equal(parseLine("ふつうの文").kind, null);
  assert.equal(parseLine("-続けて書いた").kind, null);
  assert.equal(parseLine("---").kind, null);
  assert.equal(parseLine("2026-12-19 の予定").kind, null);
  assert.equal(parseLine("- ").kind, "bullet");
  assert.equal(parseLine("-").kind, null);
});

test("Enter: 箇条書きの次の行に、同じ記号が入る", () => {
  const lines = ["- りんご"];
  const r = enter(lines, 0, 5);
  assert.deepEqual(apply(lines, r), ["- りんご", "- "]);
  assert.deepEqual(r.cursor, { line: 1, col: 2 });
});

test("Enter: 字下げと記号の種類を引き継ぐ", () => {
  const lines = ["- 親", "  * 子"];
  const r = enter(lines, 1, 5);
  assert.deepEqual(apply(lines, r), ["- 親", "  * 子", "  * "]);
  assert.deepEqual(r.cursor, { line: 2, col: 4 });
});

test("Enter: 行の途中で押すと、後ろの文字が次の項目に移る", () => {
  const lines = ["- りんごとみかん"];
  const r = enter(lines, 0, 5);
  assert.deepEqual(apply(lines, r), ["- りんご", "- とみかん"]);
  assert.deepEqual(r.cursor, { line: 1, col: 2 });
});

test("Enter: 番号つきは次の番号になり、後ろの番号も振り直す", () => {
  const lines = ["1. 下書き", "2. 写真", "3. 知らせ"];
  const r = enter(lines, 0, 6);
  assert.deepEqual(apply(lines, r), ["1. 下書き", "2. ", "3. 写真", "4. 知らせ"]);
  assert.deepEqual(r.cursor, { line: 1, col: 3 });
});

test("Enter: 9 の次は 10 になる", () => {
  const lines = ["9. 九つめ"];
  const r = enter(lines, 0, 6);
  assert.deepEqual(apply(lines, r), ["9. 九つめ", "10. "]);
  assert.deepEqual(r.cursor, { line: 1, col: 4 });
});

test("Enter: チェックの次は、空のチェックになる", () => {
  const lines = ["- [x] 下見"];
  const r = enter(lines, 0, 8);
  assert.deepEqual(apply(lines, r), ["- [x] 下見", "- [ ] "]);
  assert.deepEqual(r.cursor, { line: 1, col: 6 });
});

test("Enter: 空の項目で押すと、記号が消えてリストを抜ける", () => {
  const lines = ["- りんご", "- "];
  const r = enter(lines, 1, 2);
  assert.deepEqual(apply(lines, r), ["- りんご", ""]);
  assert.deepEqual(r.cursor, { line: 1, col: 0 });
});

test("Enter: 字下げした空の項目で押すと、1 段戻る", () => {
  const lines = ["- 親", "  - 子", "  - "];
  const r = enter(lines, 2, 4);
  assert.deepEqual(apply(lines, r), ["- 親", "  - 子", "- "]);
  assert.deepEqual(r.cursor, { line: 2, col: 2 });
});

test("Enter: 空の番号つきの項目で抜けても、上の番号は変わらない", () => {
  const lines = ["1. 一", "2. 二", "3. "];
  const r = enter(lines, 2, 3);
  assert.deepEqual(apply(lines, r), ["1. 一", "2. 二", ""]);
});

test("Enter: ふつうの行と、記号の手前では何もしない", () => {
  assert.equal(enter(["ふつうの文"], 0, 3), null);
  assert.equal(enter(["- りんご"], 0, 0), null);
  assert.equal(enter(["- りんご"], 0, 1), null);
});

test("Tab: 番号つきを字下げすると 1 から始まり、後ろの番号が詰まる", () => {
  const lines = ["1. 一", "2. 二", "3. 三"];
  const r = indent(lines, 1, 1, 1);
  assert.deepEqual(apply(lines, r), ["1. 一", "  1. 二", "2. 三"]);
});

test("Tab: 字下げした先に先客がいれば、続きの番号になる", () => {
  const lines = ["1. 一", "  1. 子", "2. 二"];
  const r = indent(lines, 2, 2, 1);
  assert.deepEqual(apply(lines, r), ["1. 一", "  1. 子", "  2. 二"]);
});

test("Shift+Tab: 戻した先の番号に合わせ、後ろも振り直す", () => {
  const lines = ["1. 一", "  1. 子", "2. 二"];
  const r = indent(lines, 1, 1, -1);
  assert.deepEqual(apply(lines, r), ["1. 一", "2. 子", "3. 二"]);
});

test("Tab: 箇条書きは字下げだけが変わる", () => {
  const lines = ["- 親", "- 子"];
  assert.deepEqual(apply(lines, indent(lines, 1, 1, 1)), ["- 親", "  - 子"]);
  const back = ["- 親", "  - 子"];
  assert.deepEqual(apply(back, indent(back, 1, 1, -1)), ["- 親", "- 子"]);
});

test("Tab: 複数の行を選んでいれば、まとめて字下げする（空行はそのまま）", () => {
  const lines = ["- 一", "", "ふつうの文", "- 二"];
  const r = indent(lines, 0, 3, 1);
  assert.deepEqual(apply(lines, r), ["  - 一", "", "  ふつうの文", "  - 二"]);
});

test("Tab: リストでない 1 行では何もしない（ふつうの Tab に任せる）", () => {
  assert.equal(indent(["ふつうの文"], 0, 0, 1), null);
});

test("Shift+Tab: 字下げの無い行は変わらない", () => {
  const lines = ["- 一"];
  const r = indent(lines, 0, 0, -1);
  assert.deepEqual(apply(lines, r), ["- 一"]);
});

test("番号の振り直し: 空行で区切られた別のリストには触らない", () => {
  const lines = ["1. 一", "5. 二", "", "7. 別のリスト", "9. 続き"];
  assert.deepEqual(renumber(lines, [0]), ["1. 一", "2. 二", "", "7. 別のリスト", "9. 続き"]);
});

test("番号の振り直し: 最初の番号は書いたままにする", () => {
  assert.deepEqual(renumber(["3. 三", "9. 四"], [0]), ["3. 三", "4. 四"]);
});

test("番号の振り直し: 間にふつうの行があると、番号を続けない", () => {
  const lines = ["1. 一", "ふつうの文", "1. 別"];
  assert.deepEqual(renumber(lines, [0]), ["1. 一", "ふつうの文", "1. 別"]);
});

test("番号の振り直し: 「)」の区切りを保つ", () => {
  assert.deepEqual(renumber(["1) 一", "1) 二"], [0]), ["1) 一", "2) 二"]);
});

test("カーソルの横の位置: 記号の長さが変わったぶんだけずれる", () => {
  assert.equal(mapCol("9. あい", "10. あい", 4), 5);
  assert.equal(mapCol("- あい", "  - あい", 3), 5);
  assert.equal(mapCol("  - あい", "- あい", 5), 3);
  assert.equal(mapCol("  - あい", "- あい", 1), 1);
});
