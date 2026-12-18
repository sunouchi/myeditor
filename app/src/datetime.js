// 日付と時刻を、決めた形の文字にする。画面には触らない。

export const DEFAULT_DATE = "YYYY-MM-DD";
export const DEFAULT_TIME = "HH:mm";

const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
const TOKEN = /\[([^\]]*)\]|YYYY|YY|MM|M|DD|D|ddd|HH|H|mm|m|ss|s/g;

function pad(n) {
  return String(n).padStart(2, "0");
}

// 使える記号: YYYY YY MM M DD D ddd（曜日 1 字） HH H mm m ss s
// 角かっこの中は、そのまま出す（例: [第]D[日]）
export function format(date, pattern) {
  return pattern.replace(TOKEN, (token, literal) => {
    if (literal !== undefined) return literal;
    switch (token) {
      case "YYYY": return String(date.getFullYear());
      case "YY": return pad(date.getFullYear() % 100);
      case "MM": return pad(date.getMonth() + 1);
      case "M": return String(date.getMonth() + 1);
      case "DD": return pad(date.getDate());
      case "D": return String(date.getDate());
      case "ddd": return WEEK[date.getDay()];
      case "HH": return pad(date.getHours());
      case "H": return String(date.getHours());
      case "mm": return pad(date.getMinutes());
      case "m": return String(date.getMinutes());
      case "ss": return pad(date.getSeconds());
      case "s": return String(date.getSeconds());
      default: return token;
    }
  });
}

// 名前のない下書きのファイル名（作った時刻。あとから変えない）
export function draftName(date) {
  return format(date, "YYYY-MM-DD-HHmmss") + ".md";
}
