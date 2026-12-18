// Mac のアプリとして動くときだけ使う部分（ウィンドウ、メニュー、アイコン、ファイルを選ぶ画面）。
// Claude のアプリから「アプリとしてインストール」したあとのウィンドウでだけ、desktop.fs などが使える。

import { ACTIONS, toAccelerator } from "./shortcuts.js";

// desktop の能力につなぐ。使えない場所では null。
export async function connect() {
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
  const template = [
    {
      label: "ファイル",
      submenu: [
        item("newTab"),
        item("openFile", "ファイルを開く…"),
        { type: "separator" },
        item("closeTab"),
        { type: "separator" },
        { label: "設定…", click: () => run("openSettings", "menu") },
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

// Mac の標準の「開く」画面を出して、選ばれたパスを返す。
//   文字: 選ばれたパス ／ null: やめた ／ undefined: 画面を出せなかった（別のやり方に切り替える）
async function choose(desktop, what, prompt) {
  const script = "POSIX path of (choose " + what + ' with prompt "' + prompt + '")';
  try {
    const r = await desktop.childProcess.exec("osascript -e 'tell me to activate' -e '" + script + "'", {
      timeout: 600000,
    });
    if (r.code === 0) return r.stdout.trim().replace(/(.)\/$/, "$1") || null;
    if (/-128/.test(r.stderr)) return null;
    console.error(r.stderr);
    return undefined;
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

export function chooseFile(desktop) {
  return choose(desktop, "file", "開くファイルを選ぶ");
}

export function chooseFolder(desktop) {
  return choose(desktop, "folder", "名前のない下書きの置き場を選ぶ");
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
