// 本文を書く所（CodeMirror）の組み立て。
// リストの動きは lists.js、色付けの決め方は markdown.js にあり、ここは画面につなぐだけ。

import {
  EditorState,
  EditorSelection,
  Prec,
  EditorView,
  keymap,
  Decoration,
  ViewPlugin,
  drawSelection,
  history,
  historyKeymap,
  defaultKeymap,
  search,
  openSearchPanel,
  closeSearchPanel,
  findNext,
  findPrevious,
} from "../vendor/codemirror.js";
import * as lists from "./lists.js";
import { lineMarks, nextFence } from "./markdown.js";
import { createFindPanel } from "./find.js";

const lineDeco = {
  hd: Decoration.line({ class: "md-hd" }),
  code: Decoration.line({ class: "md-code" }),
};
const markDeco = {
  mk: Decoration.mark({ class: "md-mk" }),
  b: Decoration.mark({ class: "md-b" }),
  cd: Decoration.mark({ class: "md-cd" }),
  done: Decoration.mark({ class: "md-done" }),
};

// 画面に出ている行だけに印を付ける
function buildMarks(view) {
  const doc = view.state.doc;
  const ranges = [];
  let next = 1; // まだ読んでいない最初の行
  let fence = null;
  for (const { from, to } of view.visibleRanges) {
    const first = doc.lineAt(from).number;
    const last = doc.lineAt(to).number;
    // 画面より上の行は、コードのかたまりの中かどうかだけを読み進める
    if (next < first) {
      for (const text of doc.iterLines(next, first)) fence = nextFence(text, fence);
      next = first;
    }
    for (; next <= last; next++) {
      const line = doc.line(next);
      const r = lineMarks(line.text, fence);
      fence = r.fence;
      if (r.line) ranges.push(lineDeco[r.line].range(line.from));
      for (const s of r.spans) ranges.push(markDeco[s.cls].range(line.from + s.from, line.from + s.to));
    }
  }
  return Decoration.set(ranges, true);
}

const marks = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildMarks(view);
    }
    update(u) {
      if (u.docChanged || u.viewportChanged) this.decorations = buildMarks(u.view);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

// lists.js が返した「行の置き換え」を、画面に当てはめる
function replaceLines(view, r, selection, userEvent) {
  const doc = view.state.doc;
  view.dispatch({
    changes: { from: doc.line(r.fromLine + 1).from, to: doc.line(r.toLine + 1).to, insert: r.lines.join("\n") },
    selection,
    scrollIntoView: true,
    userEvent,
  });
}

// 置き換えたあとの文章での、(行, 横の位置) の場所
function offsetIn(view, r, line, col) {
  let pos = view.state.doc.line(r.fromLine + 1).from;
  for (let i = r.fromLine; i < line; i++) pos += r.lines[i - r.fromLine].length + 1;
  return pos + col;
}

function listEnter(view) {
  // 日本語の変換を確定する Enter では、何もしない
  if (view.composing) return false;
  const sel = view.state.selection;
  if (sel.ranges.length !== 1 || !sel.main.empty) return false;
  const line = view.state.doc.lineAt(sel.main.head);
  if (!lists.parseLine(line.text).kind) return false;
  const r = lists.enter(view.state.doc.toJSON(), line.number - 1, sel.main.head - line.from);
  if (!r) return false;
  replaceLines(view, r, { anchor: offsetIn(view, r, r.cursor.line, r.cursor.col) }, "input");
  return true;
}

function listIndent(dir) {
  return (view) => {
    if (view.composing) return false;
    const { state } = view;
    const doc = state.doc;
    const main = state.selection.main;
    const fromLine = doc.lineAt(main.from).number - 1;
    let toLine = doc.lineAt(main.to).number - 1;
    // 選択が次の行の頭で終わっているとき、その行は含めない
    if (toLine > fromLine && main.to === doc.line(toLine + 1).from) toLine--;
    const r = lists.indent(doc.toJSON(), fromLine, toLine, dir);
    if (!r) {
      view.dispatch(state.replaceSelection(lists.INDENT), { scrollIntoView: true, userEvent: "input" });
      return true;
    }
    const move = (pos) => {
      const line = doc.lineAt(pos);
      const index = line.number - 1;
      if (index < r.fromLine || index > r.toLine) return pos;
      const col = lists.mapCol(line.text, r.lines[index - r.fromLine], pos - line.from);
      return offsetIn(view, r, index, col);
    };
    replaceLines(view, r, EditorSelection.range(move(main.anchor), move(main.head)), dir > 0 ? "input.indent" : "delete.dedent");
    return true;
  };
}

// 本文を書く所を作る。onUpdate は、文章や選択が変わるたびに呼ばれる。
export function createEditor(parent, onUpdate) {
  const extensions = [
    history(),
    drawSelection(),
    EditorView.lineWrapping,
    EditorState.tabSize.of(4),
    search({ top: true, createPanel: createFindPanel }),
    marks,
    Prec.high(
      keymap.of([
        { key: "Enter", run: listEnter },
        { key: "Tab", run: listIndent(1), shift: listIndent(-1) },
      ]),
    ),
    keymap.of([
      { key: "Mod-g", run: findNext, shift: findPrevious, preventDefault: true },
      { key: "Escape", run: closeSearchPanel },
      ...historyKeymap,
      ...defaultKeymap,
    ]),
    EditorView.updateListener.of(onUpdate),
    EditorView.contentAttributes.of({
      spellcheck: "false",
      autocorrect: "off",
      autocapitalize: "off",
      "aria-label": "本文",
    }),
  ];
  const newState = (text) => EditorState.create({ doc: text, extensions });
  const view = new EditorView({ parent, state: newState("") });
  return { view, newState };
}

// カーソルの位置に文字を入れる（選んでいる所があれば、置き換える）
export function insertText(view, text) {
  view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input" });
  view.focus();
}

export function openFind(view) {
  openSearchPanel(view);
}

// 選んでいる所を、行の単位に広げて取り出す。何も選んでいなければ、文章の全部。
export function selectedLines(view) {
  const { doc, selection } = view.state;
  const main = selection.main;
  if (main.empty) return doc.toString();
  const from = doc.lineAt(main.from).from;
  let end = doc.lineAt(main.to);
  if (end.from === main.to && end.from > from) end = doc.line(end.number - 1);
  return doc.sliceString(from, end.to);
}
