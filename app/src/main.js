// 全体をつなぐ所。タブ、自動で残す、キー、Slack 用のコピー、Mac のアプリとしての許可の流れ。

import { createEditor, insertText, openFind, selectedLines } from "./editor.js";
import { format, draftName } from "./datetime.js";
import { toSlack } from "./slack.js";
import * as keys from "./shortcuts.js";
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  normalizeSession,
  basename,
  dirname,
  joinPath,
  titleFromText,
  suggestName,
  hasExtension,
} from "./model.js";
import * as store from "./store.js";
import * as mac from "./desktop.js";
import { createSettings } from "./settings.js";

const SETTINGS_TAB = "settings";
const SAVE_DELAY = 500; // 書く手が止まってから残すまで（ミリ秒）
const OPEN_LIMIT = 5 * 1024 * 1024; // ブラウザで開けるファイルの大きさ

const $ = (selector) => document.querySelector(selector);
const el = {
  tabs: $("#tabs"),
  add: $("#add"),
  gear: $("#gear"),
  install: $("#install"),
  strip: $(".strip"),
  notices: $("#notices"),
  editor: $("#editor"),
  veil: $("#veil"),
  settings: $("#settings"),
  toast: $("#toast"),
  file: $("#file"),
};

const app = {
  settings: DEFAULT_SETTINGS,
  bindings: keys.resolve(),
  docs: [], // 開いている下書きとファイル
  activeId: null, // 前に出ているもの（下書きの id か、設定のシートを開いているあいだは SETTINGS_TAB）
  lastDocId: null, // 最後に選ばれていた下書き。設定のシートのうしろに見えているのは、この下書き
  desktop: null, // Mac のアプリとしての能力（無ければ null）
  files: null, // Mac のファイルを読み書きする道具（許可のあとだけ）
  pendingHot: null, // 読み込み直しの前に、残しきれていなかった文章
  silent: false, // 読み込み直しなど、持ち主が書いたのではない変更の最中
};

const editor = createEditor(el.editor, onUpdate);
const view = editor.view;

const settingsView = createSettings(el.settings, {
  settings: () => app.settings,
  bindings: () => app.bindings,
  filesReady: () => app.files !== null,
  change: changeSettings,
  pickFolder,
  recording: () => refreshMenu(true),
  close: () => closeTab(SETTINGS_TAB),
});

// ---------- 下書き ----------

function newId() {
  return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function makeDoc({ id = newId(), kind = "draft", path = null, createdAt = Date.now(), name = null } = {}, text = "") {
  return {
    id,
    kind, // "draft"（名前のない下書き）か "file"（開いたファイル）
    path, // Mac のファイルの場所。まだ無ければ null
    createdAt,
    name, // ブラウザで開いたファイルの名前
    state: editor.newState(text), // 文章・選択・取り消しの履歴
    title: "",
    dirty: false, // まだ残していない変更がある
    mtimeMs: null, // 最後に読み書きしたときの、ファイルの時刻
    eol: text.includes("\r\n") ? "\r\n" : "\n",
    conflict: false, // ほかのアプリで書き換えられている
    overwrite: false, // それでも上書きすると持ち主が決めた
    timer: 0,
    saving: Promise.resolve(),
  };
}

const docText = (doc) => doc.state.doc.toString();
const activeDoc = () => app.docs.find((doc) => doc.id === app.activeId) ?? null;

function titleOf(doc) {
  if (doc.kind === "file" && doc.path) return basename(doc.path);
  return doc.name ?? titleFromText(doc.state.doc.sliceString(0, 2000));
}

function refreshTitle(doc) {
  const title = titleOf(doc);
  if (title === doc.title) return;
  doc.title = title;
  renderTabs();
}

function onUpdate(update) {
  const doc = activeDoc();
  if (!doc) return;
  doc.state = update.state;
  if (!update.docChanged) return;
  if (!app.silent) touch(doc);
  refreshTitle(doc);
}

// 文章を丸ごと入れ替える（読み込み直し）
function setText(doc, text) {
  doc.eol = text.includes("\r\n") ? "\r\n" : "\n";
  const changes = { from: 0, to: doc.state.doc.length, insert: text.replace(/\r\n?/g, "\n") };
  if (doc.id === app.activeId) {
    app.silent = true;
    try {
      view.dispatch({ changes });
    } finally {
      app.silent = false;
    }
  } else {
    doc.state = doc.state.update({ changes }).state;
    refreshTitle(doc);
  }
}

// ---------- タブ ----------

function tabElement(id, title, hint) {
  // 設定のシートを開いているあいだも、うしろの下書きのタブを選ばれた見た目にしておく
  const selected = id === (app.activeId === SETTINGS_TAB ? app.lastDocId : app.activeId);
  const tab = document.createElement("div");
  tab.className = "tab" + (selected ? " is-active" : "");
  tab.dataset.id = id;
  const name = document.createElement("button");
  name.type = "button";
  name.className = "tab-name";
  name.setAttribute("role", "tab");
  name.setAttribute("aria-selected", String(selected));
  name.textContent = title;
  if (hint) name.title = hint;
  const close = document.createElement("button");
  close.type = "button";
  close.className = "tab-x";
  close.setAttribute("aria-label", "「" + title + "」を閉じる");
  close.textContent = "×";
  tab.append(name, close);
  return tab;
}

function renderTabs() {
  const items = app.docs.map((doc) => {
    if (!doc.title) doc.title = titleOf(doc);
    return tabElement(doc.id, doc.title, doc.path);
  });
  el.tabs.replaceChildren(...items);
  el.tabs.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function activate(id) {
  settingsView.stop();
  if (id === SETTINGS_TAB) {
    // 設定は、本文の上に降りるシート。うしろの本文は見えたままで、触れない
    app.activeId = SETTINGS_TAB;
    el.editor.inert = true;
    el.veil.hidden = false;
    el.settings.hidden = false;
    settingsView.render();
    el.settings.querySelector('[aria-pressed="true"], button, input')?.focus();
  } else {
    const doc = app.docs.find((d) => d.id === id) ?? app.docs[0];
    app.activeId = doc.id;
    app.lastDocId = doc.id;
    el.settings.hidden = true;
    el.veil.hidden = true;
    el.editor.inert = false;
    if (view.state !== doc.state) view.setState(doc.state);
    view.requestMeasure();
    view.focus();
  }
  renderTabs();
  renderNotices();
  scheduleSession();
}

// 新しいタブを、いまのタブのすぐ右に入れる。いまのタブが手つかずの空の下書きなら、それと入れ替える。
function place(doc, replaceEmpty = false) {
  const current = activeDoc() ?? app.docs.find((d) => d.id === app.lastDocId);
  const index = current ? app.docs.indexOf(current) : app.docs.length - 1;
  const untouched = current && current.kind === "draft" && !current.path && !current.name && docText(current) === "";
  if (replaceEmpty && untouched) app.docs.splice(index, 1, doc);
  else app.docs.splice(index + 1, 0, doc);
}

function addTab() {
  const doc = makeDoc();
  place(doc);
  activate(doc.id);
}

function closeTab(id = app.activeId) {
  // 設定のシートを開いていたら、まずシートを閉じる
  if (app.activeId === SETTINGS_TAB) activate(app.lastDocId ?? app.docs[0].id);
  if (id === SETTINGS_TAB) return;
  const index = app.docs.findIndex((doc) => doc.id === id);
  if (index < 0) return;
  const doc = app.docs[index];
  const text = docText(doc);
  const empty = text.trim() === "";

  // 閉じる前に、書きかけを残す
  if (doc.dirty) save(doc);
  if (app.files && doc.kind === "draft" && doc.path && empty) {
    // 空になった下書きのファイルは残さない（ごみ箱へ移す。消しはしない）
    const path = doc.path;
    doc.saving.then(() => app.files.trash(path)).catch(console.error);
  }
  if (!app.files) store.dropLocalText(doc.id);
  for (const key of ["conflict:", "save:"]) hideNotice(key + doc.id);

  app.docs.splice(index, 1);
  if (!app.docs.length) app.docs.push(makeDoc());
  if (app.activeId === id) activate(app.docs[Math.min(index, app.docs.length - 1)].id);
  else {
    if (app.lastDocId === id) app.lastDocId = app.docs[0].id;
    renderTabs();
    scheduleSession();
  }

  // 置き場の無い下書きは、閉じると戻せない。少しのあいだ、戻せるようにする。
  if (!doc.path && !empty) {
    toast("タブを閉じました", {
      label: "元に戻す",
      run: () => {
        app.docs.splice(Math.min(index, app.docs.length), 0, doc);
        doc.dirty = true;
        save(doc);
        activate(doc.id);
      },
    });
  }
}

function stepTab(direction) {
  const ids = app.docs.map((doc) => doc.id);
  const index = ids.indexOf(app.activeId === SETTINGS_TAB ? app.lastDocId : app.activeId);
  activate(ids[(index + direction + ids.length) % ids.length]);
}

el.tabs.addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  if (e.target.closest(".tab-x")) closeTab(tab.dataset.id);
  else activate(tab.dataset.id);
});

el.tabs.addEventListener("auxclick", (e) => {
  const tab = e.target.closest(".tab");
  if (tab && e.button === 1) {
    e.preventDefault();
    closeTab(tab.dataset.id);
  }
});

el.tabs.addEventListener("contextmenu", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab || !app.desktop?.fs) return;
  e.preventDefault();
  const doc = app.docs.find((d) => d.id === tab.dataset.id);
  mac.tabMenu(app.desktop, {
    canReveal: Boolean(app.files && doc?.path),
    onReveal: () => app.files?.reveal(doc.path).catch(console.error),
    onClose: () => closeTab(tab.dataset.id),
  });
});

el.add.addEventListener("click", addTab);
el.gear.addEventListener("click", () => (app.activeId === SETTINGS_TAB ? closeTab(SETTINGS_TAB) : activate(SETTINGS_TAB)));

// 設定のシートは、うしろの暗がりを押すか、Esc で閉じる（割り当てを変えている最中の Esc は、変えるのをやめるだけ）
el.veil.addEventListener("click", () => closeTab(SETTINGS_TAB));
window.addEventListener("keydown", (e) => {
  if (app.activeId !== SETTINGS_TAB || e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  closeTab(SETTINGS_TAB);
});

// ---------- 自動で残す ----------

function touch(doc) {
  doc.dirty = true;
  clearTimeout(doc.timer);
  doc.timer = setTimeout(() => save(doc), SAVE_DELAY);
}

// 1 つの下書きの書き込みは、前の書き込みが終わってから始める
function save(doc) {
  clearTimeout(doc.timer);
  doc.saving = doc.saving.then(() => saveNow(doc)).catch((error) => saveFailed(doc, error));
  return doc.saving;
}

async function saveNow(doc) {
  if (!doc.dirty) return;
  const text = docText(doc);
  if (!app.files) {
    store.saveLocalText(doc.id, text);
    doc.dirty = false;
    return;
  }
  if (!doc.path) {
    // 名前のない下書き。中身ができたときに、初めてファイルにする（空のファイルを作らない）
    if (text.trim() === "") {
      doc.dirty = false;
      return;
    }
    doc.path = await app.files.freshPath(app.settings.draftDir, draftName(new Date(doc.createdAt)));
    scheduleSession();
    renderTabs();
  } else if (!doc.overwrite && doc.mtimeMs !== null) {
    // ほかのアプリで書き換えられていたら、上書きせずに持ち主に聞く
    const now = await app.files.mtime(doc.path);
    if (now !== null && now !== doc.mtimeMs) {
      doc.conflict = true;
      showConflict(doc);
      return;
    }
  }
  doc.dirty = false; // 書いている間の変更は、また dirty になる
  try {
    doc.mtimeMs = await app.files.write(doc.path, doc.eol === "\n" ? text : text.replace(/\n/g, doc.eol));
    doc.overwrite = false;
    hideNotice("save:" + doc.id);
  } catch (error) {
    doc.dirty = true;
    throw error;
  }
}

const REASONS = {
  EPERM: "許可がありません",
  EACCES: "書き込めない場所です",
  ENOENT: "場所が見つかりません",
  ENOSPC: "ディスクの空きがありません",
  EISDIR: "フォルダです",
  EFBIG: "大きすぎます",
  EROFS: "書き込めない場所です",
};

function reason(error) {
  const code = store.errorCode(error);
  return REASONS[code] ?? (code || "原因は分かりません");
}

function saveFailed(doc, error) {
  console.error(error);
  showNotice({
    key: "save:" + doc.id,
    docId: doc.id,
    text: "「" + titleOf(doc) + "」を残せませんでした（" + reason(error) + "）。書いた文章は、このウィンドウの中にあります。",
    actions: [{ label: "もう一度残す", run: () => save(doc) }],
  });
}

function showConflict(doc) {
  showNotice({
    key: "conflict:" + doc.id,
    docId: doc.id,
    text: "「" + titleOf(doc) + "」は、ほかのアプリで書き換えられています。",
    actions: [
      { label: "読み込み直す", run: () => reload(doc) },
      {
        label: "このまま上書きする",
        run: () => {
          doc.overwrite = true;
          doc.conflict = false;
          hideNotice("conflict:" + doc.id);
          save(doc);
        },
      },
    ],
  });
}

async function reload(doc) {
  try {
    const { text, mtimeMs } = await app.files.read(doc.path);
    clearTimeout(doc.timer);
    setText(doc, text);
    doc.mtimeMs = mtimeMs;
    doc.dirty = false;
    doc.conflict = false;
    hideNotice("conflict:" + doc.id);
  } catch (error) {
    toast("読み込めませんでした（" + reason(error) + "）");
  }
}

// ウィンドウに戻ってきたとき、ほかのアプリで書き換えられたファイルを読み込み直す
let checking = false;
async function checkExternal() {
  if (!app.files || checking) return;
  checking = true;
  try {
    for (const doc of app.docs.slice()) {
      if (!doc.path || doc.dirty || doc.conflict || doc.mtimeMs === null) continue;
      const now = await app.files.mtime(doc.path);
      if (now !== null && now !== doc.mtimeMs && !doc.dirty) await reload(doc);
    }
  } catch (error) {
    console.error(error);
  } finally {
    checking = false;
  }
}

// ---------- 開いているタブと設定の記録 ----------

function sessionData() {
  return {
    tabs: app.docs.map(({ id, kind, path, createdAt, name }) => ({ id, kind, path, createdAt, name })),
    activeId: app.activeId === SETTINGS_TAB ? app.lastDocId : app.activeId,
  };
}

let sessionTimer = 0;
let stateSaving = Promise.resolve();

function scheduleSession() {
  clearTimeout(sessionTimer);
  sessionTimer = setTimeout(saveSession, 300);
}

function saveSession() {
  clearTimeout(sessionTimer);
  if (!app.files) {
    store.saveLocalSession(sessionData());
    store.saveLocalSettings(app.settings);
    return;
  }
  const state = { version: 1, settings: app.settings, ...sessionData() };
  const files = app.files;
  stateSaving = stateSaving.then(() => files.saveState(state)).catch(console.error);
}

function applySettings(next) {
  app.settings = next;
  app.bindings = keys.resolve(next.keys);
  const root = document.documentElement;
  root.dataset.theme = next.theme;
  root.style.setProperty("--font-size", next.fontSize + "px");
  root.style.setProperty("--line-height", Math.round(next.fontSize * 1.5) + "px");
  view.requestMeasure();
  refreshMenu();
}

function changeSettings(patch) {
  applySettings(normalizeSettings({ ...app.settings, ...patch }));
  scheduleSession();
}

async function pickFolder() {
  if (!app.files) return;
  const path = await mac.chooseFolder(app.desktop);
  if (path === undefined) {
    showNotice({
      key: "folder",
      text: "名前のない下書きの置き場",
      input: { value: app.settings.draftDir, submit: "変更する", run: setFolder },
    });
  } else if (path) setFolder(path);
}

function setFolder(path) {
  if (path.trim() === "") return;
  changeSettings({ draftDir: path.trim() });
  if (app.activeId === SETTINGS_TAB) settingsView.render();
}

// ---------- 操作 ----------

function insert(pattern) {
  if (activeDoc()) insertText(view, format(new Date(), pattern));
}

const actions = {
  insertDate: () => insert(app.settings.dateFormat),
  insertTime: () => insert(app.settings.timeFormat),
  insertDateTime: () => insert(app.settings.dateFormat + " " + app.settings.timeFormat),
  copyForSlack,
  newTab: addTab,
  closeTab: () => closeTab(),
  openFile,
  saveFile,
  saveFileAs,
  find: () => {
    if (activeDoc()) openFind(view);
  },
  openSettings: () => activate(SETTINGS_TAB),
  nextTab: () => stepTab(1),
  prevTab: () => stepTab(-1),
};

// 同じ操作が、メニューとキーの両方から続けて届いたときは、1 回だけ動かす。
// source は届いた元（"key" はページのキー、"menu" はメニューバー）。同じ元から続けて届いた分は、そのまま動かす。
const lastRun = { id: "", source: "", at: 0 };
function runAction(id, source = "menu") {
  if (settingsView.recording) return;
  const now = performance.now();
  const twice = id === lastRun.id && source !== lastRun.source && now - lastRun.at < 150;
  Object.assign(lastRun, { id, source, at: now });
  if (!twice) actions[id]?.();
}

window.addEventListener(
  "keydown",
  (e) => {
    // 日本語の変換中と、設定で割り当てを変えている最中は、何もしない
    if (e.isComposing || e.keyCode === 229 || settingsView.recording) return;
    const combo = keys.comboFromEvent(e);
    const id = combo && keys.actionFor(combo, app.bindings);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    runAction(id, "key");
  },
  true,
);

// ---------- Slack 用のコピー ----------

async function writeClipboard(html, text) {
  // 独立したアプリでは、殻がクリップボードに書く（メニューから選んだときも書ける）
  if (app.desktop?.native) {
    try {
      await app.desktop.native.writeClipboard(html, text);
      return true;
    } catch (error) {
      console.error(error);
    }
  }
  try {
    if (navigator.clipboard?.write && window.ClipboardItem) {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      return true;
    }
  } catch {
    // 下のやり方で、もう一度試す
  }
  let done = false;
  const onCopy = (e) => {
    e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    e.stopPropagation(); // 本文の側のコピーに上書きされないように
    done = true;
  };
  document.addEventListener("copy", onCopy, true);
  try {
    document.execCommand("copy");
  } catch {
    // done が false のまま
  }
  document.removeEventListener("copy", onCopy, true);
  return done;
}

async function copyForSlack() {
  if (!activeDoc()) return;
  const { html, text } = toSlack(selectedLines(view));
  if (text === "") return;
  const ok = await writeClipboard(html, text);
  toast(ok ? "Slack 用にコピーしました" : "コピーできませんでした。キーで、もう一度試してください");
}

// ---------- ファイルを開く ----------

async function openFile() {
  if (app.files) {
    const path = await mac.chooseFile(app.desktop);
    if (path === undefined) {
      showNotice({
        key: "path",
        text: "開くファイルの場所",
        input: { value: "", placeholder: "~/Documents/メモ.md", submit: "開く", run: openPath },
      });
    } else if (path) openPath(path);
  } else if (app.desktop?.fs) {
    checkAccess(true);
  } else {
    el.file.click();
  }
}

// 2 つのパスが、同じファイルを指しているか（~ で始まる書き方や、リンクの違いをならして比べる）
async function sameFile(a, b) {
  if (a === b) return true;
  const [ra, rb] = await Promise.all([app.files.real(a), app.files.real(b)]);
  return ra !== null && ra === rb;
}

// そのファイルを開いているタブ（無ければ null）。except は、数えないタブ
async function docAt(path, except = null) {
  for (const doc of app.docs) {
    if (doc !== except && doc.path && (await sameFile(doc.path, path))) return doc;
  }
  return null;
}

async function openPath(input) {
  const path = input.trim();
  if (path === "") return;
  try {
    const same = await docAt(path);
    if (same) return activate(same.id);
    const { text, mtimeMs } = await app.files.read(path);
    if (text.includes("\u0000")) return toast("テキストのファイルではないようです");
    const doc = makeDoc({ kind: "file", path }, text);
    doc.mtimeMs = mtimeMs;
    place(doc, true);
    activate(doc.id);
  } catch (error) {
    toast("開けませんでした（" + reason(error) + "）");
  }
}

// ---------- 保存、名前を付けて保存 ----------
// 書いたものは自動で残る。ここは、名前のない下書きに名前と場所を付けるためと、いますぐ残すための操作。

// ファイルに保存できる状態か。できなければ、わけを知らせる
function canSave() {
  if (app.files) return true;
  if (app.desktop?.fs) checkAccess(true);
  else toast("このページの中に、自動で残しています");
  return false;
}

// 保存。名前のない下書きは、名前と場所を決める。開いたファイルは、いますぐ残す
async function saveFile() {
  const doc = activeDoc();
  if (!doc || !canSave()) return;
  if (doc.kind === "draft") return saveFileAs();
  await save(doc);
  if (!doc.dirty && !doc.conflict) toast("保存しました");
}

// 名前を付けて保存。保存したあと、このタブは新しいファイルを指す
async function saveFileAs() {
  const doc = activeDoc();
  if (!doc || !canSave()) return;
  const named = doc.kind === "file" && doc.path !== null;
  const name = named
    ? basename(doc.path)
    : suggestName(doc.state.doc.sliceString(0, 2000), draftName(new Date(doc.createdAt)));
  // 開いたファイルは、そのファイルのフォルダから始める。名前のない下書きは、保存の画面が覚えている場所から
  const dir = named ? await app.files.real(dirname(doc.path)) : null;
  const path = await mac.chooseSavePath(app.desktop, name, dir);
  if (path === undefined) {
    showNotice({
      key: "saveas",
      docId: doc.id,
      text: "保存する場所",
      input: {
        value: joinPath(named ? dirname(doc.path) : app.settings.draftDir, name),
        submit: "保存",
        run: (value) => saveTo(doc, value, false),
      },
    });
  } else if (path) saveTo(doc, path, true);
}

// confirmed は、同じ名前のファイルを置き換えてよいと、持ち主が保存の画面で答えているか
async function saveTo(doc, input, confirmed) {
  let path = input.trim();
  if (path === "" || !app.docs.includes(doc)) return;
  if (!hasExtension(path)) {
    path += ".md";
    confirmed = false; // 保存の画面が確かめたのは、拡張子を足す前の名前
  }
  try {
    if (doc.path === null || !(await sameFile(doc.path, path))) {
      if (await docAt(path, doc)) return toast("そのファイルは、別のタブで開いています");
      if (!confirmed && (await app.files.exists(path))) return toast("同じ名前のファイルがあります。別の名前にしてください");
    }
    // 自動で残す書き込みと重ならないように、同じ列に並べる
    clearTimeout(doc.timer);
    const job = doc.saving.then(() => moveTo(doc, path));
    doc.saving = job.catch(() => {});
    await job;
    toast("保存しました");
  } catch (error) {
    console.error(error);
    toast("保存できませんでした（" + reason(error) + "）");
  }
}

// いまの文章を path に書いて、このタブをそのファイルに付け替える
async function moveTo(doc, path) {
  const old = doc.path;
  const same = old !== null && (await sameFile(old, path));
  const target = same ? old : path;
  const text = docText(doc);
  const wasDirty = doc.dirty;
  doc.dirty = false; // 書いている間の変更は、また dirty になる
  let mtimeMs;
  try {
    mtimeMs = await app.files.write(target, doc.eol === "\n" ? text : text.replace(/\n/g, doc.eol));
  } catch (error) {
    doc.dirty = doc.dirty || wasDirty;
    throw error;
  }
  // 名前のない下書きのファイルは、新しい場所へ移したことにする（元のファイルは、ごみ箱へ。消しはしない）
  const draftFile = !same && doc.kind === "draft" ? old : null;
  Object.assign(doc, { kind: "file", path: target, name: null, mtimeMs, conflict: false, overwrite: false });
  for (const key of ["conflict:", "save:"]) hideNotice(key + doc.id);
  doc.title = titleOf(doc);
  renderTabs();
  scheduleSession();
  if (draftFile) app.files.trash(draftFile).catch(console.error);
}

// ブラウザでは、選んだファイルの写しを開く（元のファイルには書き戻せない）
el.file.addEventListener("change", async () => {
  const file = el.file.files[0];
  el.file.value = "";
  if (!file) return;
  if (file.size > OPEN_LIMIT) return toast("大きすぎて開けません");
  const text = await file.text();
  if (text.includes("\u0000")) return toast("テキストのファイルではないようです");
  const doc = makeDoc({ name: file.name }, text);
  doc.dirty = true;
  place(doc, true);
  activate(doc.id);
  save(doc);
  toast("写しを開きました。元のファイルには書き戻しません");
});

// ---------- 知らせ ----------

let toastTimer = 0;

function hideToast() {
  clearTimeout(toastTimer);
  el.toast.hidden = true;
  el.toast.replaceChildren();
}

// 数秒で消える知らせ。action を渡すと、ボタンを 1 つ付ける
function toast(text, action) {
  hideToast();
  el.toast.append(text);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "toast-btn";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      hideToast();
      action.run();
    });
    el.toast.append(button);
  }
  el.toast.hidden = false;
  toastTimer = setTimeout(hideToast, action ? 6000 : 1800);
}

// 持ち主が答えるまで残る知らせ（本文の上に出る）
const notices = new Map();

function showNotice(notice) {
  notices.set(notice.key, notice);
  renderNotices();
}

function hideNotice(key) {
  if (notices.delete(key)) renderNotices();
}

function renderNotices() {
  const items = [];
  for (const notice of notices.values()) {
    // 下書きについての知らせは、その下書きを開いているときだけ出す
    if (notice.docId && notice.docId !== app.activeId) continue;
    const box = document.createElement("div");
    box.className = "notice";
    box.setAttribute("role", "status");
    const text = document.createElement("span");
    text.className = "notice-text";
    text.textContent = notice.text;
    box.append(text);
    if (notice.input) {
      const form = document.createElement("form");
      form.className = "notice-form";
      const field = document.createElement("input");
      field.type = "text";
      field.className = "notice-field";
      field.value = notice.input.value ?? "";
      field.placeholder = notice.input.placeholder ?? "";
      field.setAttribute("aria-label", notice.text);
      field.autocomplete = "off";
      field.spellcheck = false;
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.className = "notice-btn";
      submit.textContent = notice.input.submit;
      form.append(field, submit);
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        hideNotice(notice.key);
        notice.input.run(field.value);
      });
      box.append(form);
      queueMicrotask(() => field.focus());
    }
    for (const action of notice.actions ?? []) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "notice-btn";
      button.textContent = action.label;
      button.addEventListener("click", () => action.run());
      box.append(button);
    }
    const close = document.createElement("button");
    close.type = "button";
    close.className = "notice-x";
    close.setAttribute("aria-label", "閉じる");
    close.textContent = "×";
    close.addEventListener("click", () => hideNotice(notice.key));
    box.append(close);
    items.push(box);
  }
  el.notices.replaceChildren(...items);
  el.notices.hidden = items.length === 0;
}

// ---------- Mac のアプリとして ----------

let menuKey = "";

// メニューバーを、いまの割り当てに合わせる。force は、割り当てを変え始めたとき・終えたとき。
function refreshMenu(force = false) {
  if (!app.desktop?.fs) return;
  const withKeys = !settingsView.recording;
  const key = JSON.stringify(app.bindings) + withKeys;
  if (!force && key === menuKey) return;
  menuKey = key;
  mac.setMenu(app.desktop, app.bindings, runAction, withKeys);
}

// アプリの外（ブラウザや、Claude のアプリのパネル）では、入れるためのボタンだけを出す
async function offerInstall(desktop) {
  const install = desktop.install;
  if (!install) return;
  const offer = (state) => {
    const open = state === "installed" && install.open;
    if (!open && state !== "available") {
      if (state !== "opened" && state !== "cancelled") el.install.hidden = true;
      return;
    }
    el.install.textContent = open ? "アプリで開く" : "Mac に入れる";
    el.install.hidden = false;
    el.install.onclick = () => install[open ? "open" : "request"]().then(offer, console.error);
  };
  try {
    offer(await install.state());
  } catch (error) {
    console.error(error);
  }
}

// ファイルへのアクセスの状態を見て、使えるならつなぐ。ask が true なら、持ち主に聞く（クリックの中からだけ呼ぶ）。
async function checkAccess(ask = false, attempt = 0) {
  const permissions = app.desktop.permissions;
  let state = "unavailable";
  try {
    state = await permissions.state("full-access");
    if (state === "prompt" && ask) state = (await permissions.request(["full-access"]))["full-access"];
  } catch (error) {
    console.error(error);
  }
  if (state === "granted") {
    hideNotice("access");
    if (!app.files) await attachFiles();
    return;
  }
  if (state === "prompt") {
    showNotice({
      key: "access",
      text: store.usedFilesBefore()
        ? "アプリが新しくなりました。前に開いていた下書きを出すには、ファイルへのアクセスを、もう一度許可してください。"
        : "下書きを書類フォルダに残し、ファイルを開けるようにするには、ファイルへのアクセスを許可してください。",
      actions: [{ label: "許可する", run: () => checkAccess(true) }],
    });
  } else if (state === "denied") {
    showNotice({
      key: "access",
      text: "ファイルへのアクセスが「許可しない」になっています。下書きは、このウィンドウの中にだけ残ります。",
      actions: [
        {
          label: "許可の設定を開く",
          run: () => permissions.manage().then(() => checkAccess(), console.error),
        },
      ],
    });
  } else if (attempt < 4) {
    // 開いた直後は、まだ状態が分からないことがある。少し待って確かめ直す
    setTimeout(() => checkAccess(false, attempt + 1), 1500 * (attempt + 1));
  } else {
    showNotice({
      key: "access",
      text: "このウィンドウでは、ファイルへのアクセスを使えません。下書きは、このウィンドウの中にだけ残ります。",
      actions: [{ label: "もう一度確かめる", run: () => checkAccess() }],
    });
  }
}

// Mac のファイルにつなぐ。前に開いていたタブを戻し、許可の前に書いた下書きは引き継ぐ。
async function attachFiles() {
  const files = store.createFiles(app.desktop);
  let saved;
  try {
    saved = await files.loadState();
  } catch (error) {
    console.error(error);
    showNotice({
      key: "access",
      text: "前の記録を読めませんでした（" + reason(error) + "）。下書きは、このウィンドウの中にだけ残ります。",
      actions: [{ label: "もう一度確かめる", run: () => checkAccess() }],
    });
    return;
  }

  const carried = app.docs.filter((doc) => docText(doc).trim() !== "");
  const docs = [];
  let activeId = null;
  if (saved) {
    applySettings(normalizeSettings(saved.settings));
    const session = normalizeSession(saved);
    for (const tab of session.tabs) {
      if (carried.some((doc) => doc.id === tab.id)) continue;
      if (!tab.path) {
        docs.push(makeDoc(tab));
        continue;
      }
      try {
        const { text, mtimeMs } = await files.read(tab.path);
        const doc = makeDoc(tab, text);
        doc.mtimeMs = mtimeMs;
        docs.push(doc);
      } catch (error) {
        // 無くなったファイルのタブは、開かない
        if (store.errorCode(error) !== "ENOENT") console.error(error);
      }
    }
    activeId = session.activeId;
  }
  for (const doc of carried) {
    store.dropLocalText(doc.id);
    doc.dirty = true;
    docs.push(doc);
  }
  if (!docs.length) docs.push(makeDoc());

  app.files = files;
  app.docs = docs;
  store.rememberUsedFiles();
  store.saveLocalSession({ tabs: [], activeId: null });
  const wasSettings = app.activeId === SETTINGS_TAB;
  const target = carried.length ? carried[carried.length - 1].id : docs.some((d) => d.id === activeId) ? activeId : docs[0].id;
  activate(target);
  if (wasSettings) activate(SETTINGS_TAB);
  applyHot(app.pendingHot);
  for (const doc of carried) save(doc);
  saveSession();
  window.addEventListener("focus", checkExternal);
  // 独立したアプリでは、Finder から渡されたファイルを、ここから受け取る（起動のときに渡された分も、ここで届く）
  app.desktop.native?.onOpen(openPath).catch(console.error);
}

async function connectDesktop() {
  const desktop = await mac.connect();
  if (!desktop) return;
  app.desktop = desktop;
  if (!desktop.fs) {
    offerInstall(desktop);
    return;
  }
  mac.setupDrag(desktop, el.strip);
  desktop.native?.onQuit(settle);
  mac.setIcon(desktop);
  await shapeWindow();
  refreshMenu(true);
  checkAccess();
}

// ウィンドウの形を当てる。タイトルバーを隠せたときだけ、左上の丸（閉じる・しまう・広げる）のぶん、タブを右へ寄せる。
// インストールの最中はウィンドウが隠れていて、形は「次に開いたとき」に回される。見えるようになったら、もう一度当てる。
let shapeTries = 0;
async function shapeWindow() {
  const applied = await mac.setupWindow(app.desktop);
  document.documentElement.classList.toggle("is-inset", applied === "now");
  if (applied !== "next_open" || shapeTries >= 2) return;
  shapeTries += 1;
  const retry = () => {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", retry);
    window.removeEventListener("focus", retry);
    shapeWindow();
  };
  document.addEventListener("visibilitychange", retry);
  window.addEventListener("focus", retry);
}

// ---------- 読み込み直しをまたぐ ----------

// 新しい版が入ると、開いているページは読み込み直される。残しきれていない文章を、その前に渡しておく。
function hotSnapshot() {
  const texts = {};
  for (const doc of app.docs) if (doc.dirty) texts[doc.id] = docText(doc);
  return { texts };
}

function applyHot(data) {
  const texts = data?.texts;
  if (!texts) return;
  const left = {};
  for (const [id, text] of Object.entries(texts)) {
    const doc = app.docs.find((d) => d.id === id);
    if (!doc) {
      left[id] = text;
      continue;
    }
    if (docText(doc) !== text) {
      setText(doc, text);
      touch(doc);
    }
  }
  app.pendingHot = Object.keys(left).length ? { texts: left } : null;
}

// ウィンドウを離れるとき・閉じるときは、待たずに残す
function flush() {
  for (const doc of app.docs) {
    if (!doc.dirty) continue;
    if (app.files) save(doc);
    else {
      clearTimeout(doc.timer);
      store.saveLocalText(doc.id, docText(doc));
      doc.dirty = false;
    }
  }
  saveSession();
}

// 独立したアプリを終える前に、殻が呼ぶ。残しきれていない文章と記録を、ファイルに書き終えるまで待つ
async function settle() {
  flush();
  await Promise.all(app.docs.map((doc) => doc.saving));
  await stateSaving;
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flush();
});
window.addEventListener("pagehide", flush);

// ---------- 始める ----------

function start(hot) {
  const saved = store.loadLocal();
  applySettings(normalizeSettings(saved.settings));
  const session = normalizeSession(saved.session);
  app.docs = session.tabs.map((tab) => makeDoc({ ...tab, kind: "draft", path: null }, saved.text(tab.id)));
  if (!app.docs.length) app.docs.push(makeDoc());
  activate(session.activeId ?? app.docs[0].id);
  applyHot(hot);
  connectDesktop();
}

const hot = window.claude?.hot;
hot?.snapshot?.(hotSnapshot);
if (hot?.ready) hot.ready((data) => start(data ?? {}));
else start(hot?.data ?? {});
