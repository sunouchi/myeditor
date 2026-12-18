import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACTIONS,
  comboFromEvent,
  normalize,
  display,
  toAccelerator,
  problem,
  resolve,
  assign,
  actionFor,
} from "../app/src/shortcuts.js";

const ev = (code, mods = {}) => ({ code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods });

test("押したキーを、割り当ての文字にする", () => {
  assert.equal(comboFromEvent(ev("KeyD", { metaKey: true, shiftKey: true })), "Shift+Cmd+D");
  assert.equal(comboFromEvent(ev("KeyT", { metaKey: true })), "Cmd+T");
  assert.equal(comboFromEvent(ev("Comma", { metaKey: true })), "Cmd+,");
  assert.equal(comboFromEvent(ev("Tab", { ctrlKey: true, shiftKey: true })), "Ctrl+Shift+Tab");
  assert.equal(comboFromEvent(ev("Digit1", { metaKey: true, altKey: true })), "Alt+Cmd+1");
});

test("押した場所が分からない出来事は、文字から読む", () => {
  assert.equal(comboFromEvent({ code: "", key: ",", metaKey: true }), "Cmd+,");
  assert.equal(comboFromEvent({ code: "", key: "t", metaKey: true }), "Cmd+T");
  assert.equal(comboFromEvent({ code: "", key: "ArrowUp", ctrlKey: true }), "Ctrl+Up");
  assert.equal(comboFromEvent({ code: "", key: "Meta", metaKey: true }), null);
});

test("修飾キーだけのときは、割り当てにならない", () => {
  assert.equal(comboFromEvent(ev("MetaLeft", { metaKey: true })), null);
  assert.equal(comboFromEvent(ev("ShiftLeft", { shiftKey: true })), null);
});

test("修飾キーの順が違っても、同じ割り当てとして読む", () => {
  assert.equal(normalize("Cmd+Shift+D"), "Shift+Cmd+D");
  assert.equal(normalize("Shift+Cmd+d"), "Shift+Cmd+D");
  assert.equal(normalize("Cmd"), null);
  assert.equal(normalize("Hyper+D"), null);
  assert.equal(normalize(""), null);
  assert.equal(normalize(undefined), null);
});

test("画面に出す形と、メニューに渡す形", () => {
  assert.equal(display("Cmd+Shift+D"), "⌘⇧D");
  assert.equal(display("Cmd+T"), "⌘T");
  assert.equal(display("Ctrl+Alt+Cmd+Up"), "⌃⌥⌘↑");
  assert.equal(toAccelerator("Cmd+Shift+D"), "Shift+Command+D");
  assert.equal(toAccelerator("Ctrl+Enter"), "Control+Return");
});

test("初めの割り当ては、決めたとおり", () => {
  const b = resolve();
  assert.equal(display(b.insertDate), "⌘⇧D");
  assert.equal(display(b.insertTime), "⌘⇧H");
  assert.equal(display(b.insertDateTime), "⌘⇧J");
  assert.equal(display(b.copyForSlack), "⌘⇧C");
  assert.equal(display(b.newTab), "⌘T");
  assert.equal(display(b.closeTab), "⌘W");
  assert.equal(display(b.openFile), "⌘O");
  assert.equal(display(b.saveFile), "⌘S");
  assert.equal(display(b.saveFileAs), "⌘⇧S");
  assert.equal(display(b.find), "⌘F");
  assert.equal(Object.keys(b).length, ACTIONS.length);
});

test("割り当てを変えると、そのキーで操作が引ける", () => {
  const { overrides } = assign({}, "insertDateTime", "Cmd+Alt+J");
  const b = resolve(overrides);
  assert.equal(actionFor("Alt+Cmd+J", b), "insertDateTime");
  assert.equal(actionFor("Shift+Cmd+J", b), null);
  assert.equal(actionFor("Shift+Cmd+D", b), "insertDate");
});

test("⌘ も ⌃ も無いキーは、割り当てられない", () => {
  assert.equal(problem("Shift+D"), "⌘ か ⌃ を含めてください");
  assert.equal(assign({}, "insertDate", "Alt+D").error, "⌘ か ⌃ を含めてください");
});

test("コピーや行の移動に使っているキーは、割り当てられない", () => {
  assert.match(assign({}, "insertDate", "Cmd+C").error, /コピー/);
  assert.match(assign({}, "insertDate", "Ctrl+A").error, /行の頭/);
  assert.match(assign({}, "insertDate", "Cmd+,").error, /ほかの操作/);
});

test("ほかの操作と同じキーは、割り当てられない", () => {
  assert.equal(assign({}, "insertDate", "Cmd+T").error, "「新しいタブ」に割り当て済みです");
});

test("自分のいまのキーを、もう一度割り当てても通る", () => {
  assert.deepEqual(assign({}, "newTab", "Cmd+T").overrides, { newTab: "Cmd+T" });
});

test("壊れた記録が残っていても、初めの割り当てで動く", () => {
  const b = resolve({ insertDate: "こわれた値", newTab: "Cmd+C", find: 42 });
  assert.equal(b.insertDate, "Shift+Cmd+D");
  assert.equal(b.newTab, "Cmd+T");
  assert.equal(b.find, "Cmd+F");
});

test("記録の中でキーが重なっていたら、後ろの操作は初めのキーに戻る", () => {
  const b = resolve({ insertDate: "Cmd+E", insertTime: "Cmd+E" });
  assert.equal(b.insertDate, "Cmd+E");
  assert.equal(b.insertTime, "Shift+Cmd+H");
});

test("決まったキー: 設定を開く、タブを移る", () => {
  const b = resolve();
  assert.equal(actionFor("Cmd+,", b), "openSettings");
  assert.equal(actionFor("Ctrl+Tab", b), "nextTab");
  assert.equal(actionFor("Ctrl+Shift+Tab", b), "prevTab");
  assert.equal(actionFor("Cmd+Shift+]", b), "nextTab");
});
