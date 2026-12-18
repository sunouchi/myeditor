import { test } from "node:test";
import assert from "node:assert/strict";
import { format, draftName, DEFAULT_DATE, DEFAULT_TIME } from "../app/src/datetime.js";

const d = new Date(2026, 11, 19, 14, 5, 9); // 2026-12-19 14:05:09（土曜日）

test("初めの形は 2026-12-19 と 14:05", () => {
  assert.equal(format(d, DEFAULT_DATE), "2026-12-19");
  assert.equal(format(d, DEFAULT_TIME), "14:05");
  assert.equal(format(d, DEFAULT_DATE + " " + DEFAULT_TIME), "2026-12-19 14:05");
});

test("1 桁の月・日・時は、形に合わせて 0 を付ける・付けない", () => {
  const early = new Date(2027, 0, 5, 9, 3, 0);
  assert.equal(format(early, "YYYY-MM-DD HH:mm"), "2027-01-05 09:03");
  assert.equal(format(early, "M/D H:mm"), "1/5 9:03");
  assert.equal(format(early, "YY.MM.DD"), "27.01.05");
});

test("曜日と、日本語の入った形", () => {
  assert.equal(format(d, "YYYY年M月D日(ddd)"), "2026年12月19日(土)");
  assert.equal(format(d, "H時mm分"), "14時05分");
});

test("角かっこの中は、そのまま出る", () => {
  assert.equal(format(d, "[DD は日] DD"), "DD は日 19");
});

test("秒も出せる", () => {
  assert.equal(format(d, "HH:mm:ss"), "14:05:09");
});

test("名前のない下書きのファイル名は、作った時刻", () => {
  assert.equal(draftName(d), "2026-12-19-140509.md");
});
