import { test } from "node:test";
import assert from "node:assert/strict";
import { createNative, packMenu, shellPost } from "../app/src/native.js";
import { createFiles, errorCode } from "../app/src/store.js";

// 殻のまね。送られたものを覚えて、決めた答えを返す
function fakeShell(answers = {}) {
  const sent = [];
  const post = async (message) => {
    sent.push(message);
    const answer = answers[message.method];
    const reply = typeof answer === "function" ? answer(message.params) : answer;
    return reply ?? { ok: true, value: null };
  };
  return { sent, post };
}

test("殻の上でなければ、殻へ送る関数は無い", () => {
  assert.equal(shellPost({}), null);
  assert.equal(shellPost({ webkit: {} }), null);
  assert.equal(shellPost({ webkit: { messageHandlers: {} } }), null);
});

test("殻の上では、殻へ送る関数ができる", () => {
  const got = [];
  const post = shellPost({ webkit: { messageHandlers: { myeditor: { postMessage: (m) => got.push(m) } } } });
  post({ method: "ready", params: {} });
  assert.deepEqual(got, [{ method: "ready", params: {} }]);
});

test("メニューのひな形は、関数を番号に替えて渡す", () => {
  const a = () => "a";
  const b = () => "b";
  const { items, clicks } = packMenu([
    { label: "ファイル", submenu: [{ label: "新しいタブ", accelerator: "Command+T", click: a }, { type: "separator" }, { label: "閉じる", click: b }] },
    { role: "editMenu" },
  ]);
  assert.deepEqual(items, [
    { label: "ファイル", submenu: [{ label: "新しいタブ", accelerator: "Command+T", id: 0 }, { type: "separator" }, { label: "閉じる", id: 1 }] },
    { role: "editMenu" },
  ]);
  assert.deepEqual(clicks, [a, b]);
});

test("押せない項目と、知らない項目名", () => {
  const { items } = packMenu([{ label: "Finder で表示", enabled: false, click: () => {}, extra: 1 }]);
  assert.deepEqual(items, [{ label: "Finder で表示", enabled: false, id: 0 }]);
});

test("ファイルの読み書きは、殻への呼び出しになる", async () => {
  const shell = fakeShell({
    "fs.readFile": { ok: true, value: "- りんご\n" },
    "fs.stat": { ok: true, value: { mtimeMs: 1700000000000 } },
    "fs.exists": { ok: true, value: false },
  });
  const desktop = createNative(shell.post);
  assert.equal(await desktop.fs.readFile("~/メモ.md", "utf8"), "- りんご\n");
  assert.deepEqual(await desktop.fs.stat("~/メモ.md"), { mtimeMs: 1700000000000 });
  assert.equal(await desktop.fs.exists("~/メモ.md"), false);
  await desktop.fs.writeFile("~/メモ.md", "- 牛乳\n", "utf8");
  await desktop.fs.mkdir("~/下書き", { recursive: true });
  assert.deepEqual(shell.sent, [
    { method: "fs.readFile", params: { path: "~/メモ.md" } },
    { method: "fs.stat", params: { path: "~/メモ.md" } },
    { method: "fs.exists", params: { path: "~/メモ.md" } },
    { method: "fs.writeFile", params: { path: "~/メモ.md", text: "- 牛乳\n" } },
    { method: "fs.mkdir", params: { path: "~/下書き", recursive: true } },
  ]);
});

test("殻の失敗は、先頭に符号の付いた文で投げる", async () => {
  const shell = fakeShell({ "fs.readFile": { ok: false, error: "ENOENT: No such file or directory" } });
  const desktop = createNative(shell.post);
  await assert.rejects(
    () => desktop.fs.readFile("~/無い.md"),
    (error) => errorCode(error) === "ENOENT",
  );
});

test("記録のファイルが無いとき、読み込みは null を返す（store.js と組み合わせて）", async () => {
  const shell = fakeShell({ "fs.readFile": { ok: false, error: "ENOENT: No such file or directory" } });
  const files = createFiles(createNative(shell.post));
  assert.equal(await files.loadState(), null);
});

test("メニューバーの項目が押されたら、その項目の関数を呼ぶ", async () => {
  const shell = fakeShell();
  const desktop = createNative(shell.post);
  const ran = [];
  await desktop.Menu.setApplicationMenu([
    { label: "ファイル", submenu: [{ label: "新しいタブ", click: () => ran.push("新しいタブ") }, { label: "閉じる", click: () => ran.push("閉じる") }] },
  ]);
  assert.equal(shell.sent[0].method, "menu.set");
  desktop.receive("menu", { id: 1 });
  desktop.receive("menu", { id: 0 });
  desktop.receive("menu", { id: 9 });
  assert.deepEqual(ran, ["閉じる", "新しいタブ"]);
});

test("メニューを作り直したら、番号は新しいひな形のものを指す", async () => {
  const desktop = createNative(fakeShell().post);
  const ran = [];
  await desktop.Menu.setApplicationMenu([{ label: "前", click: () => ran.push("前") }]);
  await desktop.Menu.setApplicationMenu([{ label: "後", click: () => ran.push("後") }]);
  desktop.receive("menu", { id: 0 });
  assert.deepEqual(ran, ["後"]);
});

test("右クリックのメニューは、選ばれた項目の関数を呼ぶ。選ばれなければ何もしない", async () => {
  const ran = [];
  const template = [{ label: "Finder で表示", click: () => ran.push("表示") }, { type: "separator" }, { label: "タブを閉じる", click: () => ran.push("閉じる") }];
  await createNative(fakeShell({ "menu.popup": { ok: true, value: 1 } }).post).Menu.popup(template);
  await createNative(fakeShell({ "menu.popup": { ok: true, value: null } }).post).Menu.popup(template);
  assert.deepEqual(ran, ["閉じる"]);
});

test("開く・保存の画面は、選ばれた場所か、やめたら null を返す", async () => {
  const shell = fakeShell({
    "dialog.open": (params) => ({ ok: true, value: params.folder ? "/下書きの置き場" : "/書類/メモ.md" }),
    "dialog.save": { ok: true, value: null },
  });
  const { native } = createNative(shell.post);
  assert.equal(await native.chooseFile("開くファイルを選ぶ"), "/書類/メモ.md");
  assert.equal(await native.chooseFolder("置き場を選ぶ"), "/下書きの置き場");
  assert.equal(await native.chooseSavePath("保存する場所", "メモ.md", undefined), null);
  assert.deepEqual(shell.sent[2], { method: "dialog.save", params: { message: "保存する場所", name: "メモ.md", dir: null } });
});

test("Finder から渡されたファイルは、受ける関数を決めたときに、たまっていた分から届く", async () => {
  const shell = fakeShell({ ready: { ok: true, value: ["/書類/先に渡された.md"] } });
  const desktop = createNative(shell.post);
  const opened = [];
  // 受ける関数を決める前の知らせは、捨てる（殻は、用意ができるまで渡さずに持っている）
  desktop.receive("open", { paths: ["/書類/早すぎる.md"] });
  await desktop.native.onOpen((path) => opened.push(path));
  desktop.receive("open", { paths: ["/書類/あとから.md", "/書類/もう 1 つ.txt"] });
  assert.deepEqual(opened, ["/書類/先に渡された.md", "/書類/あとから.md", "/書類/もう 1 つ.txt"]);
});

test("アプリを終える知らせは、残し終えるまで待てる形で返す", async () => {
  const desktop = createNative(fakeShell().post);
  assert.equal(desktop.receive("quit"), undefined);
  let done = false;
  desktop.native.onQuit(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    done = true;
  });
  await desktop.receive("quit");
  assert.equal(done, true);
});

test("許可は、いつも通っている。ウィンドウの形は、もう当たっている", async () => {
  const desktop = createNative(fakeShell().post);
  assert.equal(await desktop.permissions.state("full-access"), "granted");
  assert.deepEqual(await desktop.permissions.request(["full-access"]), { "full-access": "granted" });
  assert.deepEqual(await desktop.window.setOptions({ titleBarStyle: "hiddenInset" }), { applied: "now" });
});
