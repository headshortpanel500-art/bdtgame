// HGNICE GAME — local backend
// Node.js 18+, Express, optional MongoDB (MONGODB_URI) with JSON file fallback.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// tiny .env loader (no dependency)
(function loadEnv() {
  const f = path.join(__dirname, '..', '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
})();

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const db = require('./db');
const fx = require('./fixtures');
const T = require('./time');
const lottery = require('./lottery');
const auth = require('./auth');
const arWallet = require('./x_ar');
const { siteOrigin } = require('./x_util');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const PORT = parseInt(process.env.PORT || '5173', 10);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// ---------- helpers ----------
const now = T.nowStr;
function env(res, data, msg = 'Succeed') {
  res.json({ data: data === undefined ? null : data, code: 0, msg, msgCode: 0, traceId: '', serviceNowTime: now() });
}
function fail(res, code, msg, msgCode = code, data = null, http = 200) {
  res.status(http).json({ code, msg, msgCode, data, traceId: '', serviceNowTime: now() });
}
function mongoId() { return crypto.randomBytes(8).toString('hex'); }

// ---------- auth ----------
function ctxOf(req, res) {
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : h.trim();
  return { req, res, body: Object.assign({}, req.query || {}, req.body || {}), query: req.query || {}, token, user: null };
}
async function needUser(ctx) {
  if (ctx.user) return ctx.user;
  const u = await auth.userFromToken(ctx.token);
  if (!u) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
  ctx.user = u;
  return u;
}

// ---------- bootstrap data (seeded in DB from live captures) ----------
async function getFixtureDoc(name, fallback = null) {
  const row = await db.findOne('settings', { key: name });
  if (row) return row.value;
  const f = fx.load(name);
  return f !== null && f !== undefined ? f : fallback;
}

const userView = require('./users').userView;

// ---------- route table ----------
const H = {};

// public content
H.GetHomeSettings = async (c) => {
  const v = await getFixtureDoc('GetHomeSettings', {});
  const host = siteOrigin(c);
  return {
    ...v,
    isOpenArLottery: false,
    arbApiUrl: [host],
    arbApiDomains: [{ domain: host, domainType: 3, unavailableOperatorCodes: [] }],
  };
};
H.GetGameCategoryList = async () => getFixtureDoc('GetGameCategoryList', []);
H.GetBannerList = async () => getFixtureDoc('GetBannerList', []);
H.GetDailyProfitRank = async () => getFixtureDoc('GetDailyProfitRank', { dataList: [], penarikanList: [] });
H.GetAllGameList = async () => getFixtureDoc('GetAllGameList', {});
H.GetSiteMessageList = async (c) => getFixtureDoc('GetSiteMessageList', { list: [], pageNo: 1, totalPage: 1, totalCount: 0 });
H.GetSitePopMsgList = async () => [];
H.GetLotteryCategoryList = async () => getFixtureDoc('GetLotteryCategoryList', []);
H.RegisterState = async () => { const v = await getFixtureDoc('RegisterState', {}); return { ...v, isOpenRegisterCaptcha: '0', isOpenCaptcha: '0' }; };
H.GetLoadedSetting = async () => getFixtureDoc('GetLoadedSetting', {});
H.GetActivityList = async () => getFixtureDoc('GetActivityList', { list: [], pageNo: 1, totalPage: 1, totalCount: 0 });
H.GetGameUrl = async (c) => {
  await needUser(c);
  const b = c.body || {};
  const gameCode = String(b.gameCode || '');
  const origin = siteOrigin(c);
  const known = /^(WinGo|VideoWinGo|K3|D5|TrxWinGo|MotoRace)_/i.test(gameCode) || /^MotoRace/i.test(gameCode);
  if (!known && String(b.vendorCode || '') !== 'ARLottery') return {};
  return {
    url: `${origin}/?Token=${encodeURIComponent(c.token || '')}&Skin=h5&Lang=en`,
    gameCode,
    vendorCode: 'ARLottery',
  };
};
H.GetThirdGameList = async () => getFixtureDoc('GetThirdGameList', { gameCustomTypeLists: [], gameLists: [] });
H.GetTypeList = async () => getFixtureDoc('GetTypeList', []);
H.GetTRXtypeList = async () => getFixtureDoc('GetTRXtypeList', []);
H.Get5DtypeList = async () => getFixtureDoc('Get5DtypeList', []);
H.GetK3TypeList = async () => getFixtureDoc('GetK3TypeList', []);
H.Get4DGameConfig = async () => getFixtureDoc('Get4DGameConfig', {});
H.GetBinguoGameConfig = async () => getFixtureDoc('GetBinguoGameConfig', {});
H.captcha = async () => ({ captchaId: mongoId(), backgroundImage: '', sliderImage: '' });
H.GetPwaDomainList = async () => [];
H.GetSelfCustomerServiceLink = async () => ({ url: '' });
H.GetProtocols = async () => [];

// auth
H.Login = auth.login;
H.RefreshToken = auth.refresh;
H.GetUserInfo = async (c) => { const u = await needUser(c); return userView(u); };
H.SetUserLanguage = async (c) => { const u = await needUser(c); await db.update('users', { userId: u.userId }, { useLanguage: c.body.language ?? c.body.lang ?? 'en' }); return null; };
H.LoginOff = async () => null;
H.SmsVerifyCode = async (c) => { await db.remove('smsCodes', { phone: c.body.phone }); await db.insert('smsCodes', { phone: c.body.phone, code: '123456', createdAt: Date.now() }); return null; };
H.VerifyPhoneCode = async (c) => { const r = await db.findOne('smsCodes', { phone: c.body.phone, code: String(c.body.verifyCode || c.body.code || '') }); if (!r) { const e = new Error('Verification code error'); e.code = 1; e.msgCode = 1101; throw e; } return null; };
H.EmailVerifyCode = async () => null;
H.VerifyEmailCode = async () => null;
H.ForgetPassword = async () => null;
H.ResetPassword = async () => null;
H.EditNickName = async (c) => { const u = await needUser(c); const nn = String(c.body.nickName || c.body.nickname || '').slice(0, 12); await db.update('users', { userId: u.userId }, { nickName: nn }); return null; };
H.EditUserPhoto = async (c) => { const u = await needUser(c); await db.update('users', { userId: u.userId }, { userPhoto: String(c.body.userPhoto || c.body.photo || '1') }); return null; };

// wallet / balance
async function walletsPayload(u) {
  const amount = Number(u.amount || 0);
  return {
    totalWithdraw: Number(u.totalWithdraw || 0),
    totalRecharge: Number(u.totalRecharge || 0),
    thidGameBalanceList: [{ vendorCode: 'Lottery', vendorName: 'Lottery', balance: amount }],
  };
}
H.GetBalance = async (c) => { const u = await needUser(c); return { amount: Number(u.amount || 0).toFixed(2) }; };
H.GetAllwallets = async (c) => walletsPayload(await needUser(c));
H.GetSaasAllwallets = async (c) => walletsPayload(await needUser(c));
H.GetARGameAndPlatWallets = async (c) => walletsPayload(await needUser(c));
H.RecoverBalance = async (c) => { await needUser(c); return { amount: '0' }; };
H.RecoverSaasBalance = async (c) => { await needUser(c); return { amount: '0' }; };
H.GetTransactions = async (c) => { const u = await needUser(c); return paginate(await db.find('transactions', { userId: u.userId }, { sort: { id: -1 } }), c.body); };
H.GetTransactionsTypes = async () => getFixtureDoc('GetTransactionsTypes', [{ id: 0, name: 'All' }]);
H.GetRechargeRecord = async (c) => { const u = await needUser(c); return paginate(await db.find('recharges', { userId: u.userId }, { sort: { id: -1 } }), c.body); };
H.GetWithdrawLog = async (c) => { const u = await needUser(c); return paginate(await db.find('withdrawals', { userId: u.userId }, { sort: { id: -1 } }), c.body); };
H.getWithdrawals = H.GetWithdrawLog;

// invitations / vip / misc placeholders
H.GetUserMaxGiftRate = async () => ({ maxGiftRate: 0 });
H.GetInvitationBonusInfo = async (c) => { await needUser(c); return {}; };
H.GetCurrentCoupon = async (c) => { await needUser(c); return []; };
H.GetCurrentUnReceivedCoupon = async (c) => { await needUser(c); return []; };
H.GetMessageList = async (c) => { const u = await needUser(c); return paginate(await db.find('userMessages', { userId: u.userId }, { sort: { id: -1 } }), c.body); };
H.GetSafeInfo = async () => ({});
H.GetWealthState = async () => ({});

// lottery (filled in lottery-routes)
lottery.register(H);

// extra handler families (account, safe, activity, promotion, wallet, misc)
{
  const { makeCtx } = require('./x_util');
  const xctx = makeCtx(db);
  for (const mod of ['./x_account', './x_safe', './x_activity', './x_promotion', './x_wallet', './x_misc', './x_xoso']) {
    require(mod)(H, xctx);
  }
}

// pattern fallback for any still-unhandled endpoint so pages never read null data
function fallbackFor(ep, body = {}) {
  if (/(List|Record|Records|PageList|LogList|OrderList|History|HistoryBetting|Details|Detail)$/.test(ep) && !/Info$|Rule|Setting/.test(ep)) {
    if (/^(Get|Query)/.test(ep) && !/(Details|Detail)$/.test(ep)) {
      return { list: [], pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 };
    }
  }
  if (/^(Get|Query)/.test(ep)) return {};
  return null;
}

function paginate(arr, body = {}) {
  const pageNo = parseInt(body.pageNo || 1, 10) || 1;
  const pageSize = parseInt(body.pageSize || 10, 10) || 10;
  const totalCount = arr.length;
  const totalPage = Math.max(1, Math.ceil(totalCount / pageSize));
  const list = arr.slice((pageNo - 1) * pageSize, pageNo * pageSize);
  return { list, pageNo, pageSize, totalCount, totalPage };
}

// ---------- MotoRace (Lottery/* same-origin + /api/Lottery alias) ----------
const MOTO_CODE = 'MotoRace_1M';
const MOTO_INTERVAL_MS = 60000;
function motoIssue(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  const idx = Math.floor(ms / MOTO_INTERVAL_MS);
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${String(idx % 100000).padStart(5, '0')}`;
}
function motoPeriod(nowMs = Date.now()) {
  const start = Math.floor(nowMs / MOTO_INTERVAL_MS) * MOTO_INTERVAL_MS;
  const mk = (s) => ({ issueNumber: motoIssue(s), startTime: s, endTime: s + MOTO_INTERVAL_MS });
  return { previous: mk(start - MOTO_INTERVAL_MS), current: mk(start), next: mk(start + MOTO_INTERVAL_MS), start };
}
function motoDraw(issue) {
  let h = 2166136261;
  for (const ch of String(issue)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  const rand = () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
function motoHistory(nowMs = Date.now(), count = 10) {
  const per = motoPeriod(nowMs);
  let s = per.start - MOTO_INTERVAL_MS;
  const list = [];
  for (let i = 0; i < count; i++) {
    const iss = motoIssue(s);
    list.push({ issueNumber: iss, premium: motoDraw(iss).join(',') });
    s -= MOTO_INTERVAL_MS;
  }
  const statistics = {};
  for (let n = 1; n <= 10; n++) {
    let big = 0, small = 0, other = 0;
    for (const row of list) {
      const pos = row.premium.split(',').map(Number).indexOf(n);
      if (pos <= 1) other++; else if (pos <= 5) big++; else small++;
    }
    statistics[String(n)] = [big || 3, small || 3, other || 4];
  }
  return { list, statistics };
}
function motoCurrentJson() {
  const p = motoPeriod();
  return { gameCode: MOTO_CODE, intervalMinute: 1, state: 1, previous: p.previous, current: p.current, next: p.next };
}
function motoRates() {
  const names = ['First', 'Second', 'Third'];
  const rates = [];
  for (const n of names) for (let b = 1; b <= 10; b++) rates.push({ playType: n + 'Num', playBet: String(b), playRate: 9.7 });
  for (const n of names) for (const b of ['Big', 'Small']) rates.push({ playType: n + 'BigSmall', playBet: b, playRate: 2 });
  for (const n of names) for (const b of ['Odd', 'Even']) rates.push({ playType: n + 'OddEven', playBet: b, playRate: 2 });
  return rates;
}
function motoGameInfo() {
  return { gameCode: MOTO_CODE, state: 1, rates: motoRates(), betScopes: [1, 5, 10, 50, 100, 500], betMultiples: [1, 2, 5, 10] };
}
function motoEval(bet) {
  const draw = motoDraw(bet.issueNumber);
  const total = Number(bet.totalAmount ?? (Number(bet.amount || 0) * Number(bet.betMultiple || 1)));
  const [playType, playBet] = String(bet.betContent || '').split('_');
  const pos = /^First/.test(playType) ? 0 : /^Second/.test(playType) ? 1 : 2;
  const actual = draw[pos];
  let win = false;
  if (/Num$/.test(playType)) win = actual === Number(playBet);
  else if (/BigSmall$/.test(playType)) win = playBet === 'Big' ? actual >= 6 : actual <= 5;
  else if (/OddEven$/.test(playType)) win = playBet === 'Odd' ? actual % 2 === 1 : actual % 2 === 0;
  const rate = /Num$/.test(playType) ? 9.7 : 2;
  return { draw, total, win, rate, winAmount: win ? +(total * rate).toFixed(2) : 0 };
}
function motoPublicRow(bet) {
  const now = Date.now();
  const pending = String(bet.issueNumber) >= motoIssue(motoPeriod(now).start);
  const ev = motoEval(bet);
  return {
    id: bet.id, orderNo: bet.orderNo, gameCode: bet.gameCode || MOTO_CODE,
    issueNumber: bet.issueNumber, betContent: bet.betContent, betTime: bet.betTime,
    amount: ev.total, betMultiple: bet.betMultiple || 1, realAmount: ev.total, fee: 0,
    state: pending ? 2 : (ev.win ? 1 : 0),
    winLoseAmount: pending ? 0 : (ev.win ? +(ev.winAmount - ev.total).toFixed(2) : -ev.total),
    winAmount: pending ? 0 : ev.winAmount,
    premium: ev.draw.join(','), status: pending ? 'pending' : 'settled',
  };
}
H.GetGameInfo = async (c) => {
  const code = String((c.body || {}).gameCode || MOTO_CODE);
  if (/^MotoRace/i.test(code)) return { ...motoGameInfo(), gameCode: code };
  const info = lottery.gameInfoFor(code);
  if (info) info.webSocketUrl = process.env.VERCEL ? '' : siteOrigin(c).replace(/^http/i, 'ws') + '/ws';
  return info;
};
H.GetGameList = async () => [{ sort: 1, gameList: [{ gameCode: MOTO_CODE, gameName: 'MotoRace', state: 1, sort: 1 }] }];
H.GetBetLimit = async () => [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
H.GetGameIntroduce = async () => '<div><h3>MotoRace</h3><p>Pick the 1st, 2nd or 3rd place number from 1 to 10, or its Big/Small and Odd/Even.</p></div>';
H.GetHistoryIssuePage = async (c) => {
  const b = c.body || {};
  const code = String(b.gameCode || '');
  if (code && !/^MotoRace/i.test(code)) {
    const out = lottery.historyFor(code, b);
    if (out) return out;
  }
  const pageNo = parseInt(b.pageNo || 1, 10) || 1;
  const pageSize = parseInt(b.pageSize || 10, 10) || 10;
  const h = motoHistory(Date.now(), Math.max(50, pageNo * pageSize));
  const all = h.list;
  return { list: all.slice((pageNo - 1) * pageSize, pageNo * pageSize), totalPage: Math.max(1, Math.ceil(all.length / pageSize)), statistics: h.statistics };
};
H.GetWinLossResult = async (c) => {
  const u = await needUser(c);
  const issue = String(c.body.issueNumber || '');
  const allBets = await db.find('bets', { userId: u.userId, issueNumber: issue });
  if (allBets.some((x) => x.family !== 'motorace')) return lottery.winLossFor(u.userId, issue);
  const bets = allBets.filter((x) => x.family === 'motorace');
  if (!bets.length) return { status: false, winAmount: 0, issueNumber: issue };
  const pending = issue >= motoIssue(motoPeriod().start);
  if (pending) return { status: null, winAmount: 0, issueNumber: issue };
  let winAmount = 0, anyWin = false;
  for (const b of bets) { const ev = motoEval(b); if (ev.win) { anyWin = true; winAmount += ev.winAmount; } }
  return { status: anyWin, winAmount: +winAmount.toFixed(2), issueNumber: issue };
};
H.GetRecordPage = async (c) => {
  const u = await needUser(c);
  const b = c.body || {};
  const code = String(b.gameCode || '');
  if (code && !/^MotoRace/i.test(code)) return lottery.recordPageFor(c, code);
  const pageNo = parseInt(b.pageNo || 1, 10) || 1;
  const pageSize = parseInt(b.pageSize || 10, 10) || 10;
  const bets = await db.find('bets', { userId: u.userId, family: 'motorace' });
  bets.sort((a, z) => String(z.createdAt || z.id).localeCompare(String(a.createdAt || a.id)) || String(z.orderNo).localeCompare(String(a.orderNo)));
  return {
    list: bets.slice((pageNo - 1) * pageSize, pageNo * pageSize).map(motoPublicRow),
    pageNo, pageSize, totalCount: bets.length, totalPage: Math.max(1, Math.ceil(bets.length / pageSize)),
  };
};
H.MotoRaceBet = async (c) => {
  const u = await needUser(c);
  const b = c.body || {};
  const unit = Number(b.amount || 0);
  const multiple = Number(b.betMultiple || 1) || 1;
  const total = +(unit * multiple).toFixed(2);
  if (!(total > 0)) { const e = new Error('Invalid bet amount'); e.code = 1; e.msgCode = 1003; throw e; }
  if (!b.betContent || !b.issueNumber) { const e = new Error('Invalid bet'); e.code = 1; e.msgCode = 1003; throw e; }
  if (Number(u.amount) < total) { const e = new Error('Insufficient balance'); e.code = 1; e.msgCode = 1004; throw e; }
  const newAmount = +(Number(u.amount) - total).toFixed(2);
  await db.update('users', { userId: u.userId }, { amount: newAmount });
  const orderNo = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
  const row = {
    id: crypto.randomBytes(8).toString('hex'), orderNo, userId: u.userId, family: 'motorace',
    gameCode: b.gameCode || MOTO_CODE, issueNumber: String(b.issueNumber), betContent: String(b.betContent),
    betType: String(b.betContent).split('_')[0], selectType: String(b.betContent).split('_')[1],
    amount: unit, betMultiple: multiple, totalAmount: total, state: 2,
    winLoseAmount: 0, winAmount: 0, realAmount: total, fee: 0, multiplier: 0,
    betTime: T.nowStr(), createdAt: T.nowStr(), status: 'pending',
  };
  await db.insert('bets', row);
  await db.insert('transactions', {
    id: crypto.randomBytes(6).toString('hex'), userId: u.userId, type: 'lottery_bet', amount: -total,
    balanceAfter: newAmount, remark: `MotoRace ${row.betContent} ${row.issueNumber}`, createdAt: T.nowStr(),
  });
  return { orderNo, issueNumber: row.issueNumber, betContent: row.betContent, balance: newAmount.toFixed(2), amount: newAmount.toFixed(2) };
};
H.GetDragonList = async () => ({ list: [], lastRank: [] });
H.GetUserInfo = async (c) => { const u = await needUser(c); return { ...userView(u), sysCurrency: u.currency || 'BDT', isOpenFollow: false }; };
H.GetBalance = async (c) => { const u = await needUser(c); return { balance: Number(u.amount || 0), amount: Number(u.amount || 0).toFixed(2) }; };

// ---------- API dispatcher ----------
const API_LOG = process.env.API_LOG === '1';
async function handleApi(req, res) {
  const ep = req.params.ep;
  const ctx = ctxOf(req, res);
  try {
    if (ctx.token) { try { ctx.user = await auth.userFromToken(ctx.token); } catch { ctx.user = null; } }
    const fn = H[ep];
    if (API_LOG) console.log('[api]', ep, ctx.token ? 'auth' : 'guest', JSON.stringify(ctx.body || {}).slice(0, 220));
    if (!fn) {
      if (API_LOG) console.log('[api] UNIMPLEMENTED', ep, JSON.stringify(ctx.body || {}).slice(0, 300));
      return env(res, fallbackFor(ep, ctx.body || {}));
    }
    const out = await fn(ctx);
    if (out === undefined) return; // handler responded itself
    env(res, out);
  } catch (e) {
    if (API_LOG || e.http === 401) console.log('[api-error]', ep, e.code, e.msgCode, e.message);
    fail(res, e.code || 1, e.message || 'error', e.msgCode || e.code || 1, e.data || null, e.http || 200);
  }
}
app.all('/api/webapi/:ep', handleApi);
app.all('/api/Lottery/:ep', handleApi);
app.get('/api/webapi/Health', (req, res) => res.json({ status: 'ok', time: now() }));

// ---------- MotoRace same-origin JSON feeds ----------
app.get('/MotoRace/MotoRace_1M.json', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json(motoCurrentJson());
});
app.get('/MotoRace/MotoRace_1M/GetHistoryIssuePage.json', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({ data: motoHistory(Date.now(), 10), code: 0, msg: 'Succeed', msgCode: 0, serviceTime: Date.now() });
});

// ---------- generic saas lottery same-origin JSON feeds (VideoWinGo / WinGo / etc.) ----------
app.get('/:lottery/:game.json', (req, res, next) => {
  const j = lottery.currentIssueJson(req.params.game);
  if (!j) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.json(j);
});
app.get('/:lottery/:game/GetHistoryIssuePage.json', (req, res, next) => {
  const h = lottery.historyFor(req.params.game, req.query || {});
  if (!h) return next();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ data: h, code: 0, msg: 'Succeed', msgCode: 0, serviceTime: Date.now() });
});

// ---------- AR cashier local endpoints (/ar-wallet/*) ----------
arWallet.install(app);

// ---------- frontend static hosting ----------
app.get('/web/config', (req, res) => {
  res.type('application/javascript').send('window._domain={"checkApiDomain":false,"checkApk":false,"VITE_SAAS_API_URL":"","VITE_SAAS_JSON_URL":"","VITE_API_URL":"","pwaDomain":""};');
});
app.use(express.static(SITE, { index: false, setHeaders: (res, file) => { if (file.endsWith('.js')) res.type('application/javascript'); if (/\.(html|js|css)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); } }));
app.use((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.sendFile(path.join(SITE, 'index.html'));
});

let initPromise = null;
function initApp() {
  if (!initPromise) {
    initPromise = (async () => {
      await db.init();
      await auth.init(db);
      await lottery.init(db);
      await require('./seed').runIfNeeded(db);
    })().catch((e) => { initPromise = null; throw e; });
  }
  return initPromise;
}

module.exports = { app, initApp };

if (require.main === module) {
  initApp().then(() => {
    const server = http.createServer(app);
    const wss = new WebSocketServer({ server, path: '/ws/connect' });
    wss.on('connection', (ws) => {
      // Game updates are served over HTTP polling; accept the socket so the
      // realtime hook stays connected without console errors.
      ws.on('message', (m) => { try { ws.send(String(m)); } catch { } });
      ws.on('error', () => { });
    });
    server.listen(PORT, '0.0.0.0', () => console.log(`[server] http://localhost:${PORT}  db=${db.mode()}`));
  }).catch((e) => {
    console.error('[server] failed to start:', e);
    process.exit(1);
  });
}
