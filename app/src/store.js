// 下書きと設定の残し方。2 通りある。
//   - ブラウザの中（localStorage）: Mac のアプリに入れる前や、ファイルへのアクセスが無いとき
//   - Mac のファイル（desktop.fs）: Mac のアプリで、ファイルへのアクセスを許可したあと

import { dirname, joinPath, numberedName } from "./model.js";

const KEY_SESSION = "myeditor.session";
const KEY_SETTINGS = "myeditor.settings";
const KEY_DOC = "myeditor.doc.";
const KEY_USED_FS = "myeditor.usedFiles";

// localStorage は、使えなかったり消えたりする。失敗しても、書くことは続けられるようにする。
function get(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // 残せなくても、画面の上の文章はそのまま
  }
}

function remove(key) {
  try {
    localStorage.removeItem(key);
  } catch {
    // 同上
  }
}

function getJSON(key) {
  try {
    return JSON.parse(get(key));
  } catch {
    return null;
  }
}

// ブラウザの中に残したものを読む。返すもの: { settings, session, text(id) }
export function loadLocal() {
  return {
    settings: getJSON(KEY_SETTINGS),
    session: getJSON(KEY_SESSION),
    text: (id) => get(KEY_DOC + id) ?? "",
  };
}

export function saveLocalSession(session) {
  set(KEY_SESSION, JSON.stringify(session));
}

export function saveLocalSettings(settings) {
  set(KEY_SETTINGS, JSON.stringify(settings));
}

export function saveLocalText(id, text) {
  if (text === "") remove(KEY_DOC + id);
  else set(KEY_DOC + id, text);
}

export function dropLocalText(id) {
  remove(KEY_DOC + id);
}

// Mac のファイルに残したことがあるか（許可を頼む文を選ぶのに使う）
export function usedFilesBefore() {
  return get(KEY_USED_FS) === "1";
}

export function rememberUsedFiles() {
  set(KEY_USED_FS, "1");
}

// 失敗の先頭に付く符号（"ENOENT: …" の ENOENT）
export function errorCode(error) {
  const m = /^([A-Z][A-Z0-9_]+)\b/.exec(error?.message ?? "");
  return m ? m[1] : "";
}

// 設定と「開いているタブ」の記録を置くファイル
export const STATE_PATH = "~/Library/Application Support/myeditor/state.json";

// Mac のファイルを読み書きする道具をまとめる
export function createFiles(desktop) {
  const { fs, shell } = desktop;
  return {
    // 記録が無ければ null
    async loadState() {
      let raw;
      try {
        raw = await fs.readFile(STATE_PATH, "utf8");
      } catch (error) {
        if (errorCode(error) === "ENOENT") return null;
        throw error;
      }
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    },

    async saveState(state) {
      await fs.mkdir(dirname(STATE_PATH), { recursive: true });
      await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2), "utf8");
    },

    // 返すもの: { text, mtimeMs }
    async read(path) {
      const text = await fs.readFile(path, "utf8");
      const stat = await fs.stat(path);
      return { text, mtimeMs: stat.mtimeMs };
    },

    // ファイルが最後に書き換わった時刻。ファイルが無ければ null
    async mtime(path) {
      try {
        return (await fs.stat(path)).mtimeMs;
      } catch (error) {
        if (errorCode(error) === "ENOENT") return null;
        throw error;
      }
    },

    // 書いたあとの、最後に書き換わった時刻を返す
    async write(path, text) {
      await fs.writeFile(path, text, "utf8");
      return (await fs.stat(path)).mtimeMs;
    },

    exists(path) {
      return fs.exists(path);
    },

    // リンクや ~ をならした、本当の場所。ファイルが無いときなどは null
    async real(path) {
      try {
        return await fs.realpath(path);
      } catch {
        return null;
      }
    },

    // 名前のない下書きを置く、まだ使われていないパスを決める（フォルダが無ければ作る）
    async freshPath(dir, name) {
      await fs.mkdir(dir, { recursive: true });
      let path = joinPath(dir, name);
      for (let n = 2; await fs.exists(path); n++) path = joinPath(dir, numberedName(name, n));
      return path;
    },

    // ごみ箱へ移す（消さない）
    async trash(path) {
      await shell.trashItem(path);
    },

    async reveal(path) {
      await shell.showItemInFolder(path);
    },
  };
}
