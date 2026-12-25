const crypto = require('crypto');
const T = require('./time');

let DB = null;
const TOKEN_TTL = 7 * 24 * 3600 * 1000;

function hashPwd(pwd, salt) {
  return crypto.createHash('sha256').update(salt + ':' + String(pwd)).digest('hex');
}
function rand(n = 48) { return crypto.randomBytes(n).toString('hex'); }

function randNick() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let s = ''; for (let i = 0; i < 8; i++) s += chars[crypto.randomInt(0, chars.length)];
  return 'Member' + s;
}

async function issueTokens(user) {
  const token = rand(32), refreshToken = rand(32);
  const t = Date.now();
  await DB.insert('tokens', { token, kind: 'access', userId: user.userId, expiresAt: t + TOKEN_TTL });
  await DB.insert('tokens', { token: refreshToken, kind: 'refresh', userId: user.userId, expiresAt: t + TOKEN_TTL * 4 });
  return { token, refreshToken };
}

function loginData(user, tokens) {
  return {
    tokenHeader: 'Bearer ',
    token: tokens.token,
    expiresIn: Math.floor(TOKEN_TTL / 1000),
    refreshToken: tokens.refreshToken,
    lotteryLoginUrl: null,
    passwordErrorNum: 0,
    passwordErrorMaxNum: 10,
    parentInviteCode: user.parentInviteCode || null,
    parentUserId: user.parentUserId || 0,
    hasBettingAuth: true,
    webSocketUrl: null,
    webSocketTokenExpireAt: 0,
    webSocketChannels: null,
    regReceivedRechargeCoupons: [],
  };
}
function loginFailData(errNum = 1) {
  return {
    tokenHeader: 'Bearer ', token: null, expiresIn: 0, refreshToken: null, lotteryLoginUrl: null,
    passwordErrorNum: errNum, passwordErrorMaxNum: 10, parentInviteCode: null, parentUserId: 0,
    hasBettingAuth: false, webSocketUrl: null, webSocketTokenExpireAt: 0, webSocketChannels: null, regReceivedRechargeCoupons: [],
  };
}

function badLogin(res, msg, msgCode, errNum = 1) {
  res.json({ data: loginFailData(errNum), code: 1, msg, msgCode, traceId: '', serviceNowTime: T.nowStr() });
}

async function login(ctx) {
  const b = ctx.body || {};
  const username = String(b.username || b.account || b.number || '').trim();
  const pwd = String(b.pwd ?? b.password ?? '');
  if (!username || !pwd) return badLogin(ctx.res, 'Wrong account or password', 147, 1);
  const user = await DB.findOne('users', { username });
  if (!user) return badLogin(ctx.res, 'Wrong account or password', 147, 1);
  if (hashPwd(pwd, user.salt) !== user.pwdHash) {
    const errNum = (user.loginFailCount || 0) + 1;
    await DB.update('users', { userId: user.userId }, { loginFailCount: errNum });
    return badLogin(ctx.res, 'Wrong account or password', 147, errNum);
  }
  const tokens = await issueTokens(user);
  await DB.update('users', { userId: user.userId }, { loginFailCount: 0, lastLoginTime: T.nowStr() });
  ctx.res.json({ data: loginData(user, tokens), code: 0, msg: 'Succeed', msgCode: 0, traceId: '', serviceNowTime: T.nowStr() });
}

async function refresh(ctx) {
  const token = ctx.token;
  const row = token ? await DB.findOne('tokens', { token, kind: 'refresh' }) : null;
  if (!row) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
  const user = await DB.findOne('users', { userId: row.userId });
  if (!user) { const e = new Error('No operation permission'); e.code = 4; e.msgCode = 2; e.http = 401; throw e; }
  const tokens = await issueTokens(user);
  return loginData(user, tokens);
}

async function userFromToken(token) {
  if (!token) return null;
  const row = await DB.findOne('tokens', { token, kind: 'access' });
  if (!row) return null;
  if (row.expiresAt && row.expiresAt < Date.now()) return null;
  return DB.findOne('users', { userId: row.userId });
}

module.exports = {
  init: async (db) => { DB = db; },
  hashPwd, randNick, issueTokens, loginData, loginFailData, login, refresh, userFromToken, badLogin,
  hashPwdFor: hashPwd,
};
