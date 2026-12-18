// Mac のアプリとして動くときだけ使う部分（ウィンドウ、メニュー、アイコン、ファイルを選ぶ画面）。
// Mac のアプリとしての動き方は 2 通りある。どちらも、同じ形の desktop を通して使う。
//   - 独立した Mac のアプリ（Swift の殻）: native.js が desktop を作る。desktop.native に、殻だけが持つ機能がある
//   - Claude のアプリから「アプリとしてインストール」したウィンドウ: Claude のアプリが desktop を渡す

import { ACTIONS, toAccelerator } from "./shortcuts.js";
import { createNative, shellPost } from "./native.js";

// desktop の能力につなぐ。使えない場所では null。
export async function connect() {
  const post = shellPost();
  if (post) {
    const desktop = createNative(post);
    // 殻からの知らせ（メニューが押された、ファイルが渡された、アプリを終える）の受け口
    globalThis.__myeditorNative = desktop.receive;
    return desktop;
  }
  if (typeof window.claude?.use !== "function") return null;
  try {
    return (await window.claude.use("desktop")) ?? null;
  } catch {
    return null;
  }
}

// ウィンドウの形。読み込むたびに同じ値を渡す（違う値を渡すと、ウィンドウを作り直して読み込み直しになる）。
// dragHeight は、上の端のつかんで動かせる帯の高さ。タブ（帯の上から 4px 下に始まる）に重ならない高さにしている。
const WINDOW_OPTIONS = {
  titleBarStyle: "hiddenInset",
  dragHeight: 4,
  width: 1120,
  height: 720,
  minWidth: 520,
  minHeight: 360,
  backgroundColor: "#FFFFFF",
};

// ウィンドウの形を当てる。返すもの:
//   "now": いまのウィンドウに当たっている ／ "next_open": 次に開いたときに回された（インストール中など、ウィンドウが隠れている間）
//   null: 当てられなかった
export async function setupWindow(desktop) {
  try {
    const result = await desktop.window.setOptions(WINDOW_OPTIONS);
    return result?.applied === "next_open" ? "next_open" : "now";
  } catch (error) {
    console.error(error);
    return null;
  }
}

// アイコン（太いハイフンと、朱色のカーソル）を描いて、PNG の data URL にする
export function drawIcon() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext("2d");
  const k = size / 512; // 512 の升目で決めた寸法を縮める
  const rounded = (x, y, w, h, r) => {
    c.beginPath();
    c.roundRect(x * k, y * k, w * k, h * k, r * k);
  };

  // 影
  c.save();
  c.shadowColor = "rgba(31, 29, 26, 0.28)";
  c.shadowBlur = 26 * k;
  c.shadowOffsetY = 14 * k;
  rounded(50, 44, 412, 412, 92);
  c.fillStyle = "#FFFEFB";
  c.fill();
  c.restore();

  // 生成りの面
  const paper = c.createLinearGradient(0, 44 * k, 0, 456 * k);
  paper.addColorStop(0, "#FFFEFB");
  paper.addColorStop(1, "#EFEBE3");
  rounded(50, 44, 412, 412, 92);
  c.fillStyle = paper;
  c.fill();

  // 墨のハイフン
  rounded(168, 235, 120, 30, 8);
  c.fillStyle = "#1F1D1A";
  c.fill();

  // 朱のカーソル
  rounded(322, 170, 22, 160, 8);
  c.fillStyle = "#E0492B";
  c.fill();

  return canvas.toDataURL("image/png");
}

export function setIcon(desktop) {
  try {
    desktop.app.dock.setIcon(drawIcon()).catch(console.error);
  } catch (error) {
    console.error(error);
  }
}

// メニューバーを作る。bindings は { 操作の id: 割り当て }、run は操作を動かす関数。
// withKeys が false のときは、キーを付けない（設定で割り当てを変えている最中に、メニューにキーを取られないように）。
export async function setMenu(desktop, bindings, run, withKeys = true) {
  const label = Object.fromEntries(ACTIONS.map((a) => [a.id, a.label]));
  const item = (id, text = label[id], key = true) => {
    const out = { label: text, click: () => run(id, "menu") };
    const accelerator = withKeys && key ? toAccelerator(bindings[id]) : null;
    if (accelerator) out.accelerator = accelerator;
    return out;
  };
  const settings = { label: "設定…", click: () => run("openSettings", "menu") };
  const template = [
    {
      label: "ファイル",
      submenu: [
        item("newTab"),
        item("openFile", "ファイルを開く…"),
        { type: "separator" },
        item("saveFile", "保存…"),
        item("saveFileAs", "名前を付けて保存…"),
        { type: "separator" },
        item("closeTab"),
        // 独立したアプリでは、「設定…」を、Mac のならいどおり、アプリの名前のメニューに置く（下で足す）
        ...(desktop.native ? [] : [{ type: "separator" }, settings]),
      ],
    },
    { role: "editMenu" },
    {
      label: "書く",
      submenu: [
        item("insertDate"),
        item("insertTime"),
        item("insertDateTime"),
        { type: "separator" },
        item("find", "検索と置換…"),
        { type: "separator" },
        // キーはページの側で受ける（メニュー経由だと、クリップボードに書けないことがあるため）
        item("copyForSlack", label.copyForSlack, false),
      ],
    },
    {
      label: "ウインドウ",
      submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "togglefullscreen" }],
    },
  ];
  if (desktop.native) {
    template.unshift({ role: "appMenu", submenu: [withKeys ? { ...settings, accelerator: "Command+," } : settings] });
  }
  try {
    await desktop.Menu.setApplicationMenu(template);
  } catch (error) {
    console.error(error);
    // ウインドウのメニューが受け付けられなかったときは、それを外してやり直す
    try {
      await desktop.Menu.setApplicationMenu(template.slice(0, 3));
    } catch (again) {
      console.error(again);
    }
  }
}

// シェルに渡す 1 つの引数にする（中に ' や空白があっても、そのまま渡る）
const quote = (text) => "'" + String(text).replace(/'/g, "'\\''") + "'";

// Mac の標準の画面（開く・保存）を出して、選ばれたパスを返す。
//   文字: 選ばれたパス ／ null: やめた ／ undefined: 画面を出せなかった（別のやり方に切り替える）
// expression は、画面を出す AppleScript の式。画面に出す文やファイルの名前は、式に埋めずに args で渡す
// （式の中では item 1 of argv のように読む。名前に記号がまじっていても、式が壊れない）。
async function choose(desktop, expression, args) {
  const lines = ["on run argv", "tell me to activate", "return POSIX path of (" + expression + ")", "end run"];
  const command =
    "/usr/bin/osascript" + lines.map((line) => " -e " + quote(line)).join("") + " --" + args.map((arg) => " " + quote(arg)).join("");
  try {
    const r = await desktop.childProcess.exec(command, { timeout: 600000 });
    if (r.code === 0) return r.stdout.replace(/\r?\n$/, "").replace(/(.)\/$/, "$1") || null;
    if (/-128/.test(r.stderr)) return null;
    console.error(r.stderr);
    return undefined;
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

// 殻の画面を出せなかったとき
const failed = (error) => {
  console.error(error);
  return undefined;
};

export function chooseFile(desktop) {
  if (desktop.native) return desktop.native.chooseFile("開くファイルを選ぶ").catch(failed);
  return choose(desktop, "choose file with prompt (item 1 of argv)", ["開くファイルを選ぶ"]);
}

export function chooseFolder(desktop) {
  if (desktop.native) return desktop.native.chooseFolder("名前のない下書きの置き場を選ぶ").catch(failed);
  return choose(desktop, "choose folder with prompt (item 1 of argv)", ["名前のない下書きの置き場を選ぶ"]);
}

// 標準の「保存」の画面。name は初めに入れておく名前。dir は初めに開くフォルダ（/ で始まる場所。null なら、画面が覚えている場所）。
// 同じ名前のファイルがあるときは、この画面が「置き換えますか」と確かめる。
export function chooseSavePath(desktop, name, dir) {
  if (desktop.native) return desktop.native.chooseSavePath("保存する場所と名前を決める", name, dir).catch(failed);
  const where = dir ? " default location ((item 3 of argv) as POSIX file)" : "";
  return choose(
    desktop,
    "choose file name with prompt (item 1 of argv) default name (item 2 of argv)" + where,
    ["保存する場所と名前を決める", name, ...(dir ? [dir] : [])],
  );
}

// 独立したアプリで、タブの帯をつかんでウィンドウを動かせるようにする。
// 帯の空いた所は、押したらすぐに動く。2 回続けて押すと、ウィンドウを広げる（Mac のタイトルバーと同じ）。
// タブの上は、押したまま少し動かしたときに動く（押して離すだけなら、タブを選ぶ）。ボタンと入力欄の上では動かない。
// （Claude のアプリから入れたウィンドウでは、style.css の app-region が同じ役目をする）
export function setupDrag(desktop, strip) {
  if (!desktop.native) return;
  let from = null;
  strip.addEventListener("mousedown", (e) => {
    from = null;
    if (e.button !== 0 || e.target.closest("button:not(.tab-name), input")) return;
    if (e.target.closest(".tab")) {
      from = { x: e.screenX, y: e.screenY };
    } else if (e.detail === 2) {
      desktop.native.zoomWindow().catch(console.error);
    } else if (e.detail === 1) {
      desktop.native.dragWindow().catch(console.error);
    }
  });
  window.addEventListener("mousemove", (e) => {
    if (!from) return;
    if (e.buttons !== 1) {
      from = null;
    } else if (Math.hypot(e.screenX - from.x, e.screenY - from.y) > 4) {
      from = null;
      desktop.native.dragWindow().catch(console.error);
    }
  });
  window.addEventListener("mouseup", () => {
    from = null;
  });
}

// タブを右クリックしたときのメニュー
export async function tabMenu(desktop, { canReveal, onReveal, onClose }) {
  try {
    await desktop.Menu.popup([
      { label: "Finder で表示", enabled: canReveal, click: onReveal },
      { type: "separator" },
      { label: "タブを閉じる", click: onClose },
    ]);
  } catch (error) {
    console.error(error);
  }
}
