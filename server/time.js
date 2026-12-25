function pad(n, w = 2) { return String(n).padStart(w, '0'); }
function fmt(d = new Date(), withTime = true) {
  const dt = d instanceof Date ? d : new Date(d);
  const s = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
  return withTime ? `${s} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:${pad(dt.getSeconds())}` : s;
}
function nowStr() { return fmt(new Date()); }
function ymd(d = new Date()) { return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`; }
function parseTime(s) { return new Date(String(s).replace(' ', 'T')).getTime(); }
module.exports = { pad, fmt, nowStr, ymd, parseTime };
