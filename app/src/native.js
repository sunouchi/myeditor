// 独立した Mac のアプリ（Swift の殻）の上で動くときの、Mac の機能への入口。
// Claude のアプリから入れたときの desktop と同じ形のものを作るので、ほかのコードは、どちらの上でも同じに動く。
// 画面には触らない。殻とのやり取りは、渡された post（殻へ送る関数）だけで行う。
//   画面 → 殻: post({ method, params }) の答えは { ok: true, value } か { ok: false, error: "ENOENT: …" }
//   殻 → 画面: receive(名前, 中身)。名前は menu（メニューが押された）、open（ファイルが渡された）、quit（アプリを終える）

// 殻へ送る関数を返す。殻の上で動いていなければ null
export function shellPost(scope = globalThis) {
  const handler = scope.webkit?.messageHandlers?.myeditor;
  return handler ? (message) => handler.postMessage(message) : null;
}

const MENU_KEYS = ["label", "role", "type", "accelerator", "enabled", "checked"];

// メニューのひな形を、殻に渡せる形にする（関数は渡せないので、番号 id に替える）。
// 返すもの: { items: 渡す形, clicks: 番号から、押されたときに呼ぶ関数を引く表 }
export function packMenu(template) {
  const clicks = [];
  const pack = (item) => {
    const out = {};
    for (const key of MENU_KEYS) if (item[key] !== undefined) out[key] = item[key];
    if (typeof item.click === "function") {
      out.id = clicks.length;
      clicks.push(item.click);
    }
    if (Array.isArray(item.submenu)) out.submenu = item.submenu.map(pack);
    return out;
  };
  return { items: template.map(pack), clicks };
}

export function createNative(post) {
  // 殻を呼ぶ。失敗は、先頭に符号（ENOENT など）の付いた文で投げる（store.js の errorCode が読む形）
  const call = async (method, params = {}) => {
    const reply = await post({ method, params });
    if (!reply?.ok) throw new Error(reply?.error ?? "EIO: 殻から答えが無い");
    return reply.value ?? null;
  };

  let menuClicks = [];
  let openHandler = null;
  let quitHandler = null;

  // 殻からの知らせを受ける。quit は、書きかけを残し終えるまで待てるように、約束（Promise）を返す
  const receive = (name, data = {}) => {
    if (name === "menu") return menuClicks[data.id]?.();
    if (name === "open") for (const path of data.paths ?? []) openHandler?.(path);
    if (name === "quit") return quitHandler?.();
    return undefined;
  };

  return {
    receive,

    fs: {
      readFile: (path) => call("fs.readFile", { path }),
      writeFile: (path, text) => call("fs.writeFile", { path, text: String(text) }),
      stat: (path) => call("fs.stat", { path }),
      exists: (path) => call("fs.exists", { path }),
      mkdir: (path, options) => call("fs.mkdir", { path, recursive: Boolean(options?.recursive) }),
      realpath: (path) => call("fs.realpath", { path }),
    },

    shell: {
      trashItem: (path) => call("shell.trashItem", { path }),
      showItemInFolder: (path) => call("shell.showItemInFolder", { path }),
    },

    Menu: {
      async setApplicationMenu(template) {
        const { items, clicks } = packMenu(template);
        await call("menu.set", { template: items });
        menuClicks = clicks;
      },
      // 右クリックのメニュー。選ばれた項目の関数を呼んでから戻る
      async popup(template) {
        const { items, clicks } = packMenu(template);
        const id = await call("menu.popup", { template: items });
        if (id !== null) clicks[id]?.();
      },
    },

    // ウィンドウの形（タイトルバーを隠す）とアイコンは、殻が初めから持っている。ここでは何もしない
    window: { setOptions: async () => ({ applied: "now" }) },
    app: { dock: { setIcon: async () => {} } },

    // 独立したアプリには、Claude のアプリの許可の仕組みが無い。いつも使える
    permissions: {
      state: async () => "granted",
      request: async (names) => Object.fromEntries(names.map((name) => [name, "granted"])),
      manage: async () => {},
    },

    // 殻だけが持つ機能
    native: {
      // Mac の標準の画面。返すもの: 選ばれた場所。やめたら null
      chooseFile: (message) => call("dialog.open", { message, folder: false }),
      chooseFolder: (message) => call("dialog.open", { message, folder: true }),
      chooseSavePath: (message, name, dir) => call("dialog.save", { message, name, dir: dir ?? null }),
      writeClipboard: (html, text) => call("clipboard.write", { html, text }),
      dragWindow: () => call("window.drag"),
      zoomWindow: () => call("window.zoom"),
      // Finder などから渡されたファイルを受ける関数を決める。決めた時点で、それまでにたまっていた分が届く
      async onOpen(handler) {
        openHandler = handler;
        for (const path of (await call("ready")) ?? []) handler(path);
      },
      // アプリを終える前に呼ぶ関数を決める
      onQuit(handler) {
        quitHandler = handler;
      },
    },
  };
}
