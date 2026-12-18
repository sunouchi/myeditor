import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  normalizeSession,
  basename,
  dirname,
  joinPath,
  titleFromText,
  numberedName,
  suggestName,
  hasExtension,
} from "../app/src/model.js";

test("設定が無ければ、初めの値になる", () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings("こわれた値"), DEFAULT_SETTINGS);
});

test("設定の壊れた値は、初めの値に戻る", () => {
  const s = normalizeSettings({ theme: "紫", fontSize: "大きく", dateFormat: "", timeFormat: 5, draftDir: "  ", keys: [] });
  assert.deepEqual(s, DEFAULT_SETTINGS);
});

test("設定の値は、決めた範囲に収める", () => {
  assert.equal(normalizeSettings({ fontSize: 4 }).fontSize, 12);
  assert.equal(normalizeSettings({ fontSize: 99 }).fontSize, 28);
  assert.equal(normalizeSettings({ fontSize: "18" }).fontSize, 18);
  assert.equal(normalizeSettings({ theme: "dark" }).theme, "dark");
  assert.equal(normalizeSettings({ draftDir: "~/Documents/下書き/" }).draftDir, "~/Documents/下書き");
  assert.deepEqual(normalizeSettings({ keys: { newTab: "Cmd+N", find: 3 } }).keys, { newTab: "Cmd+N" });
});

test("開いているタブの記録: 壊れた項目と、重なった id を捨てる", () => {
  const s = normalizeSession({
    tabs: [
      { id: "a", kind: "file", path: "/tmp/見本/一.md", createdAt: 1 },
      { id: "a", kind: "draft" },
      { id: "", kind: "draft" },
      null,
      { id: "b", kind: "file", path: "" },
    ],
    activeId: "いない",
  });
  assert.equal(s.tabs.length, 2);
  assert.deepEqual(s.tabs[0], { id: "a", kind: "file", path: "/tmp/見本/一.md", createdAt: 1, name: null });
  assert.equal(s.tabs[1].kind, "draft");
  assert.equal(s.tabs[1].path, null);
  assert.equal(s.activeId, "a");
});

test("開いているタブの記録が無ければ、空になる", () => {
  assert.deepEqual(normalizeSession(null), { tabs: [], activeId: null });
});

test("パスの扱い", () => {
  assert.equal(basename("/tmp/見本/週の段取り.md"), "週の段取り.md");
  assert.equal(basename("~/Documents/myeditor/"), "myeditor");
  assert.equal(dirname("/tmp/見本/週の段取り.md"), "/tmp/見本");
  assert.equal(dirname("/一.md"), "/");
  assert.equal(joinPath("~/Documents/myeditor/", "一.md"), "~/Documents/myeditor/一.md");
});

test("下書きのタブの名前は、最初の中身のある行から取る", () => {
  assert.equal(titleFromText("\n\n# 週の段取り\n\n- 一"), "週の段取り");
  assert.equal(titleFromText("- [ ] 印刷の見積もり"), "印刷の見積もり");
  assert.equal(titleFromText("1. 案内文の **下書き**"), "案内文の 下書き");
  assert.equal(titleFromText("> 引用から始まる"), "引用から始まる");
});

test("中身が無ければ「無題」", () => {
  assert.equal(titleFromText(""), "無題");
  assert.equal(titleFromText("  \n\n"), "無題");
  assert.equal(titleFromText("- "), "無題");
});

test("長い名前は、途中で切る", () => {
  const t = titleFromText("あ".repeat(40));
  assert.equal(Array.from(t).length, 25);
  assert.ok(t.endsWith("…"));
});

test("同じ名前があるときの、番号つきの名前", () => {
  assert.equal(numberedName("2026-12-19-140509.md", 2), "2026-12-19-140509-2.md");
  assert.equal(numberedName("メモ", 3), "メモ-3");
});

test("保存の画面に入れておく名前は、最初の中身のある行から作る", () => {
  assert.equal(suggestName("# 週の段取り\n\n- 棚の整理", "x.md"), "週の段取り.md");
  assert.equal(suggestName("\n\n- 展示の案内文を書く", "x.md"), "展示の案内文を書く.md");
});

test("ファイルの名前に使えない字は、ハイフンに変える", () => {
  assert.equal(suggestName("3/4 の打ち合わせ: 議題", "x.md"), "3-4 の打ち合わせ- 議題.md");
  assert.equal(suggestName("..隠れた名前", "x.md"), "隠れた名前.md");
});

test("長い行は、途中で切って「…」を付けない", () => {
  const name = suggestName("あ".repeat(60), "x.md");
  assert.equal(name, "あ".repeat(24) + ".md");
});

test("中身が無ければ、渡された名前をそのまま返す", () => {
  assert.equal(suggestName("", "2026-12-19-140509.md"), "2026-12-19-140509.md");
  assert.equal(suggestName("\n  \n", "2026-12-19-140509.md"), "2026-12-19-140509.md");
});

test("拡張子が付いているか", () => {
  assert.equal(hasExtension("~/Documents/メモ.md"), true);
  assert.equal(hasExtension("/tmp/a.b/メモ"), false);
  assert.equal(hasExtension("第 1.5 版の下書き"), false);
  assert.equal(hasExtension(".gitignore"), true);
});
