// 検索と置換の帯。本文の上（タブの帯のすぐ下）に出る。

import {
  SearchQuery,
  setSearchQuery,
  getSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  closeSearchPanel,
} from "../vendor/codemirror.js";

const MARKUP = `
<label class="find-label" for="find-q">検索</label>
<div class="find-box">
  <input id="find-q" class="find-field" type="text" main-field="true" autocomplete="off" spellcheck="false">
  <span class="find-count" aria-live="polite"></span>
</div>
<label class="find-label find-label-r" for="find-r">置換</label>
<div class="find-box find-box-r">
  <input id="find-r" class="find-field" type="text" autocomplete="off" spellcheck="false">
</div>
<div class="find-acts">
  <button type="button" class="find-btn" data-act="prev">前へ</button>
  <button type="button" class="find-btn" data-act="next">次へ</button>
  <button type="button" class="find-btn" data-act="replace">置換</button>
  <button type="button" class="find-btn" data-act="all">すべて置換</button>
  <button type="button" class="find-x" data-act="close" aria-label="閉じる">×</button>
</div>`;

const COUNT_LIMIT = 9999;

// いくつ見つかったかと、いま選んでいるのが何番目か
function count(state, query) {
  if (!query.valid) return { total: 0, current: 0 };
  const main = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let current = 0;
  while (!cursor.next().done && total < COUNT_LIMIT) {
    total++;
    if (cursor.value.from === main.from && cursor.value.to === main.to) current = total;
  }
  return { total, current };
}

export function createFindPanel(view) {
  const dom = document.createElement("div");
  dom.className = "find";
  dom.setAttribute("role", "search");
  dom.innerHTML = MARKUP;
  const q = dom.querySelector("#find-q");
  const r = dom.querySelector("#find-r");
  const counter = dom.querySelector(".find-count");

  const commit = () => {
    const query = new SearchQuery({ search: q.value, replace: r.value, literal: true });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  };
  const close = () => {
    closeSearchPanel(view);
    view.focus();
  };
  const showCount = (state) => {
    const query = getSearchQuery(state);
    if (query.search === "") {
      counter.textContent = "";
      return;
    }
    const { total, current } = count(state, query);
    counter.textContent = current ? current + " / " + total : String(total);
  };

  q.addEventListener("input", commit);
  r.addEventListener("input", commit);
  dom.addEventListener("keydown", (e) => {
    // 日本語の変換中のキーは、変換に任せる
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Enter" && e.target === q) {
      e.preventDefault();
      (e.shiftKey ? findPrevious : findNext)(view);
    } else if (e.key === "Enter" && e.target === r) {
      e.preventDefault();
      replaceNext(view);
    }
  });
  dom.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "prev") findPrevious(view);
    else if (act === "next") findNext(view);
    else if (act === "replace") replaceNext(view);
    else if (act === "all") replaceAll(view);
    else if (act === "close") close();
  });

  return {
    dom,
    top: true,
    mount() {
      const query = getSearchQuery(view.state);
      q.value = query.search;
      r.value = query.replace;
      showCount(view.state);
      q.select();
    },
    update(u) {
      const query = getSearchQuery(u.state);
      if (q.value !== query.search) q.value = query.search;
      if (r.value !== query.replace) r.value = query.replace;
      showCount(u.state);
    },
  };
}
