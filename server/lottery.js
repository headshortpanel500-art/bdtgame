// Lottery engine: issue schedule, deterministic draws, betting, settlement.
// Families: wingo (WinGo), trx (Trx WinGo), k3, d5 (5D), bingo18, 4d.
const crypto = require('crypto');
const T = require('./time');
const fx = require('./fixtures');

let DB = null;

// ---------- type registry ----------
const types = {};
function addType(t, family) {
  if (!t || t.typeID === undefined) return;
  const id = Number(t.typeID);
  types[id] = {
    typeID: id,
    typeName: t.typeName || ('Game ' + id),
    intervalM: Number(t.intervalM || 1),
    gameCode: t.gameCode || '',
    family,
    scope: t.scope || '1|10|100|1000',
    betMultiple: t.betMultiple || '1|5|10|20|50|100',
    sort: t.sort || 0,
    saasGameId: t.saasGameId || 0,
    scopeList: String(t.scope || '1|10|100|1000').split('|').map(Number),
    multipleList: String(t.betMultiple || '1|5|10|20|50|100').split('|').map(Number),
  };
}
function bootstrapTypes() {
  for (const t of (fx.load('GetTypeList') || [])) addType(t, 'wingo');
  for (const t of (fx.load('GetTRXtypeList') || [])) addType(t, 'trx');
  for (const t of (fx.load('Get5DtypeList') || [])) addType(t, 'd5');
  for (const t of (fx.load('GetK3TypeList') || [])) addType(t, 'k3');
  for (const t of (fx.load('GetBingo18TypeList') || [])) addType(t, 'bingo18');
  for (const t of (fx.load('Get4DTypeList') || [])) addType(t, '4d');
  // fallback built-ins if fixtures missing
  if (!Object.values(types).some((x) => x.family === 'wingo')) {
    addType({ typeID: 30, typeName: '30 second', intervalM: 0.5, gameCode: 'WinGo_30S' }, 'wingo');
    addType({ typeID: 1, typeName: 'Win 1 minute', intervalM: 1, gameCode: 'WinGo_1M' }, 'wingo');
    addType({ typeID: 2, typeName: 'Win 3 minute', intervalM: 3, gameCode: 'WinGo_3M' }, 'wingo');
    addType({ typeID: 3, typeName: 'Win 5 minute', intervalM: 5, gameCode: 'WinGo_5M' }, 'wingo');
  }
  // VideoWinGo reuses the WinGo draw/payout engine under its own game codes.
  for (const [id, code, mins, name] of [[40, 'VideoWinGo_1M', 1, 'Video Win 1 Minute'], [41, 'VideoWinGo_3M', 3, 'Video Win 3 Minute'], [42, 'VideoWinGo_5M', 5, 'Video Win 5 Minute']]) {
    if (!Object.values(types).some((x) => x.gameCode === code)) addType({ typeID: id, typeName: name, intervalM: mins, gameCode: code }, 'wingo');
  }
  if (!Object.values(types).some((x) => x.family === 'k3')) {
    addType({ typeID: 9, typeName: 'K3 1 Minute', intervalM: 1, gameCode: 'K3_1M' }, 'k3');
    addType({ typeID: 10, typeName: 'K3 3 Minute', intervalM: 3, gameCode: 'K3_3M' }, 'k3');
    addType({ typeID: 11, typeName: 'K3 5 Minute', intervalM: 5, gameCode: 'K3_5M' }, 'k3');
    addType({ typeID: 12, typeName: 'K3 10  Minute', intervalM: 10, gameCode: 'K3_10M' }, 'k3');
  }
  if (!Object.values(types).some((x) => x.family === 'd5')) {
    addType({ typeID: 5, typeName: '5D 1 Minute', intervalM: 1, gameCode: 'D5_1M' }, 'd5');
    addType({ typeID: 6, typeName: '5D 3 Minute', intervalM: 3, gameCode: 'D5_3M' }, 'd5');
    addType({ typeID: 7, typeName: '5D 5 Minute', intervalM: 5, gameCode: 'D5_5M' }, 'd5');
    addType({ typeID: 8, typeName: '5D 10 Minute', intervalM: 10, gameCode: 'D5_10M' }, 'd5');
  }
  if (!Object.values(types).some((x) => x.family === 'trx')) {
    addType({ typeID: 13, typeName: 'Trx Win 1 Minute', intervalM: 1, gameCode: 'TrxWinGo_1M' }, 'trx');
    addType({ typeID: 14, typeName: 'Trx Win 3 Minute', intervalM: 3, gameCode: 'TrxWinGo_3M' }, 'trx');
    addType({ typeID: 15, typeName: 'Trx Win 5 Minute', intervalM: 5, gameCode: 'TrxWinGo_5M' }, 'trx');
  }
  if (!Object.values(types).some((x) => x.family === 'bingo18')) {
    addType({ typeID: 16, typeName: 'Bingo18 1 Minute', intervalM: 1, gameCode: 'Bingo18_1M' }, 'bingo18');
    addType({ typeID: 17, typeName: 'Bingo18 3 Minute', intervalM: 3, gameCode: 'Bingo18_3M' }, 'bingo18');
    addType({ typeID: 18, typeName: 'Bingo18 5 Minute', intervalM: 5, gameCode: 'Bingo18_5M' }, 'bingo18');
  }
  if (!Object.values(types).some((x) => x.family === '4d')) {
    addType({ typeID: 19, typeName: '4D 1 Minute', intervalM: 1, gameCode: '4D_1M' }, '4d');
    addType({ typeID: 20, typeName: '4D 3 Minute', intervalM: 3, gameCode: '4D_3M' }, '4d');
    addType({ typeID: 21, typeName: '4D 5 Minute', intervalM: 5, gameCode: '4D_5M' }, '4d');
  }
}
function findType(id) { return types[Number(id)] || null; }
function firstOf(family) { return Object.values(types).find((x) => x.family === family) || null; }

// ---------- period math ----------
const PREFIX = {
  WinGo_30S: 5, WinGo_1M: 1, WinGo_3M: 2, WinGo_5M: 3,
  TrxWinGo_1M: 4, TrxWinGo_3M: 4, TrxWinGo_5M: 4,
  D5_1M: 6, D5_3M: 7, D5_5M: 8, D5_10M: 9,
  K3_1M: 0, K3_3M: 1, K3_5M: 2, K3_10M: 3,
  Bingo18_1M: 6, Bingo18_3M: 7, Bingo18_5M: 8, Bingo18_10M: 9,
  D4_1M: 0, D4_3M: 1, D4_5M: 2, D4_10M: 3,
};
function prefixOf(t) { return PREFIX[t.gameCode] ?? (Math.abs(hashInt(t.gameCode)) % 10); }
function hashInt(s) { return crypto.createHash('sha256').update(String(s)).digest().readInt32BE(0); }

function intervalOf(t) { return Math.max(1000, Math.round(t.intervalM * 60000)); }
function issueOf(t, start) {
  const d = new Date(start);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const intervalMs = intervalOf(t);
  const idx = Math.floor((start - midnight) / intervalMs) + 1;
  return T.ymd(d) + '1000' + String(prefixOf(t)) + String(idx).padStart(4, '0');
}
function periodInfo(t, at = Date.now()) {
  const intervalMs = intervalOf(t);
  const start = Math.floor(at / intervalMs) * intervalMs;
  const end = start + intervalMs;
  return { start, end, intervalMs, issueNumber: issueOf(t, start) };
}
function periodStartOfIssue(t, issueNumber) {
  const s = String(issueNumber || '');
  const ymd = s.slice(0, 8);
  const y = +ymd.slice(0, 4), mo = +ymd.slice(4, 6), da = +ymd.slice(6, 8);
  if (!y || !mo || !da) return null;
  const idx = parseInt(s.slice(13), 10);
  if (!idx || idx <= 0) return null;
  const midnight = new Date(y, mo - 1, da).getTime();
  return midnight + (idx - 1) * intervalOf(t);
}
function recentPeriods(t, count, at = Date.now()) {
  const cur = periodInfo(t, at);
  const arr = [];
  for (let i = 0; i < count; i++) {
    const start = cur.start - i * cur.intervalMs;
    arr.push({ start, end: start + cur.intervalMs, issueNumber: issueOf(t, start) });
  }
  return arr;
}

// ---------- draws ----------
function bytesFor(key, n) {
  const out = []; let i = 0;
  while (out.length < n) {
    const b = crypto.createHash('sha256').update(key + ':' + i).digest();
    for (let k = 0; k < b.length && out.length < n; k++) out.push(b[k]);
    i++;
  }
  return out;
}
function drawFor(t, issueNumber) {
  const fam = t.family;
  if (fam === 'd5') {
    return bytesFor('d5:' + issueNumber, 5).map((x) => x % 10);
  }
  if (fam === 'k3' || fam === 'bingo18') {
    return bytesFor(fam + ':' + issueNumber, 3).map((x) => (x % 6) + 1);
  }
  if (fam === '4d') {
    return bytesFor('4d:' + issueNumber, 4).map((x) => x % 10);
  }
  return [bytesFor(fam + ':' + t.typeID + ':' + issueNumber, 1)[0] % 10];
}
function colorOf(d) {
  if (d === 0) return ['Red', 'Violet'];
  if (d === 5) return ['Green', 'Violet'];
  return d % 2 === 0 ? ['Red'] : ['Green'];
}
function colorStr(d) { return colorOf(d).map((c) => c.toLowerCase()).join(','); }

// ---------- payout tables ----------
function winGoPayout(sel, digit) {
  const s = String(sel);
  const parity = digit % 2 === 0 ? 'Even' : 'Odd';
  const size = digit >= 5 ? 'Big' : 'Small';
  if (/^\d$/.test(s)) return parseInt(s, 10) === digit ? 9 : 0;
  if (s === 'Big' || s === 'Small') return s === size ? 2 : 0;
  if (s === 'Odd' || s === 'Even') return s === parity ? 2 : 0;
  if (s === 'Violet') return (digit === 0 || digit === 5) ? 4.5 : 0;
  if (s === 'Red') return digit === 0 ? 1.5 : (digit % 2 === 0 ? 2 : 0);
  if (s === 'Green') return digit === 5 ? 1.5 : (digit % 2 === 1 ? 2 : 0);
  return 0;
}

// K3 / Bingo18
function k3Payout(sel, draw) {
  const s = String(sel);
  const sum = draw.reduce((a, b) => a + b, 0);
  const allSame = draw[0] === draw[1] && draw[1] === draw[2];
  if (/^\d+$/.test(s)) {
    if (s === '3' || s === '18') return sum === +s ? 207 : 0;
    return sum === +s ? 69 : 0;
  }
  if (/^\d+,\d+$/.test(s)) {
    const nums = s.split(',').map(Number).sort();
    const d = [...draw].sort();
    if (nums[0] === d[0] && nums[1] === d[1]) return 16; // any pair (loose)
    return 0;
  }
  if (/^\d,\d,\d$/.test(s)) {
    const nums = s.split(',').map(Number).sort();
    const d = [...draw].sort();
    return nums[0] === d[0] && nums[1] === d[1] && nums[2] === d[2] ? 36 : 0;
  }
  const low = s.toLowerCase();
  if (low === 'big' || low === 'small') return (low === 'big' ? sum >= 11 : sum <= 10) ? 2 : 0;
  if (low === 'odd' || low === 'even') return (low === 'odd' ? sum % 2 === 1 : sum % 2 === 0) ? 2 : 0;
  if (low === 'triple' || low === 'anytriple' || low === 'all') return allSame ? 36 : 0;
  if (low === 'notriple' || low === 'anytwo' || low === 'two') return !allSame ? 2 : 0;
  return 0;
}

// 5D
function d5Payout(sel, draw) {
  const s = String(sel);
  const sum = draw.reduce((a, b) => a + b, 0);
  if (/^\d$/.test(s)) {
    // exact number on any position? payout 9x if appears
    return draw.includes(+s) ? 9 : 0;
  }
  if (s === 'Big') return sum >= 23 ? 2 : 0;
  if (s === 'Small') return sum <= 22 ? 2 : 0;
  if (s === 'Odd') return sum % 2 === 1 ? 2 : 0;
  if (s === 'Even') return sum % 2 === 0 ? 2 : 0;
  return 0;
}

function bingo18Payout(bet, draw) {
  const group = String(bet.betType ?? bet.gameType ?? '');
  const sel = String(bet.selectType ?? bet.selection ?? '');
  const sum = draw.reduce((a, b) => a + b, 0);
  const SUMS = [207, 69, 36, 21, 15, 12, 9, 9, 9, 9, 12, 15, 21, 36, 69, 207];
  if (group === '1') {
    if (/[A-Za-z]/.test(sel)) {
      const s = sel.toLowerCase();
      if (s === 'small') return sum <= 9 ? 2 : 0;
      if (s === 'drawn' || s === 'and') return (sum === 10 || sum === 11) ? 3 : 0;
      if (s === 'big') return sum >= 12 ? 5 : 0;
      return 0;
    }
    const n = Number(sel);
    if (n >= 3 && n <= 18) return sum === n ? SUMS[n - 3] : 0;
    return 0;
  }
  if (group === '2') {
    const n = Number(sel[0]) || 0;
    const cnt = draw.filter((x) => x === n).length;
    if (bet.playId === 28 || bet.playId === undefined) return draw.includes(n) ? 2 : 0;
    if (bet.playId === 25) return cnt >= 2 ? 5 : 0;
    if (bet.playId === 26) return cnt === 3 ? 20 : 0;
    return draw.includes(n) ? 2 : 0;
  }
  if (group === '3') {
    const n = Number(sel[0]) || 0;
    return draw.filter((x) => x === n).length >= 2 ? 5 : 0;
  }
  if (group === '4') {
    const s = sel.replace(/,/g, '');
    if (s === '***' || s === '*') return (draw[0] === draw[1] && draw[1] === draw[2]) ? 5 : 0;
    return s === draw.join('') ? 20 : 0;
  }
  return 0;
}

function computeMultiplier(t, bet, draw) {
  const fam = t.family;
  if (fam === 'wingo' || fam === 'trx') return winGoPayout(bet.selection, draw[0]);
  if (fam === 'd5') return d5Payout(bet.selection, draw);
  if (fam === 'k3') return k3Payout(bet.selection, draw);
  if (fam === 'bingo18') return bingo18Payout(bet, draw);
  if (fam === '4d') return 0;
  return 0;
}

// ---------- settlement ----------
let settling = false;
async function settleOne(bet) {
  const t = findType(bet.typeId);
  if (!t) return;
  const start = bet.periodStart || periodStartOfIssue(t, bet.issueNumber);
  if (start === null) return;
  if (Date.now() < start + intervalOf(t)) return;
  const draw = drawFor(t, bet.issueNumber);
  const mult = computeMultiplier(t, bet, draw);
  const win = mult > 0 ? +(bet.amount * mult).toFixed(2) : 0;
  const state = mult > 0 ? 1 : 0;
  const resultNum = t.family === 'k3' || t.family === 'bingo18' ? draw.reduce((a, b) => a + b, 0) : draw.join('');
  const patch = {
    status: mult > 0 ? 'won' : 'lost', state, winAmount: win, realAmount: win, profitAmount: win,
    multiplier: mult, draw, result: resultNum, settledAt: T.nowStr(),
  };
  await DB.update('bets', { id: bet.id }, patch);
  if (win > 0) {
    const u = await DB.findOne('users', { userId: bet.userId });
    if (u) {
      const newAmount = +(Number(u.amount || 0) + win).toFixed(2);
      const totalWin = +(Number(u.totalWin || 0) + win).toFixed(2);
      await DB.update('users', { userId: u.userId }, { amount: newAmount, totalWin });
      await DB.insert('transactions', {
        id: crypto.randomBytes(6).toString('hex'), userId: u.userId, type: 'lottery_win', amount: win,
        balanceAfter: newAmount, remark: `${bet.gameCode} ${bet.issueNumber} win`, createdAt: T.nowStr(),
      });
    }
  }
}
async function settlePending() {
  if (settling || !DB) return;
  settling = true;
  try {
    const pending = await DB.find('bets', { status: 'pending' });
    for (const bet of pending) await settleOne(bet);
  } finally { settling = false; }
}

// ---------- result rows ----------
function resultRow(t, p) {
  const draw = drawFor(t, p.issueNumber);
  const endFmt = T.fmt(new Date(p.end));
  const startFmt = T.fmt(new Date(p.start));
  if (t.family === 'd5') {
    const sum = draw.reduce((a, b) => a + b, 0);
    return {
      issueNumber: p.issueNumber, number: draw.join(''), result: draw.join(','), numbers: draw,
      sum, premium: sum >= 23 ? 'Big' : 'Small', bigSmall: sum >= 23 ? 'Big' : 'Small',
      parity: sum % 2 === 0 ? 'Even' : 'Odd', serviceTime: endFmt, startTime: startFmt,
    };
  }
  if (t.family === 'k3' || t.family === 'bingo18') {
    const sum = draw.reduce((a, b) => a + b, 0);
    return {
      issueNumber: p.issueNumber, number: String(sum), result: draw.join(','), numbers: draw,
      sum, isBig: sum > 10, premium: sum > 10 ? 'Big' : 'Small', bigSmall: sum > 10 ? 'Big' : 'Small',
      parity: sum % 2 === 0 ? 'Even' : 'Odd', serviceTime: endFmt, startTime: startFmt,
    };
  }
  if (t.family === '4d') {
    return { issueNumber: p.issueNumber, number: draw.join(''), result: draw.join(','), numbers: draw, serviceTime: endFmt, startTime: startFmt };
  }
  return {
    issueNumber: p.issueNumber, number: String(draw[0]), color: colorOf(draw[0]).join(','),
    colour: colorStr(draw[0]), premium: draw[0] >= 5 ? 'Big' : 'Small',
    bigSmall: draw[0] >= 5 ? 'Big' : 'Small', parity: draw[0] % 2 === 0 ? 'Even' : 'Odd',
    sum: draw[0], serviceTime: endFmt, startTime: startFmt,
  };
}

// ---------- handlers ----------
function issueHandler(family) {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? b.typeID ?? c.query.typeId);
    const t = findType(typeId) || firstOf(family);
    if (!t) { const e = new Error("Invalid value for parameter 'TypeId'"); e.code = 7; throw e; }
    const p = periodInfo(t, Date.now());
    return {
      issueNumber: p.issueNumber,
      startTime: T.fmt(new Date(p.start)),
      endTime: T.fmt(new Date(p.end)),
      serviceTime: T.fmt(new Date()),
      intervalM: t.intervalM,
    };
  };
}

function paginatedList(list, body = {}, defaultSize = 10) {
  const pageNo = Math.max(1, parseInt(body.pageNo || 1, 10) || 1);
  const pageSize = Math.max(1, parseInt(body.pageSize || defaultSize, 10) || defaultSize);
  const totalCount = list.length;
  const totalPage = Math.max(1, Math.ceil(totalCount / pageSize));
  return { list: list.slice((pageNo - 1) * pageSize, pageNo * pageSize), pageNo, pageSize, totalCount, totalPage };
}

function blockIdFor(t, draw, start) {
  return crypto.createHash('sha256').update(`${t.gameCode}:${issueOf(t, start)}:${draw.join('')}`).digest('hex');
}

function trxIssueHandler() {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? b.typeID ?? c.query.typeId);
    const t = findType(typeId) || firstOf('trx');
    if (!t) { const e = new Error("Invalid value for parameter 'TypeId'"); e.code = 7; throw e; }
    const p = periodInfo(t, Date.now());
    const prevStart = p.start - p.intervalMs;
    const prevDraw = drawFor(t, issueOf(t, prevStart));
    const predraw = {
      issueNumber: p.issueNumber, startTime: T.fmt(new Date(p.start)), endTime: T.fmt(new Date(p.end)),
      serviceTime: T.fmt(new Date()), intervalM: t.intervalM,
    };
    const settled = {
      issueNumber: issueOf(t, prevStart), number: String(prevDraw[0]), blockID: blockIdFor(t, prevDraw, prevStart),
      blockTime: T.fmt(new Date(prevStart)), colour: colorStr(prevDraw[0]), color: colorOf(prevDraw[0]).join(','),
      premium: prevDraw[0] >= 5 ? 'Big' : 'Small', parity: prevDraw[0] % 2 === 0 ? 'Even' : 'Odd',
    };
    return { ...predraw, predraw, settled };
  };
}

function trxRecentResultsHandler(defaultSize = 10) {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf('trx');
    const nowFmt = T.fmt(new Date());
    if (!t) return { date: { serviceTime: nowFmt }, gameslist: [], list: [], pageNo: 1, pageSize: defaultSize, totalCount: 0, totalPage: 1 };
    const rows = recentPeriods(t, 200).map((p) => {
      const r = resultRow(t, p);
      return { ...r, blockID: blockIdFor(t, drawFor(t, p.issueNumber), p.start), blockTime: r.serviceTime };
    });
    const pgd = paginatedList(rows, b, defaultSize);
    const date = { serviceTime: nowFmt, date: nowFmt.slice(0, 10) };
    return { ...pgd, gameslist: pgd.list, date, data: { date, gameslist: pgd.list } };
  };
}

function recentResultsHandler(family, defaultSize = 10) {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf(family);
    if (!t) return { list: [], pageNo: 1, pageSize: defaultSize, totalCount: 0, totalPage: 1 };
    const all = recentPeriods(t, 200).map((p) => resultRow(t, p));
    return paginatedList(all, b, defaultSize);
  };
}

function lotteryResultHandler(family) {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf(family);
    const p = periodInfo(t, Date.now());
    const prev = { start: p.start - p.intervalMs, end: p.start, issueNumber: issueOf(t, p.start - p.intervalMs) };
    return resultRow(t, prev);
  };
}

function lastFiveHandler() {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf('wingo');
    const p = periodInfo(t, Date.now());
    const nums = [];
    for (let i = 1; i <= 5; i++) {
      const start = p.start - i * p.intervalMs;
      nums.push(drawFor(t, issueOf(t, start))[0]);
    }
    return { number: nums.join(',') };
  };
}

// odds tables — pages read OddsList[i].playRate || playRate_Original
function oddsHandler(family) {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf(family);
    if (family === 'd5') {
      return [
        { playID: 1, playType: 1, playTypeName: 'Number 0-9', playBet: '0-9', playResult: '0-9', playRate: 9, playRate_Original: 9 },
        { playID: 2, playType: 2, playTypeName: 'Big', playBet: 'H', playResult: 'H', playRate: 2, playRate_Original: 2 },
        { playID: 3, playType: 2, playTypeName: 'Small', playBet: 'L', playResult: 'L', playRate: 2, playRate_Original: 2 },
        { playID: 4, playType: 3, playTypeName: 'Odd', playBet: 'O', playResult: 'O', playRate: 2, playRate_Original: 2 },
        { playID: 5, playType: 3, playTypeName: 'Even', playBet: 'E', playResult: 'E', playRate: 2, playRate_Original: 2 },
      ];
    }
    if (family === 'k3') {
      const sums = [207, 69, 36, 21, 15, 12, 9, 9, 9, 9, 12, 15, 21, 36, 69, 207];
      const arr = sums.map((r, i) => ({ playID: i + 1, playType: 1, playBet: String(i + 3), playResult: String(i + 3), playRate: r, playRate_Original: r }));
      // 16 Big, 17 Small, 18 Odd, 19 Even, 20 two-same, 21 three-same
      const extra = [[16, 2], [17, 2], [18, 2], [19, 2], [20, 3], [21, 6], [22, 8], [23, 15], [24, 36]];
      for (const [id, rate] of extra) arr.push({ playID: id + 1, playType: 2, playBet: String(id), playResult: String(id), playRate: rate, playRate_Original: rate });
      return arr;
    }
    if (family === 'bingo18') {
      const arr = [];
      for (let i = 0; i < 16; i++) arr.push({ playID: i + 1, playType: 1, playBet: String(i + 3), playResult: String(i + 3), playRate: [207, 69, 36, 21, 15, 12, 9, 9, 9, 9, 12, 15, 21, 36, 69, 207][i], playRate_Original: [207, 69, 36, 21, 15, 12, 9, 9, 9, 9, 12, 15, 21, 36, 69, 207][i] });
      for (const [i, r] of [[16, 2], [17, 2], [18, 2], [19, 2], [20, 3], [21, 6], [22, 8], [23, 15], [24, 36]]) arr.push({ playID: i + 1, playType: 2, playBet: String(i), playResult: String(i), playRate: r, playRate_Original: r });
      return arr;
    }
    if (family === '4d') {
      const arr = [];
      for (let i = 0; i < 10; i++) arr.push({ playID: i + 1, playType: 1, playBet: String(i), playResult: String(i), playRate: 9, playRate_Original: 9 });
      return arr;
    }
    // wingo / trx fallback
    return [
      { playID: 1, playType: 1, playBet: '0-9', playResult: '0-9', playRate: 9, playRate_Original: 9 },
      { playID: 2, playType: 2, playBet: 'H', playResult: 'H', playRate: 2, playRate_Original: 2 },
      { playID: 3, playType: 2, playBet: 'L', playResult: 'L', playRate: 2, playRate_Original: 2 },
      { playID: 4, playType: 3, playBet: 'O', playResult: 'O', playRate: 2, playRate_Original: 2 },
      { playID: 5, playType: 3, playBet: 'E', playResult: 'E', playRate: 2, playRate_Original: 2 },
    ];
  };
}

// Map selectType codes (WinGo style) to canonical selection names
function mapWingoSelect(selectType) {
  const n = Number(selectType);
  if (n === 10) return 'Red';
  if (n === 11) return 'Green';
  if (n === 12) return 'Violet';
  if (n === 13) return 'Big';
  if (n === 14) return 'Small';
  if (n >= 0 && n <= 9) return String(n);
  if (typeof selectType === 'string') {
    const s = selectType;
    if (/^(red|green|violet|big|small)$/i.test(s)) return s[0].toUpperCase() + s.slice(1).toLowerCase();
    if (/^\d$/.test(s)) return s;
  }
  return String(selectType ?? '');
}
function recordSelectType(sel) {
  const s = String(sel).toLowerCase();
  return s; // red/green/violet/big/small/odd/even/0..9
}

// Normalize whatever payload shape frontend sends into [{selection, amount, betCount, gameType}]
function normalizePicks(b, t) {
  const picks = [];
  if (b.issuenumber !== undefined || b.selectType !== undefined || b.betCount !== undefined) {
    // WinGo style single bet
    const perBet = Number(b.amount ?? b.betAmount ?? 0);
    const count = Number(b.betCount ?? 1);
    const gt = Number(b.gameType ?? 0);
    const st = b.selectType;
    let sel;
    if (gt === 0 || gt === '0') {
      const map = { 10: 'Red', 11: 'Green', 12: 'Violet', red: 'Red', green: 'Green', violet: 'Violet' };
      sel = map[st] ?? map[String(st).toLowerCase()] ?? mapWingoSelect(st);
      if (!/^(Red|Green|Violet)$/.test(sel)) sel = mapWingoSelect(st);
    } else if (gt === 2 || gt === '2') {
      const map = { 13: 'Big', 14: 'Small', big: 'Big', small: 'Small' };
      sel = map[st] ?? map[String(st).toLowerCase()] ?? mapWingoSelect(st);
    } else {
      sel = mapWingoSelect(st);
    }
    picks.push({ selection: sel, amount: +(perBet * count).toFixed(2), perBet, betCount: count, gameType: gt, selectType: recordSelectType(sel), playId: b.playId, figure: b.figure });
    return picks;
  }
  // generic single bet
  const amount = Number(b.betAmount ?? b.amount ?? b.money ?? 0);
  const sel = b.betType ?? b.betNumber ?? b.betPick ?? b.betContent ?? b.betChoose ?? b.betSelect ?? b.selectType ?? b.option ?? b.number ?? b.value ?? '';
  if (amount > 0 && sel !== '') {
    picks.push({ selection: mapWingoSelect(sel), amount, perBet: amount, betCount: 1, gameType: Number(b.gameType ?? 0), selectType: recordSelectType(sel), playId: b.playId, figure: b.figure });
    return picks;
  }
  // array-based payload
  const list = b.bettingData || b.betList || b.bets || b.gameBetList || b.betData || b.betRecordRequests;
  if (Array.isArray(list)) {
    for (const item of list) {
      const amt = Number(item.betAmount ?? item.amount ?? item.money ?? 0);
      const sel = item.betType ?? item.betNumber ?? item.betPick ?? item.selected ?? item.betContent ?? item.value ?? item.betSelect ?? item.selectType ?? '';
      const cnt = Number(item.betCount ?? item.count ?? 1);
      picks.push({ selection: mapWingoSelect(sel), amount: +(amt * (item.betCount ? cnt : 1)).toFixed(2), perBet: amt, betCount: cnt, gameType: 0, selectType: recordSelectType(sel) });
    }
  }
  return picks;
}

function betHandler(family) {
  return async (c) => {
    if (!c.user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    await settlePending();
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? b.typeid ?? c.query.typeId);
    const gameCode = String(b.gameCode || '');
    const byCode = gameCode ? Object.values(types).find((x) => x.gameCode === gameCode) : null;
    const t = byCode || (typeId ? findType(typeId) : null) || Object.values(types).find((x) => x.family === family);
    if (!t) { const e = new Error('Invalid game'); e.code = 1; e.msgCode = 1001; throw e; }
    let issueNumber = String(b.issueNumber || b.issuenumber || b.issueNo || '');
    const p = periodInfo(t, Date.now());
    if (!issueNumber) issueNumber = p.issueNumber;
    let picks;
    const betContentRaw = String(b.betContent || '');
    const arMatch = /^(Num|Color|BigSmall)_(.+)$/i.exec(betContentRaw);
    if (arMatch) {
      const prefixRaw = arMatch[1];
      const valRaw = arMatch[2].trim();
      const prefix = prefixRaw.toLowerCase();
      let selection = valRaw;
      if (prefix === 'num') selection = String(valRaw).replace(/\D/g, '') || valRaw;
      else selection = valRaw.charAt(0).toUpperCase() + valRaw.slice(1).toLowerCase();
      const unit = Number(b.amount ?? 0);
      const mult = Math.max(1, parseInt(b.betMultiple ?? 1, 10) || 1);
      picks = [{
        selection, amount: +(unit * mult).toFixed(2), perBet: unit, betCount: mult,
        gameType: prefix === 'num' ? 1 : (prefix === 'bigsmall' ? 2 : 0),
        selectType: String(selection).toLowerCase(), playId: b.playId, figure: b.figure,
        betContent: betContentRaw,
        playType: prefix === 'num' ? 'Num' : (prefix === 'color' ? 'Color' : 'BigSmall'),
      }];
    } else {
      picks = normalizePicks(b, t);
    }
    if (!picks.length) { const e = new Error('Please select a bet'); e.code = 1; e.msgCode = 1002; throw e; }
    let total = 0;
    for (const pick of picks) {
      if (!(pick.amount > 0)) { const e = new Error('Invalid bet amount'); e.code = 1; e.msgCode = 1003; throw e; }
      total += pick.amount;
    }
    total = +total.toFixed(2);
    const u = await DB.findOne('users', { userId: c.user.userId });
    if (!u) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    if (Number(u.amount) < total) { const e = new Error('Insufficient balance'); e.code = 1; e.msgCode = 1004; throw e; }
    const now = Date.now();
    const target = periodStartOfIssue(t, issueNumber);
    const cur = p.start;
    // allow only the current or next period
    if (target === null || now >= target + intervalOf(t) - 500 || target < cur) {
      const e = new Error('Betting has closed'); e.code = 1; e.msgCode = 1005; throw e;
    }
    const newAmount = +(Number(u.amount) - total).toFixed(2);
    await DB.update('users', { userId: u.userId }, { amount: newAmount });
    const orderNo = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
    for (const pick of picks) {
      await DB.insert('bets', {
        id: crypto.randomBytes(8).toString('hex'),
        orderNo, userId: u.userId, gameCode: t.gameCode, family: t.family, typeId: t.typeID,
        issueNumber, periodStart: target, betType: pick.gameType, selectType: pick.selectType,
        playId: pick.playId, figure: pick.figure,
        selection: pick.selection, amount: pick.amount, perBet: pick.perBet, betCount: pick.betCount,
        betMultiple: pick.betCount || 1, betContent: pick.betContent || `${t.gameCode}_${pick.selection}`,
        playType: pick.playType || '', number: pick.playType ? undefined : undefined,
        multiplier: 0, status: 'pending', state: 2, winAmount: 0, profitAmount: 0, realAmount: 0, fee: 0,
        createdAt: T.nowStr(), addTime: T.nowStr(), createTime: T.nowStr(), betTime: T.nowStr(),
      });
    }
    await DB.insert('transactions', {
      id: crypto.randomBytes(6).toString('hex'), userId: u.userId, type: 'lottery_bet', amount: -total,
      balanceAfter: newAmount, remark: `${t.gameCode} ${issueNumber} bet`, createdAt: T.nowStr(),
    });
    return { orderNo, issueNumber, balance: newAmount.toFixed(2), amount: newAmount.toFixed(2), msgCode: 0 };
  };
}

function myBetsHandler() {
  return async (c) => {
    await settlePending();
    if (!c.user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? 0);
    const q = { userId: c.user.userId };
    if (typeId) q.typeId = typeId;
    const arr = await DB.find('bets', q, { sort: { createdAt: -1 } });
    const t = typeId ? findType(typeId) : null;
    const list = arr.map((x) => {
      const ty = t || findType(x.typeId);
      return {
        id: x.id, orderNo: x.orderNo, orderNumber: x.orderNo, gameCode: x.gameCode, typeId: x.typeId,
        issueNumber: x.issueNumber, addTime: x.createdAt, createTime: x.createdAt,
        selectType: x.selectType ?? String(x.selection).toLowerCase(),
        betPick: x.selection, selection: x.selection,
        amount: x.amount, betAmount: x.amount, betCount: x.betCount ?? 1,
        fee: x.fee ?? 0, realAmount: x.realAmount ?? x.winAmount ?? 0,
        profitAmount: x.profitAmount || x.winAmount || 0, winAmount: x.winAmount || 0,
        number: x.draw ? (x.family === 'k3' || x.family === 'bingo18' ? String(x.draw.reduce((a, b) => a + b, 0)) : x.draw.join('')) : null,
        state: x.state === undefined ? (x.status === 'won' ? 1 : x.status === 'lost' ? 0 : 2) : x.state,
        typeName: ty ? ty.typeName : '',
        winTime: x.settledAt || '', createdAt: x.createdAt,
      };
    });
    return paginatedList(list, b, 20);
  };
}

function lotteryResultByIssueHandler(family) {
  return async (c) => {
    await settlePending();
    const b = c.body || {};
    const issues = Array.isArray(b.issueNumber) ? b.issueNumber : (b.issueNumber ? [b.issueNumber] : []);
    if (!issues.length) return [];
    const u = c.user;
    if (!u) return [];
    const out = [];
    for (const issue of issues) {
      const bets = await DB.find('bets', { userId: u.userId, issueNumber: String(issue) });
      for (const bet of bets) {
        if (bet.status === 'pending') continue;
        const t = findType(bet.typeId);
        const draw = bet.draw || drawFor(t, bet.issueNumber);
        const numStr = t.family === 'k3' || t.family === 'bingo18' ? String(draw.reduce((a, b) => a + b, 0)) : draw.join('');
        out.push({
          state: bet.status === 'won' ? 1 : 0,
          number: numStr,
          colour: t.family === 'wingo' || t.family === 'trx' ? colorStr(draw[0]) : '',
          winAmount: bet.winAmount || 0,
          typeName: t ? t.typeName : '',
          issueNumber: bet.issueNumber,
          selectType: bet.selectType || '',
        });
      }
    }
    return out;
  };
}

function statsHandler() {
  return async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId ?? b.TypeId ?? c.query.typeId);
    const t = findType(typeId) || firstOf('wingo');
    // recent 100 drawn numbers
    const p = periodInfo(t, Date.now());
    const nums = [];
    for (let i = 1; i <= 100; i++) {
      const start = p.start - i * p.intervalMs;
      nums.push(drawFor(t, issueOf(t, start))[0]);
    }
    const freq = new Array(10).fill(0);
    for (const n of nums) freq[n]++;
    const miss = (pred) => { let m = 0; for (const n of nums) { if (pred(n)) return m; m++; } return m; };
    const maxRun = (pred) => { let best = 0, cur = 0; for (const n of nums) { if (pred(n)) { cur++; if (cur > best) best = cur; } else cur = 0; } return best; };
    // rows: [0] digit frequency, then rows keyed by type (4/2/1/3)
    return [
      { type: 5, number_1: freq[0], number_2: freq[1], number_3: freq[2], number_4: freq[3], number_5: freq[4], number_6: freq[5], number_7: freq[6], number_8: freq[7], number_9: freq[8], number_10: freq[9] },
      { type: 4, number_1: miss((n) => n >= 5), number_2: miss((n) => n < 5) },
      { type: 3, number_1: maxRun((n) => n >= 5), number_2: maxRun((n) => n < 5) },
      { type: 2, number_1: miss((n) => n === 0 || n === 5), number_2: miss((n) => n % 2 === 0 && n !== 0), number_3: miss((n) => n % 2 === 1 && n !== 5) },
      { type: 1, number_1: freq[0], number_2: freq[1], number_3: freq[2], number_4: freq[3], number_5: freq[4], number_6: freq[5], number_7: freq[6], number_8: freq[7], number_9: freq[8], number_10: freq[9] },
    ];
  };
}

// ---------- Bingo18 / 4D helpers ----------
function bingo18OddsItems() {
  const SUMS = [207, 69, 36, 21, 15, 12, 9, 9, 9, 9, 12, 15, 21, 36, 69, 207];
  const arr = [];
  for (let i = 0; i < 16; i++) arr.push({ groupId: 1, betType: String(i + 3), odds: SUMS[i], playId: i + 1 });
  arr.push({ groupId: 1, betType: 'Small', odds: 2, playId: 17 });
  arr.push({ groupId: 1, betType: 'Drawn', odds: 3, playId: 18 });
  arr.push({ groupId: 1, betType: 'Big', odds: 5, playId: 19 });
  arr.push({ groupId: 2, betType: '1', odds: 2, playId: 28 });
  arr.push({ groupId: 2, betType: '2', odds: 5, playId: 25 });
  arr.push({ groupId: 2, betType: '3', odds: 20, playId: 26 });
  arr.push({ groupId: 3, betType: '2', odds: 5, playId: 27 });
  arr.push({ groupId: 4, betType: '1', odds: 20, playId: 24 });
  arr.push({ groupId: 4, betType: '2', odds: 5, playId: 29 });
  return arr;
}

function bingo18View(t, p) {
  const draw = drawFor(t, p.issueNumber);
  const sum = draw.reduce((a, b) => a + b, 0);
  return {
    issueNumber: p.issueNumber, issueNo: p.issueNumber, result: draw.join(''),
    resultSum: sum, number: String(sum), sum, numbers: draw,
    premium: sum >= 12 ? 'Big' : (sum <= 9 ? 'Small' : 'Drawn'),
    startTime: T.fmt(new Date(p.start)), serviceTime: T.fmt(new Date(p.end)),
  };
}

const D4_TYPES = [90, 91, 92, 93, 94, 95, 96, 97, 98, 99];
function fourDDigits(tag, issue) {
  return bytesFor('4d:' + tag + ':' + issue, 4).map((x) => x % 10).join('');
}
function fourDResultFields(issue) {
  const first = fourDDigits('first', issue);
  const second = fourDDigits('second', issue);
  const third = fourDDigits('third', issue);
  const special = Array.from({ length: 10 }, (_, i) => fourDDigits('sp' + i, issue)).join(',');
  const cons = Array.from({ length: 10 }, (_, i) => fourDDigits('co' + i, issue)).join(',');
  return {
    firstPrize: first, secondPrize: second, thirdPrize: third,
    specialPrize: special, consolationPrize: cons,
    openDate: '',
  };
}
function fourDIssueFor(type, dateStr, idxOffset = 0) {
  const d = String(dateStr || '').slice(0, 10).split('-');
  const y = +d[0] || new Date().getFullYear(), mo = +d[1] || (new Date().getMonth() + 1), da = +d[2] || new Date().getDate();
  const t = findType(19) || firstOf('4d');
  const dayStart = new Date(y, mo - 1, da).getTime();
  const intervalMs = 86400000;
  const start = dayStart + idxOffset * intervalMs;
  const idx = Math.floor((start - dayStart) / intervalMs) + 1;
  const prefix = String(type).slice(-2);
  return T.ymd(new Date(start)) + '1000' + prefix + String(idx).padStart(4, '0');
}
function fourDResultItem(type, issue, startMs) {
  const f = fourDResultFields(issue);
  const open = new Date(startMs || Date.now());
  return {
    issueNumber: issue, type, typeImg: '/icon-192x192.png',
    openDate: T.fmt(open).slice(0, 10),
    ...f,
  };
}
function fourDOddsList() {
  const out = [];
  for (let playTypeId = 1; playTypeId <= 5; playTypeId++) {
    const items = [];
    const odds = 9 + playTypeId;
    const mk = (playId) => ({
      playId, odds, oddsDefault: odds, odds24: 24, odds12: 12, odds6: 6, odds4: 4,
      oddsDefault24: 24, oddsDefault12: 12, oddsDefault6: 6, oddsDefault4: 4,
    });
    for (let k = 1; k <= 7; k++) {
      items.push(mk('1_' + k));
      items.push(mk('2_' + k));
    }
    for (let k = 1; k <= 7; k++) items.push(mk(String(k)));
    out.push({ playTypeId, playTypeTitle: 'Play ' + playTypeId, items });
  }
  return out;
}

// ---------- generic same-origin saas lottery feeds ----------
function typeByCode(code) { return Object.values(types).find((x) => x.gameCode === String(code || '')) || null; }
function videoWinGoRates() {
  const rates = [];
  for (let d = 0; d <= 9; d++) rates.push({ playType: 'Num', playBet: String(d), playRate: 9.7, playRate_Original: 9.7 });
  rates.push({ playType: 'Color', playBet: 'green', playRate: 2, playRate_Original: 2 });
  rates.push({ playType: 'Color', playBet: 'violet', playRate: 4.5, playRate_Original: 4.5 });
  rates.push({ playType: 'Color', playBet: 'red', playRate: 2, playRate_Original: 2 });
  rates.push({ playType: 'BigSmall', playBet: 'big', playRate: 2, playRate_Original: 2 });
  rates.push({ playType: 'BigSmall', playBet: 'small', playRate: 2, playRate_Original: 2 });
  return rates;
}
function gameInfoFor(gameCode) {
  const code = String(gameCode || '');
  const t = typeByCode(code);
  const base = { gameCode: code, state: 1, betScopes: [1, 10, 100, 1000], betMultiples: [1, 5, 10, 20, 50, 100], webSocketUrl: '' };
  if (/^VideoWinGo/i.test(code) || !t || t.family === 'wingo' || t.family === 'trx') {
    return { ...base, rates: videoWinGoRates(), typeId: t ? t.typeID : 40, intervalM: t ? t.intervalM : 1 };
  }
  return { ...base, rates: [], typeId: t.typeID, intervalM: t.intervalM };
}
function periodObj(t, start) {
  return { issueNumber: issueOf(t, start), startTime: T.fmt(new Date(start)), endTime: T.fmt(new Date(start + intervalOf(t))) };
}
function currentIssueJson(gameCode) {
  const t = typeByCode(gameCode);
  if (!t) return null;
  const p = periodInfo(t, Date.now());
  return {
    gameCode: t.gameCode, intervalMinute: t.intervalM, state: 1,
    previous: periodObj(t, p.start - p.intervalMs),
    current: periodObj(t, p.start),
    next: periodObj(t, p.start + p.intervalMs),
  };
}
function historyFor(gameCode, body = {}) {
  const t = typeByCode(gameCode);
  if (!t) return null;
  const pageNo = Math.max(1, parseInt(body.pageNo || 1, 10) || 1);
  const pageSize = Math.max(1, parseInt(body.pageSize || 10, 10) || 10);
  const p = periodInfo(t, Date.now());
  const all = [];
  for (let i = 0; i < 120; i++) {
    const st = p.start - (i + 1) * p.intervalMs;
    const iss = issueOf(t, st);
    const row = resultRow(t, { issueNumber: iss, start: st, end: st + p.intervalMs });
    const d = drawFor(t, iss);
    all.push({
      ...row, gameCode: t.gameCode, issueNo: iss, premium: String(d[0]),
      colour: colorStr(d[0]), color: colorOf(d[0]).join(','), numbers: d,
      intervalM: t.intervalM, intervalSeconds: Math.round(intervalOf(t) / 1000),
      endTime: T.fmt(new Date(st + p.intervalMs)), serviceTime: T.fmt(new Date(st + p.intervalMs)),
    });
  }
  const totalCount = all.length;
  const totalPage = Math.max(1, Math.ceil(totalCount / pageSize));
  return { list: all.slice((pageNo - 1) * pageSize, pageNo * pageSize), pageNo, pageSize, totalCount, totalPage, statistics: {} };
}
async function winLossFor(userId, issueNumber) {
  await settlePending();
  const issue = String(issueNumber || '');
  const bets = await DB.find('bets', { userId, issueNumber: issue });
  if (!bets.length) return { status: false, winAmount: 0, issueNumber: issue };
  if (bets.some((x) => x.status === 'pending')) return { status: null, winAmount: 0, issueNumber: issue };
  let win = 0; let any = false;
  for (const b of bets) {
    if (b.status === 'won') { any = true; win += Number(b.winAmount || 0); }
  }
  return { status: any, winAmount: +win.toFixed(2), issueNumber: issue };
}
async function recordPageFor(c, gameCode) {
  if (!c.user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
  await settlePending();
  const b = c.body || {};
  const t = typeByCode(gameCode);
  const q = { userId: c.user.userId };
  if (t) q.gameCode = t.gameCode;
  const rows = await DB.find('bets', q);
  rows.sort((a, z) => String(z.createdAt || z.id).localeCompare(String(a.createdAt || a.id)) || String(z.orderNo).localeCompare(String(a.orderNo)));
  const list = rows.map((x) => {
    const ty = typeByCode(x.gameCode) || t;
    const draw = x.draw || (ty ? drawFor(ty, x.issueNumber) : []);
    const num = x.family === 'k3' || x.family === 'bingo18' ? String(draw.reduce((a, b) => a + b, 0)) : draw.join('');
    const state = x.status === 'won' ? 1 : (x.status === 'lost' ? 0 : 2);
    const amount = Number(x.amount || 0);
    const win = Number(x.winAmount || 0);
    const betContent = x.betContent || `${x.playType || 'Num'}_${x.selection}`;
    return {
      id: x.id, orderNo: x.orderNo, orderNumber: x.orderNo, gameCode: x.gameCode,
      typeId: x.typeId, issueNumber: x.issueNumber, issueNo: x.issueNumber,
      betContent, playType: x.playType || '', selectType: x.selectType || '',
      betTime: x.betTime || x.createdAt, createTime: x.createTime || x.createdAt,
      amount, realAmount: amount, fee: x.fee || 0, betMultiple: x.betMultiple || x.betCount || 1,
      betCount: x.betCount || 1, state, winAmount: win,
      winLoseAmount: state === 1 ? win : (state === 0 ? -amount : 0),
      number: num, result: num, typeName: ty ? ty.typeName : '',
    };
  });
  return paginatedList(list, b, 10);
}

function register(H) {
  H.GetGameIssue = issueHandler('wingo');
  H.GetTRXGameIssue = trxIssueHandler();
  H.GetGame5DIssue = issueHandler('d5');
  H.GetGameK3Issue = issueHandler('k3');
  H.GetGameBingo18Issue = issueHandler('bingo18');
  H.GetGame4DIssue = issueHandler('4d');

  H.GetNoaverageEmerdList = recentResultsHandler('wingo');
  H.GetEmerdList = statsHandler();
  H.GetMyEmerdList = myBetsHandler();
  H.GetWinTheLotteryResult = lotteryResultByIssueHandler('wingo');
  H.GetLastFiveIssueNumberResult = lastFiveHandler();

  H.GetTRXNoaverageEmerdList = trxRecentResultsHandler();
  H.GetTRXEmerdList = statsHandler();
  H.GetTRXMyEmerdList = myBetsHandler();
  H.GetTrxWinTheLotteryResult = lotteryResultByIssueHandler('trx');

  H.GetK3NoaverageEmerdList = recentResultsHandler('k3');
  H.GetMyK3EmerdList = myBetsHandler();
  H.GetK3TheLotteryResult = lotteryResultByIssueHandler('k3');
  H.GetK3OneEmerd = lotteryResultHandler('k3');

  H.GetNoaverage5DEmerdList = recentResultsHandler('d5');
  H.Get5DEmerdList = recentResultsHandler('d5');
  H.GetMy5DEmerdList = myBetsHandler();
  H.GetD5TheLotteryResult = lotteryResultByIssueHandler('d5');
  H.Get5DOneEmerd = lotteryResultHandler('d5');

  H.GetBingo18LastGameResult = lotteryResultHandler('bingo18');
  H.GetBingo18Last50Result = recentResultsHandler('bingo18', 50);
  H.GetMyBingo18EmerdList = myBetsHandler();
  H.Get4DGameResult = lotteryResultHandler('4d');

  H.Get5DOddsList = oddsHandler('d5');
  H.GetK3OddsList = oddsHandler('k3');
  H.GetBingo18OddsList = oddsHandler('bingo18');
  H.Get4DOddsList = oddsHandler('4d');

  H.GameBetting = betHandler('wingo');
  H.GameTRXBetting = betHandler('trx');
  H.VideoWinGoBet = betHandler('wingo');
  H.VideoWinGoBatchBet = betHandler('wingo');
  H.TRXBetting = betHandler('trx');
  H.Game5DBetting = betHandler('d5');
  H.K3GameBetting = betHandler('k3');
  H.Bingo18Betting = betHandler('bingo18');
  H.D4GameBetting = betHandler('4d');

  H.GetRuleByTypeId = async () => fx.load('GetRuleByTypeId') || {};
  for (const n of ['GetK3RuleByTypeId', 'Get5DRuleByTypeId', 'GetTRXRuleByTypeId', 'Get4DRuleByTypeId', 'GetBingo18RuleByTypeId']) H[n] = H.GetRuleByTypeId;
  H.GetTrxWinTheLotteryResult = lotteryResultByIssueHandler('trx');
  const typeView = (fam) => Object.values(types).filter((t) => t.family === fam).map((t) => ({
    typeID: t.typeID, typeName: t.typeName, intervalM: t.intervalM, gameCode: t.gameCode,
    scope: t.scope, betMultiple: t.betMultiple, sort: t.sort, saasGameId: t.saasGameId,
    scopeList: t.scopeList, multipleList: t.multipleList,
  }));
  H.GetBingo18TypeList = async () => { const f = fx.load('GetBingo18TypeList'); return Array.isArray(f) && f.length ? f : typeView('bingo18'); };
  H.Get4DTypeList = async () => { const f = fx.load('Get4DTypeList'); return Array.isArray(f) && f.length ? f : typeView('4d'); };
  H.GetBingo18BetAmount = async () => ({ list: [] });
  H.GetMyBingo18HistoryBetting = myBetsHandler();
  H.GetMy4DHistoryBetting = myBetsHandler();
  H.Get4DGameResultByType = lotteryResultHandler('4d');

  // ----- Bingo18 shapes -----
  const bingoConfig = async () => ({ betAmount: [100, 1000, 200, 5000, 10000], betMultiplier: [1, 5, 10, 20, 50, 100] });
  H.GetBingo18GameConfig = bingoConfig;
  H.GetBinguoGameConfig = bingoConfig;
  H.GetBingo18OddsList = async () => bingo18OddsItems();
  H.GetBingo18LastGameResult = async (c) => {
    const b = c.body || {};
    const t = findType(Number(b.typeId ?? b.TypeId ?? c.query.typeId)) || firstOf('bingo18');
    const p = periodInfo(t, Date.now());
    const prev = { start: p.start - p.intervalMs, end: p.start, issueNumber: issueOf(t, p.start - p.intervalMs) };
    return bingo18View(t, prev);
  };
  H.GetBingo18Last50Result = async (c) => {
    const b = c.body || {};
    const t = findType(Number(b.typeId ?? b.TypeId ?? c.query.typeId)) || firstOf('bingo18');
    const p = periodInfo(t, Date.now());
    const arr = [];
    for (let i = 1; i <= 50; i++) {
      const start = p.start - i * p.intervalMs;
      arr.push(bingo18View(t, { start, end: start + p.intervalMs, issueNumber: issueOf(t, start) }));
    }
    return arr;
  };
  H.GetBingo18BetAmount = async (c) => {
    const b = c.body || {};
    const issue = String(b.issueNumber || b.issueNo || '');
    if (!issue) return [];
    const bets = await DB.find('bets', { issueNumber: issue });
    const map = new Map();
    for (const x of bets) {
      if (x.family !== 'bingo18' && x.gameCode && !/Bingo18/i.test(x.gameCode)) continue;
      const st = x.selectType ?? x.selection ?? '';
      const key = String(x.playId) + '|' + String(st);
      const cur = map.get(key) || { playId: Number(x.playId) || 0, selectType: String(st), amount: 0 };
      cur.amount = +(cur.amount + Number(x.amount || 0)).toFixed(2);
      map.set(key, cur);
    }
    return [...map.values()];
  };

  // ----- 4D shapes -----
  H.Get4DGameConfig = async () => ({
    betMultiplier: [1, 5, 10, 20, 50, 100],
    betAmount: [10, 50, 100, 500, 1000, 5000],
    betType: [1, 2, 3, 4, 5, 6, 7],
    gameType: [1, 2, 3, 4, 5],
  });
  H.GetGame4DIssue = async () => {
    const now = new Date();
    const data = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
      const date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const games = D4_TYPES.map((type) => ({
        type, issueNumber: fourDIssueFor(type, date, d), typeImg: '/icon-192x192.png',
        closeTime: `${date} 23:59:00`, startTime: `${date} 00:00:00`,
      }));
      data.push({ date, games });
    }
    return data;
  };
  H.Get4DOddsList = async () => fourDOddsList();
  H.GetGameTypeList = async () => D4_TYPES.map((typeId) => ({
    typeId, typeName: '4D ' + typeId,
    typeImg: '/icon-192x192.png',
  }));
  H.Get4DGameResult = async () => {
    const now = new Date();
    const out = [];
    for (let i = 0; i < D4_TYPES.length; i++) {
      const type = D4_TYPES[i];
      const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - Math.floor(i / 2));
      const date = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      const issue = fourDIssueFor(type, date, 0);
      out.push(fourDResultItem(type, issue, dt.getTime()));
    }
    return out;
  };
  H.Get4DGameResultByType = async (c) => {
    const b = c.body || {};
    const type = Number(b.type ?? b.typeId ?? 93);
    const date = String(b.date || '').slice(0, 10) || T.fmt(new Date()).slice(0, 10);
    const issue = fourDIssueFor(type, date, 0);
    return fourDResultItem(type, issue, Date.now());
  };
  H.GetMy4DHistoryBetting = async (c) => {
    if (!c.user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    const b = c.body || {};
    const pageNo = parseInt(b.pageNo || 1, 10) || 1;
    const pageSize = parseInt(b.pageSize || 20, 10) || 20;
    const filterType = Number(b.type || 0);
    const all = (await DB.find('bets', { userId: c.user.userId, family: '4d' }))
      .filter((x) => !filterType || Number(x.d4Type) === filterType)
      .sort((a, z) => String(z.createdAt || '').localeCompare(String(a.createdAt || '')) || String(z.id).localeCompare(String(a.id)));
    const today = T.ymd(new Date());
    const list = all.slice((pageNo - 1) * pageSize, pageNo * pageSize).map((x) => {
      const issue = String(x.issueNumber || '');
      const issueDay = issue.slice(0, 8);
      const pending = issueDay >= today;
      const f = fourDResultFields(issue);
      const first = f.firstPrize;
      const pool = [f.firstPrize, f.secondPrize, f.thirdPrize, ...f.specialPrize.split(','), ...f.consolationPrize.split(',')];
      const content = String(x.betContent || '');
      let win = false;
      if (x.betMethod === 2) {
        const flat = content.split('|').join(',').split(',').filter(Boolean);
        win = flat.some((n) => pool.includes(n)) || (flat.length === 4 && flat.join('') === first);
      } else {
        const pat = content.replace(/R/g, '');
        win = content.length === 4 && (content === first || pool.includes(content) || (pat.length === 4 && pool.includes(pat)));
      }
      const amt = Number(x.amount || 0);
      const profit = win ? +(amt * 9.7).toFixed(2) : -amt;
      const state = pending ? 1 : (win ? 3 : 2);
      const { firstPrize, secondPrize, thirdPrize, specialPrize, consolationPrize } = f;
      return {
        id: x.id, orderNumber: x.orderNumber || x.orderNo, orderNo: x.orderNo,
        type: Number(x.d4Type || 93), createTime: x.createTime || x.betTime || x.createdAt,
        state, profitAmount: pending ? 0 : profit, issueNumber: issue,
        gameType: Number(x.gameType || 1), amount: amt, betNumber: Number(x.betNumber || 1),
        multiple: Number(x.multiple || 1), betType: String(x.betType || ''),
        betMethod: Number(x.betMethod || 1), betContent: content,
        firstPrize, secondPrize, thirdPrize, specialPrize, consolationPrize,
        openDate: T.fmt(new Date()).slice(0, 10),
      };
    });
    return { list, pageNo, pageSize, totalPage: Math.max(1, Math.ceil(all.length / pageSize)), totalCount: all.length };
  };
  H.D4GameBetting = async (c) => {
    if (!c.user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    await settlePending();
    const b = c.body || {};
    const types = Array.isArray(b.type) ? b.type : [b.type ?? 93];
    const issues = Array.isArray(b.issueNumber) ? b.issueNumber : [b.issueNumber];
    const unit = Number(b.amount ?? 0);
    const multiple = Number(b.multiple ?? 1) || 1;
    const qty = Number(b.betNumber ?? 1) || 1;
    const total = +(unit * multiple * qty).toFixed(2);
    if (!(total > 0)) { const e = new Error('Invalid bet amount'); e.code = 1; e.msgCode = 1003; throw e; }
    const u = await DB.findOne('users', { userId: c.user.userId });
    if (!u) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
    if (Number(u.amount) < total) { const e = new Error('Insufficient balance'); e.code = 1; e.msgCode = 1004; throw e; }
    const newAmount = +(Number(u.amount) - total).toFixed(2);
    await DB.update('users', { userId: u.userId }, { amount: newAmount });
    const orderNo = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
    const betContent = String(b.betContent ?? '');
    const betTypes = Array.isArray(b.betType) ? b.betType.join(',') : String(b.betType ?? '');
    const perTypeAmount = +(total / Math.max(1, types.length)).toFixed(2);
    const perTypeQty = Math.max(1, Math.round(qty / Math.max(1, types.length)));
    const nowStr = T.nowStr();
    for (let i = 0; i < types.length; i++) {
      const ty = types[i];
      const iss = String(issues[i] ?? issues[0] ?? '');
      await DB.insert('bets', {
        id: crypto.randomBytes(8).toString('hex'), orderNo, orderNumber: orderNo, userId: u.userId,
        gameCode: '4D_' + ty, family: '4d', typeId: 19, issueNumber: iss, d4Type: ty,
        periodStart: Date.now(), gameType: Number(b.gameType || 1), betType: betTypes,
        selectType: betTypes, selection: betContent, betContent,
        betMethod: Number(b.betMethod || 1), betNumber: perTypeQty,
        amount: perTypeAmount, perBet: unit, betCount: qty, multiple, multiplier: 0,
        status: 'pending', state: 1, winAmount: 0, winLoseAmount: 0, profitAmount: 0,
        realAmount: perTypeAmount, fee: 0, createdAt: nowStr, addTime: nowStr, createTime: nowStr, betTime: nowStr,
      });
    }
    await DB.insert('transactions', {
      id: crypto.randomBytes(6).toString('hex'), userId: u.userId, type: 'lottery_bet', amount: -total,
      balanceAfter: newAmount, remark: `4D bet ${betContent}`, createdAt: nowStr,
    });
    return { orderNo, issueNumber: issues[0], balance: newAmount.toFixed(2), amount: newAmount.toFixed(2), msgCode: 0 };
  };
  H.D4GameCancelOrder = async () => ({ code: 0, msg: 'Succeed' });
}

module.exports = {
  init: async (db) => { DB = db; bootstrapTypes(); },
  register, settlePending, drawFor, periodInfo, findType, types, resultRow,
  typeByCode, gameInfoFor, currentIssueJson, historyFor, winLossFor, recordPageFor,
};
