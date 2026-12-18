// 箇条書き・番号つき・チェックの行の動き。画面には触らない。
// 行の配列と位置を受け取り、「どの行を、どう置き換えるか」を返す。

export const INDENT = "  ";

const LIST_RE = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))( +|$)(?:\[([ xX])\]( +|$))?(.*)$/;

// 1 行を読む。リストの行でなければ kind は null。
// prefix は、行の頭の字下げと記号（後ろの空白まで）。
export function parseLine(text) {
  const m = LIST_RE.exec(text);
  // 「-」や「1.」だけで後ろに空白が無い行は、リストとして扱わない（打っている途中や区切り線）
  if (!m || m[5] === "") {
    const indent = /^[ \t]*/.exec(text)[0];
    return { kind: null, indent, prefix: indent, content: text.slice(indent.length) };
  }
  const [, indent, bullet, num, delim, gap, check, checkGap, rest] = m;
  const marker = bullet ? bullet : num + delim;
  const isTask = check !== undefined;
  return {
    kind: isTask ? "task" : bullet ? "bullet" : "ordered",
    indent,
    marker,
    number: num ? Number(num) : null,
    delim: delim || null,
    checked: isTask && check !== " ",
    prefix: indent + marker + gap + (isTask ? "[" + check + "]" + checkGap : ""),
    content: rest,
  };
}

function width(indent) {
  let w = 0;
  for (const ch of indent) w += ch === "\t" ? 4 : 1;
  return w;
}

function isBlank(text) {
  return text.trim() === "";
}

// 次の項目の、行の頭
function nextPrefix(info) {
  if (info.kind === "ordered") return info.indent + (info.number + 1) + info.delim + " ";
  if (info.kind === "task") return info.indent + info.marker + " [ ] ";
  return info.indent + info.marker + " ";
}

// 番号を振り直す。around に入っている行を含む「空行で区切られたかたまり」が対象。
// 決まり:
//   - 同じ深さで続く番号つきの項目は、前の番号 + 1
//   - 深さのある（字下げされた）リストの最初の項目は 1
//   - いちばん浅いリストの最初の項目は、書いてある番号のまま（restart に入っていれば 1）
export function renumber(lines, around, restart = new Set()) {
  const out = lines.slice();
  const seen = new Set();
  for (const line of around) {
    if (line < 0 || line >= out.length || seen.has(line) || isBlank(out[line])) continue;
    let from = line;
    let to = line;
    while (from > 0 && !isBlank(out[from - 1])) from--;
    while (to < out.length - 1 && !isBlank(out[to + 1])) to++;
    const counters = new Map(); // 字下げの幅 → 次の番号
    for (let i = from; i <= to; i++) {
      seen.add(i);
      const info = parseLine(out[i]);
      const w = width(info.indent);
      if (!info.kind) {
        // リストでない行。字下げが無ければ、番号の続きを切る
        if (w === 0) counters.clear();
        continue;
      }
      for (const key of [...counters.keys()]) if (key > w) counters.delete(key);
      if (info.kind !== "ordered") {
        counters.delete(w);
        continue;
      }
      const n = counters.has(w) ? counters.get(w) : w > 0 || restart.has(i) ? 1 : info.number;
      counters.set(w, n + 1);
      if (n !== info.number) {
        out[i] = info.indent + n + out[i].slice(info.indent.length + info.marker.length - info.delim.length);
      }
    }
  }
  return out;
}

// 書き換える前と後の行の配列から、置き換える範囲を出す。
// keep の行は、変わっていなくても範囲に入れる（カーソルのある行）。
function replacement(before, after, keep) {
  const max = Math.min(before.length, after.length);
  let head = 0;
  while (head < max && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  head = Math.min(head, keep);
  tail = Math.min(tail, before.length - 1 - keep);
  return {
    fromLine: head,
    toLine: before.length - 1 - tail,
    lines: after.slice(head, after.length - tail),
  };
}

// Enter を押したとき。何もしない（ふつうの改行に任せる）ときは null。
// 返すもの: { fromLine, toLine, lines, cursor: { line, col } }
//   fromLine〜toLine（両端を含む）を lines で置き換え、カーソルを cursor に置く。
export function enter(lines, line, col) {
  const text = lines[line];
  const info = parseLine(text);
  if (!info.kind) return null;
  if (col < info.prefix.length) return null;

  if (isBlank(info.content)) {
    // 中身が空の項目。字下げがあれば 1 段戻す
    if (info.indent.length > 0) {
      const result = indent(lines, line, line, -1);
      const after = result.lines[line - result.fromLine];
      return { ...result, cursor: { line, col: after.length } };
    }
    // 字下げが無ければ、記号を消してリストを抜ける
    const after = lines.slice();
    after[line] = "";
    return { ...replacement(lines, after, line), cursor: { line, col: 0 } };
  }

  // 次の項目を作る。カーソルより後ろの文字は、新しい項目に移す
  const prefix = nextPrefix(info);
  const inserted = lines
    .slice(0, line)
    .concat([text.slice(0, col), prefix + text.slice(col)], lines.slice(line + 1));
  const after = info.kind === "ordered" ? renumber(inserted, [line + 1]) : inserted;
  return { ...replacement(lines, after, line), cursor: { line: line + 1, col: prefix.length } };
}

// Tab（dir = 1）と Shift+Tab（dir = -1）で、fromLine〜toLine の行を字下げする。
// 1 行だけで、リストの行でもないときの Tab は null（ふつうの Tab に任せる）。
// 返すもの: { fromLine, toLine, lines }。カーソルの横の位置は mapCol で移す。
export function indent(lines, fromLine, toLine, dir) {
  const single = fromLine === toLine;
  if (single && dir > 0 && !parseLine(lines[fromLine]).kind) return null;
  const after = lines.slice();
  const touched = new Set();
  for (let i = fromLine; i <= toLine; i++) {
    const text = after[i];
    if (dir > 0) {
      if (isBlank(text)) continue;
      after[i] = INDENT + text;
    } else {
      const lead = /^[ \t]*/.exec(text)[0];
      if (lead.length === 0) continue;
      after[i] = text.slice(lead.startsWith("\t") ? 1 : Math.min(INDENT.length, lead.length));
    }
    touched.add(i);
  }
  const done = touched.size ? renumber(after, [...touched], touched) : after;
  const range = replacement(lines, done, fromLine);
  if (range.toLine < toLine) {
    range.lines = done.slice(range.fromLine, toLine + 1);
    range.toLine = toLine;
  }
  return range;
}

// 行が書き換わったあとの、カーソルの横の位置。
// 記号より後ろにいたら、記号の長さが変わったぶんだけずらす。
export function mapCol(oldText, newText, col) {
  const oldPrefix = parseLine(oldText).prefix.length;
  const newPrefix = parseLine(newText).prefix.length;
  if (col >= oldPrefix) return Math.min(newText.length, newPrefix + (col - oldPrefix));
  return Math.min(col, newPrefix);
}
