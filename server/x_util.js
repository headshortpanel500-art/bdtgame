// Shared helpers for extra handler modules.
const crypto = require('crypto');
const T = require('./time');

const rid = (n = 8) => crypto.randomBytes(n).toString('hex');
const money = (n) => +Number(n || 0).toFixed(2);

function pg(list, body = {}, defaultSize = 10) {
  const pageNo = Math.max(1, parseInt(body.pageNo || body.page || 1, 10) || 1);
  const pageSize = Math.max(1, parseInt(body.pageSize || body.size || defaultSize, 10) || defaultSize);
  const totalCount = list.length;
  const totalPage = Math.max(1, Math.ceil(totalCount / pageSize));
  return {
    list: list.slice((pageNo - 1) * pageSize, pageNo * pageSize),
    pageNo, pageSize, totalCount, totalPage,
  };
}

function noAuth() {
  const e = new Error('No operation permission');
  e.code = 4; e.msgCode = 2; e.http = 401;
  return e;
}
function apiErr(msg, code = 1, msgCode = code) {
  const e = new Error(msg);
  e.code = code; e.msgCode = msgCode;
  return e;
}

function siteOrigin(c) {
  const req = c && c.req;
  const h = (req && req.headers) || {};
  const xfProto = h['x-forwarded-proto'];
  const xfHost = h['x-forwarded-host'];
  const proto = (xfProto && String(xfProto).split(',')[0].trim()) || (req && req.protocol) || 'http';
  const host = (xfHost && String(xfHost).split(',')[0].trim()) || h.host || ('localhost:' + (process.env.PORT || 5173));
  return `${proto}://${host}`;
}

function makeCtx(DB) {
  const ctx = { DB };

  ctx.rid = rid;
  ctx.money = money;
  ctx.pg = pg;
  ctx.noAuth = noAuth;
  ctx.apiErr = apiErr;
  ctx.siteOrigin = siteOrigin;

  ctx.me = async (c) => {
    if (!c.user) throw noAuth();
    return c.user;
  };
  ctx.fresh = async (c) => {
    const u = await ctx.me(c);
    const f = await DB.findOne('users', { userId: u.userId });
    if (!f) throw noAuth();
    return f;
  };
  ctx.patchUser = async (u, patch) => {
    await DB.update('users', { userId: u.userId }, patch);
    return { ...u, ...patch };
  };
  ctx.addTx = async (u, type, amount, remark, balanceAfter) => {
    await DB.insert('transactions', {
      id: rid(), userId: u.userId, type, amount: money(amount),
      balanceAfter: money(balanceAfter !== undefined ? balanceAfter : u.amount),
      remark, createdAt: T.nowStr(),
    });
  };
  ctx.credit = async (u, amount, type, remark) => {
    const fresh = await DB.findOne('users', { userId: u.userId });
    const next = money(Number(fresh.amount || 0) + Number(amount));
    await DB.update('users', { userId: u.userId }, { amount: next });
    await ctx.addTx(fresh, type, amount, remark, next);
    return next;
  };
  ctx.dayStr = (d = new Date()) => T.ymd(d);
  ctx.today = () => T.fmt(new Date(), false);
  ctx.nowStr = () => T.nowStr();
  return ctx;
}

module.exports = { rid, money, pg, noAuth, apiErr, siteOrigin, makeCtx, T };
