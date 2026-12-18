// 設定・開いているタブの記録・タブの名前の決め方。画面にもファイルにも触らない。

import { DEFAULT_DATE, DEFAULT_TIME } from "./datetime.js";
import { parseLine } from "./lists.js";

export const DEFAULT_SETTINGS = {
  theme: "auto", // 見た目: auto（Mac の設定に合わせる）、light、dark
  fontSize: 16,
  dateFormat: DEFAULT_DATE,
  timeFormat: DEFAULT_TIME,
  draftDir: "~/Documents/myeditor", // 名前のない下書きの置き場（Mac のアプリのときだけ使う）
  keys: {}, // 持ち主が変えたショートカット。{ 操作の id: "Cmd+Shift+D" }
};

const THEMES = ["auto", "light", "dark"];

// 保存してあった設定を読む。壊れた値や知らない値は、初めの値に戻す。
export function normalizeSettings(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const size = Math.round(Number(s.fontSize));
  const text = (v, fallback) => (typeof v === "string" && v.trim() !== "" ? v : fallback);
  const keys = {};
  if (s.keys && typeof s.keys === "object") {
    for (const [id, combo] of Object.entries(s.keys)) if (typeof combo === "string") keys[id] = combo;
  }
  return {
    theme: THEMES.includes(s.theme) ? s.theme : DEFAULT_SETTINGS.theme,
    fontSize: Number.isFinite(size) ? Math.min(28, Math.max(12, size)) : DEFAULT_SETTINGS.fontSize,
    dateFormat: text(s.dateFormat, DEFAULT_SETTINGS.dateFormat),
    timeFormat: text(s.timeFormat, DEFAULT_SETTINGS.timeFormat),
    draftDir: text(s.draftDir, DEFAULT_SETTINGS.draftDir).trim().replace(/(.)\/+$/, "$1"),
    keys,
  };
}

// 保存してあった「開いているタブ」の記録を読む。
// タブ 1 つ: { id, kind: "draft" | "file", path, createdAt, name }
//   name は、ブラウザで開いたファイルの名前（書き戻す先が無いので、名前だけ覚える）。ふつうは null
export function normalizeSession(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const tabs = [];
  const seen = new Set();
  for (const t of Array.isArray(s.tabs) ? s.tabs : []) {
    if (!t || typeof t.id !== "string" || t.id === "" || seen.has(t.id)) continue;
    const path = typeof t.path === "string" && t.path !== "" ? t.path : null;
    const kind = t.kind === "file" && path ? "file" : "draft";
    const createdAt = Number.isFinite(t.createdAt) ? t.createdAt : Date.now();
    const name = typeof t.name === "string" && t.name !== "" ? t.name : null;
    seen.add(t.id);
    tabs.push({ id: t.id, kind, path, createdAt, name });
  }
  const activeId = tabs.some((t) => t.id === s.activeId) ? s.activeId : tabs.length ? tabs[0].id : null;
  return { tabs, activeId };
}

export function basename(path) {
  const parts = String(path).split("/").filter((p) => p !== "");
  return parts.length ? parts[parts.length - 1] : "";
}

export function dirname(path) {
  const p = String(path).replace(/\/+$/, "");
  const i = p.lastIndexOf("/");
  if (i < 0) return ".";
  return i === 0 ? "/" : p.slice(0, i);
}

export function joinPath(dir, name) {
  return String(dir).replace(/\/+$/, "") + "/" + name;
}

const TITLE_MAX = 24;

// 名前のない下書きのタブの名前。最初の、中身のある行から取る。
export function titleFromText(text) {
  for (const raw of String(text).split("\n", 50)) {
    if (raw.trim() === "") continue;
    let line = raw.trimStart().replace(/^#{1,6}\s+/, "").replace(/^>\s?/, "");
    const info = parseLine(line);
    if (info.kind) line = info.content;
    line = line.replace(/[*_`~]/g, "").trim();
    if (line === "") continue;
    const chars = Array.from(line);
    return chars.length > TITLE_MAX ? chars.slice(0, TITLE_MAX).join("") + "…" : line;
  }
  return "無題";
}

// 保存の画面に、初めに入れておくファイルの名前。最初の、中身のある行から作る。作れなければ fallback を返す。
export function suggestName(text, fallback) {
  const title = titleFromText(text);
  if (title === "無題") return fallback;
  const stem = title
    .replace(/…$/, "")
    .replace(/[\/:\\\u0000-\u001f\u007f]/g, "-")
    .replace(/^[.\s]+/, "")
    .trim();
  return stem === "" ? fallback : stem + ".md";
}

// 名前に拡張子（.md など）が付いているか
export function hasExtension(path) {
  return /\.[^./\s]+$/.test(basename(path));
}

// 同じ名前のファイルがあるときに、後ろに番号を付けた名前を作る（例: a.md → a-2.md）
export function numberedName(name, n) {
  const i = name.lastIndexOf(".");
  if (i <= 0) return name + "-" + n;
  return name.slice(0, i) + "-" + n + name.slice(i);
}
