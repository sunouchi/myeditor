// 設定の画面。タブの帯の下から降りるシートとして開く。
// host（本体）から受け取るもの:
//   settings()        いまの設定
//   bindings()        いまのショートカットの割り当て { 操作の id: 割り当て }
//   filesReady()      Mac のファイルに残せる状態か
//   change(patch)     設定を変える
//   pickFolder()      下書きの置き場を選ぶ
//   recording(on)     割り当てを変えている最中かどうかを知らせる
//   close()           シートを閉じる

import { ACTIONS, display, assign, comboFromEvent } from "./shortcuts.js";
import { format } from "./datetime.js";
import { DEFAULT_SETTINGS } from "./model.js";

function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children);
  return node;
}

const THEMES = [
  ["auto", "自動"],
  ["light", "明るい"],
  ["dark", "暗い"],
];

export function createSettings(root, host) {
  let recordingId = null;

  function row(label, forId, ...controls) {
    const name = forId ? h("label", { class: "set-label", for: forId }, label) : h("span", { class: "set-label" }, label);
    return h("div", { class: "set-row" }, name, ...controls);
  }

  // 形（YYYY-MM-DD など）を入れる欄と、その形で出したいまの日時の見本
  function formatRow(label, id, key) {
    const sample = h("span", { class: "set-sample" });
    const show = () => {
      sample.textContent = format(new Date(), host.settings()[key]);
    };
    const input = h("input", {
      id,
      class: "set-field",
      type: "text",
      value: host.settings()[key],
      placeholder: DEFAULT_SETTINGS[key],
      autocomplete: "off",
      spellcheck: "false",
      oninput: () => {
        host.change({ [key]: input.value });
        show();
      },
      // 空のまま離れたら、初めの形に戻っているので、欄にも出す
      onchange: () => {
        input.value = host.settings()[key];
      },
    });
    show();
    return row(label, id, input, sample);
  }

  function themeRow() {
    const buttons = THEMES.map(([value, text]) =>
      h(
        "button",
        {
          type: "button",
          class: "seg-btn",
          "aria-pressed": String(host.settings().theme === value),
          onclick: () => {
            host.change({ theme: value });
            buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(THEMES[i][0] === value)));
          },
        },
        text,
      ),
    );
    return row("見た目", null, h("div", { class: "seg", role: "group", "aria-label": "見た目" }, ...buttons));
  }

  function sizeRow() {
    const input = h("input", {
      id: "set-size",
      class: "set-field set-num",
      type: "number",
      min: "12",
      max: "28",
      step: "1",
      value: String(host.settings().fontSize),
      oninput: () => {
        const n = Number(input.value);
        if (Number.isInteger(n) && n >= 12 && n <= 28) host.change({ fontSize: n });
      },
      onchange: () => {
        input.value = String(host.settings().fontSize);
      },
    });
    return row("文字の大きさ", "set-size", input);
  }

  function folderRow() {
    if (!host.filesReady()) {
      return row("名前のない下書きの置き場", null, h("span", { class: "set-path" }, "このウィンドウの中（Mac のアプリに入れて、ファイルへのアクセスを許可すると、書類フォルダに残ります）"));
    }
    return row(
      "名前のない下書きの置き場",
      null,
      h("span", { class: "set-path" }, host.settings().draftDir),
      h("button", { type: "button", class: "set-btn", onclick: () => host.pickFolder() }, "変更…"),
    );
  }

  function keyRow(action) {
    const combo = host.bindings()[action.id];
    const recording = recordingId === action.id;
    return h(
      "div",
      { class: "key-row" + (recording ? " is-recording" : ""), "data-id": action.id },
      h("span", { class: "key-label" }, action.label),
      h("span", { class: "key-error", role: "status" }),
      h(
        "button",
        {
          type: "button",
          class: "key",
          "aria-label": action.label + "のキーを変える（いまは " + (display(combo) || "なし") + "）",
          onclick: () => (recording ? stop() : start(action.id)),
        },
        recording ? "キーを押してください" : display(combo) || "なし",
      ),
    );
  }

  function render() {
    root.replaceChildren(
      h("h1", { class: "sr" }, "設定"),
      themeRow(),
      sizeRow(),
      formatRow("日付の形", "set-date", "dateFormat"),
      formatRow("時刻の形", "set-time", "timeFormat"),
      folderRow(),
      h(
        "div",
        { class: "set-row set-row-top" },
        h("span", { class: "set-label" }, "ショートカット"),
        h("div", { class: "keys", role: "group", "aria-label": "ショートカット" }, ...ACTIONS.map(keyRow)),
      ),
      h(
        "div",
        { class: "set-foot" },
        h(
          "button",
          {
            type: "button",
            class: "set-btn set-reset",
            onclick: () => {
              stop();
              host.change({ keys: {} });
              renderKeys();
            },
          },
          "ショートカットを元に戻す",
        ),
        h(
          "button",
          {
            type: "button",
            class: "set-done",
            onclick: () => {
              stop();
              host.close();
            },
          },
          "完了",
        ),
      ),
    );
  }

  function renderKeys() {
    root.querySelector(".keys")?.replaceChildren(...ACTIONS.map(keyRow));
  }

  // 割り当てを変えている最中のキー
  function onKey(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // やめる。行を描き直すので、フォーカスを同じ行のキーに戻す
      const id = recordingId;
      stop();
      root.querySelector('.key-row[data-id="' + id + '"] .key')?.focus();
      return;
    }
    const combo = comboFromEvent(e);
    if (!combo) return; // 修飾キーだけ。続きを待つ
    const result = assign(host.settings().keys, recordingId, combo);
    if (result.error) {
      const error = root.querySelector('.key-row[data-id="' + recordingId + '"] .key-error');
      if (error) error.textContent = display(combo) + " は使えません。" + result.error;
      return;
    }
    const id = recordingId;
    stop();
    host.change({ keys: result.overrides });
    renderKeys();
    root.querySelector('.key-row[data-id="' + id + '"] .key')?.focus();
  }

  // ほかの場所を押したら、やめる
  function onPointer(e) {
    if (!e.target.closest?.(".key-row.is-recording")) stop();
  }

  function start(id) {
    stop();
    recordingId = id;
    host.recording(true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPointer, true);
    renderKeys();
    root.querySelector('.key-row[data-id="' + id + '"] .key')?.focus();
  }

  function stop() {
    if (recordingId === null) return;
    recordingId = null;
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
    host.recording(false);
    renderKeys();
  }

  return {
    render,
    stop,
    get recording() {
      return recordingId !== null;
    },
  };
}
