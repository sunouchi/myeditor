// ショートカットの割り当て。画面には触らない。
// 割り当ては "Cmd+Shift+D" の形の文字で持つ。修飾キーの順は Ctrl, Alt, Shift, Cmd。

// 設定で割り当てを変えられる操作（key は、決まった順で書く）
export const ACTIONS = [
  { id: "insertDate", label: "今日の日付を入れる", key: "Shift+Cmd+D" },
  { id: "insertTime", label: "いまの時刻を入れる", key: "Shift+Cmd+H" },
  { id: "insertDateTime", label: "日付と時刻を入れる", key: "Shift+Cmd+J" },
  { id: "copyForSlack", label: "Slack 用にコピー", key: "Shift+Cmd+C" },
  { id: "newTab", label: "新しいタブ", key: "Cmd+T" },
  { id: "closeTab", label: "タブを閉じる", key: "Cmd+W" },
  { id: "openFile", label: "ファイルを開く", key: "Cmd+O" },
  { id: "saveFile", label: "保存", key: "Cmd+S" },
  { id: "saveFileAs", label: "名前を付けて保存", key: "Shift+Cmd+S" },
  { id: "find", label: "検索と置換", key: "Cmd+F" },
];

// 割り当てを変えられない操作
export const FIXED = {
  "Cmd+,": "openSettings",
  "Ctrl+Tab": "nextTab",
  "Ctrl+Shift+Tab": "prevTab",
  "Shift+Cmd+]": "nextTab",
  "Shift+Cmd+[": "prevTab",
};

// ほかの用途で使っているので、割り当てられないキー
const RESERVED = {
  "Cmd+Q": "アプリを終える",
  "Cmd+C": "コピー",
  "Cmd+V": "貼り付け",
  "Cmd+X": "切り取り",
  "Cmd+A": "すべてを選ぶ",
  "Cmd+Z": "取り消す",
  "Shift+Cmd+Z": "やり直す",
  "Cmd+G": "次を検索",
  "Shift+Cmd+G": "前を検索",
  "Ctrl+A": "行の頭へ",
  "Ctrl+E": "行の終わりへ",
  "Ctrl+N": "下の行へ",
  "Ctrl+P": "上の行へ",
  "Ctrl+F": "右へ",
  "Ctrl+B": "左へ",
  "Ctrl+D": "右の 1 字を消す",
  "Ctrl+H": "左の 1 字を消す",
  "Ctrl+K": "行の終わりまで消す",
};

const CODE_KEYS = {
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Enter: "Enter",
  Tab: "Tab",
  Escape: "Esc",
  Backspace: "Backspace",
  Delete: "Delete",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
};

const MODS = ["Ctrl", "Alt", "Shift", "Cmd"];

// 押した場所（code）が分からない出来事のときだけ、文字（key）から読む
const NAMED_KEYS = { " ": "Space", Escape: "Esc", ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right" };
function keyFromName(name) {
  if (typeof name !== "string") return null;
  if (/^[a-z0-9]$/i.test(name)) return name.toUpperCase();
  if (NAMED_KEYS[name]) return NAMED_KEYS[name];
  return Object.values(CODE_KEYS).includes(name) ? name : null;
}

// キーを押した出来事から、割り当ての文字を作る。修飾キーだけのときは null。
// 文字のキーは、配列に左右されないように、押した場所（code）で見る。
export function comboFromEvent(e) {
  const code = e.code || "";
  let key = null;
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else if (CODE_KEYS[code]) key = CODE_KEYS[code];
  else if (code === "") key = keyFromName(e.key);
  if (!key) return null;
  const parts = [];
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");
  if (e.metaKey) parts.push("Cmd");
  parts.push(key);
  return parts.join("+");
}

// 文字を読んで、決まった順に並べ直す。読めなければ null。
export function normalize(combo) {
  if (typeof combo !== "string" || combo === "") return null;
  const parts = combo.split("+");
  // 「+」そのもののキーは無い（「=」で表す）ので、空の部分があれば読めない
  if (parts.some((p) => p === "")) return null;
  const key = parts[parts.length - 1];
  if (MODS.includes(key)) return null;
  const mods = parts.slice(0, -1);
  if (mods.some((m) => !MODS.includes(m))) return null;
  return MODS.filter((m) => mods.includes(m)).concat(key.length === 1 ? key.toUpperCase() : key).join("+");
}

const SHOW_KEY = { Enter: "↩", Tab: "⇥", Esc: "⎋", Backspace: "⌫", Delete: "⌦", Up: "↑", Down: "↓", Left: "←", Right: "→" };

// 画面に出す形（例: ⌘⇧D）
export function display(combo) {
  const n = normalize(combo);
  if (!n) return "";
  const parts = n.split("+");
  const key = parts.pop();
  let out = "";
  if (parts.includes("Ctrl")) out += "⌃";
  if (parts.includes("Alt")) out += "⌥";
  if (parts.includes("Cmd")) out += "⌘";
  if (parts.includes("Shift")) out += "⇧";
  return out + (SHOW_KEY[key] ?? key);
}

const ACCEL_MOD = { Ctrl: "Control", Alt: "Alt", Shift: "Shift", Cmd: "Command" };
const ACCEL_KEY = { Enter: "Return", Esc: "Escape" };

// Mac のメニューに渡す形（例: Command+Shift+D）
export function toAccelerator(combo) {
  const n = normalize(combo);
  if (!n) return null;
  const parts = n.split("+");
  const key = parts.pop();
  return parts.map((m) => ACCEL_MOD[m]).concat(ACCEL_KEY[key] ?? key).join("+");
}

// 割り当ててよいキーかを確かめる。よければ null、だめなら理由の文。
export function problem(combo) {
  const n = normalize(combo);
  if (!n) return "読めないキーです";
  const mods = n.split("+").slice(0, -1);
  if (!mods.includes("Cmd") && !mods.includes("Ctrl")) return "⌘ か ⌃ を含めてください";
  if (RESERVED[n]) return "「" + RESERVED[n] + "」に使っています";
  if (FIXED[n]) return "ほかの操作に使っています";
  return null;
}

// 初めの割り当てに、持ち主が変えた分（overrides）を重ねる。返すもの: { 操作の id: 割り当て }
// 同じキーが重なったら、先に並んでいる操作を優先し、後ろは割り当てなし（""）にする。
export function resolve(overrides = {}) {
  const out = {};
  const used = new Set();
  const wanted = (action) => {
    const o = overrides ? overrides[action.id] : undefined;
    if (o === "") return "";
    const n = normalize(o);
    return n && !problem(n) ? n : action.key;
  };
  for (const action of ACTIONS) {
    let combo = wanted(action);
    if (combo !== "" && used.has(combo)) combo = used.has(action.key) ? "" : action.key;
    if (combo !== "") used.add(combo);
    out[action.id] = combo;
  }
  return out;
}

// 1 つの操作の割り当てを変える。返すもの: { overrides } か { error }
export function assign(overrides, id, combo) {
  const n = normalize(combo);
  const why = problem(combo);
  if (why) return { error: why };
  const current = resolve(overrides);
  const other = ACTIONS.find((a) => a.id !== id && current[a.id] === n);
  if (other) return { error: "「" + other.label + "」に割り当て済みです" };
  return { overrides: { ...overrides, [id]: n } };
}

// 押されたキーに当たる操作の id。無ければ null。
export function actionFor(combo, bindings) {
  const n = normalize(combo);
  if (!n) return null;
  for (const action of ACTIONS) if (bindings[action.id] === n) return action.id;
  return FIXED[n] ?? null;
}
