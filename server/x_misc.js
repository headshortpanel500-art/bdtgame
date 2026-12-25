// Misc handlers: laundry (code wash), game stats, ranks, XoSo/FXoSo, trend, aux.
const T = require('./time');

module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, rid, apiErr } = ctx;

  // ---------- Laundry / code wash ----------
  H.GetCodeWashAmount = async (c) => {
    const u = await fresh(c);
    return {
      codeWashAmount: money(u.codeWashAmount ?? 0), balance: money(u.amount), availableAmount: money(u.codeWashAmount ?? 0),
      codeWashTotal: money(u.codeWashTotal ?? 0), codeWashRate: 0.05, minAmount: 10, state: 1,
    };
  };
  H.GetCodeWashRule = async () => ({
    title: 'Laundry Rules', content: 'Convert your unreceived balance into withdrawable balance.', rate: 0.05,
    ruleList: ['Washed balance can be withdrawn directly.', 'Washing rate depends on your VIP level.'], contentList: [],
  });
  H.AddCodeWashRecord = async (c) => {
    const u = await fresh(c);
    const available = Number(u.codeWashAmount || 0);
    const amount = money(c.body.amount ?? available);
    if (!(amount > 0)) throw apiErr('No washable amount', 1, 1301);
    if (amount > available) throw apiErr('Amount exceeds washable balance', 1, 1302);
    const nextAmount = money(Number(u.amount || 0) + amount);
    await patchUser(u, { amount: nextAmount, codeWashAmount: money(available - amount) });
    await DB.insert('codeWashRecords', { id: rid(), userId: u.userId, amount, rate: 0.05, createdAt: ctx.nowStr() });
    await ctx.addTx(u, 'code_wash', amount, 'Laundry wash', nextAmount);
    return { amount, balance: nextAmount };
  };
  H.GetCodeWashRecordList = async (c) => {
    await me(c);
    const rows = await DB.find('codeWashRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({
      id: r.id, amount: money(r.amount), rate: r.rate, state: 1, status: 1, addTime: r.createdAt, createdAt: r.createdAt, remark: 'Wash',
    })), c.body || {}, 20);
  };

  // ---------- Game stats / records ----------
  H.GameStatis = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const bets = u ? await DB.find('bets', { userId: u.userId }) : [];
    const labels = {
      lottery: 'Lottery', wingo: 'Lottery', k3: 'Lottery', d5: 'Lottery', trx: 'Lottery', bingo18: 'Lottery',
      '4d': 'Lottery', motorace: 'Lottery', xoso: 'Lottery', fxoso: 'Lottery',
      slot: 'Slot', slots: 'Slot', electronic: 'Electronic', fish: 'Fish', gamefish: 'Fish',
      sport: 'Sport', chess: 'Chesscard', chesscard: 'Chesscard', live: 'Video', video: 'Video', miniGame: 'MiniGame',
    };
    const groups = new Map();
    let sumBetAmount = 0;
    for (const b of bets) {
      const fam = String(b.family || b.gameType || 'lottery');
      const name = labels[fam] || labels[fam.toLowerCase()] || 'Lottery';
      const amt = Number(b.amount || 0);
      const win = Number(b.payout || 0);
      sumBetAmount += amt;
      const g = groups.get(name) || { gameTypeName: name, betAmount: 0, betCount: 0, betWinLossAmount: 0 };
      g.betAmount += amt;
      g.betCount += 1;
      g.betWinLossAmount += b.status === 'settled' ? win : 0;
      groups.set(name, g);
    }
    const gameStatis = [...groups.values()].map((g) => ({
      gameTypeName: g.gameTypeName, betAmount: money(g.betAmount), betCount: g.betCount,
      betWinLossAmount: money(g.betWinLossAmount), winAmount: money(g.betWinLossAmount),
    }));
    let totalBet = 0, totalWin = 0, winCount = 0;
    for (const b of bets) {
      totalBet += Number(b.amount || 0);
      if (b.status === 'settled' && Number(b.payout || 0) > 0) { totalWin += Number(b.payout || 0); winCount += 1; }
    }
    const betCount = bets.length;
    return {
      gameStatis, sumBetAmount: money(sumBetAmount),
      totalBet: money(totalBet), totalWin: money(totalWin), totalBetAmount: money(totalBet), totalWinAmount: money(totalWin),
      betCount, winCount, lossCount: Math.max(0, betCount - winCount), profit: money(totalWin - totalBet),
      totalProfit: money(totalWin - totalBet), winRate: betCount ? +(winCount * 100 / betCount).toFixed(2) : 0,
      todayBet: money(totalBet), todayWin: money(totalWin), list: gameStatis,
    };
  };
  H.GetNewMyEmerdList = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const rows = await DB.find('bets', { userId: u.userId }, { sort: { id: -1 } });
    const list = rows.map((r) => ({
      id: r.id, orderId: r.id, orderNo: r.id, userId: r.userId, gameType: r.family || r.gameType || 'wingo',
      gameName: r.typeName || r.gameName || 'WinGo', typeId: r.typeId || r.typeID || 0, typeName: r.typeName || 'WinGo',
      issueNumber: r.issueNumber || '', period: r.issueNumber || '', select: r.selection || r.select || '',
      selection: r.selection || r.select || '', amount: money(r.amount), betAmount: money(r.amount), fee: money(r.fee || 0),
      multiplier: r.multiplier || r.odds || 0, payout: money(r.payout || 0), winAmount: money(r.payout || 0),
      result: r.result ?? '', number: r.result ?? '', state: r.status === 'settled' ? 1 : 0, status: r.status === 'settled' ? 1 : 0,
      statusName: r.status === 'settled' ? 'Settled' : 'Pending', winState: r.status === 'settled' ? (Number(r.payout) > 0 ? 1 : 2) : 0,
      addTime: r.createdAt, createdAt: r.createdAt, createTime: r.createdAt,
    }));
    if (b.gameType !== undefined && b.gameType !== null && b.gameType !== '' && Number(b.gameType) !== 0) {
      const fam = { 1: 'wingo', 2: 'k3', 3: 'd5', 4: 'trx', 5: 'bingo18', 6: '4d' }[Number(b.gameType)];
      if (fam) return pg(list.filter((x) => x.gameType === fam), b, 20);
    }
    return pg(list, b, 20);
  };

  // ---------- Invitation task extra ----------
  H.SetTaskOrder = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const tid = Number(b.taskId ?? b.taskID ?? b.id ?? 1);
    const u0 = u;
    const subs = await DB.find('users', { parentUserId: u.userId });
    const rechargePeople = subs.filter((s) => Number(s.totalRecharge || 0) > 0).length;
    const t = INVITE_TASKS_BY_ID(tid);
    if (!t) throw apiErr('Task not found', 1, 1401);
    if (subs.length < t.taskPeople || rechargePeople < t.taskRechargePeople) throw apiErr('Task not completed', 1, 1402);
    const exists = await DB.findOne('inviteTaskClaims', { userId: u.userId, taskId: tid });
    if (exists) throw apiErr('Already received', 1, 9005);
    await DB.insert('inviteTaskClaims', { id: rid(), userId: u.userId, taskId: tid, amount: t.taskAmount, createdAt: ctx.nowStr() });
    await ctx.credit(u0, t.taskAmount, 'invite_task', `Invitation task ${tid} reward`);
    return null;
  };
  function INVITE_TASKS_BY_ID(id) {
    return {
      1: { taskPeople: 1, taskRechargePeople: 0, taskAmount: 20 },
      2: { taskPeople: 3, taskRechargePeople: 0, taskAmount: 100 },
      3: { taskPeople: 3, taskRechargePeople: 1, taskAmount: 300 },
      4: { taskPeople: 10, taskRechargePeople: 3, taskAmount: 500 },
    }[Number(id)];
  }
  H.GetCurrentActivityLevel1People = async (c) => {
    const b = c.body || {};
    const rows = await DB.find('users', {});
    const all = rows.map((u, i) => ({
      userID: u.userId, userId: u.userId, userName: u.nickName || ('Player' + u.userId), userPhoto: u.userPhoto || '1',
      rank: i + 1, amount: money(u.totalRecharge || 0), rechargeAmount_All: money(u.totalRecharge || 0),
      createTime: u.createdAt || '', addTime: u.createdAt || '', inviteCount: 0, rewardAmount: 0,
    }));
    const pageNo = Math.max(1, parseInt(b.pageNo || 1, 10) || 1);
    const pageSize = Math.max(1, parseInt(b.pageSize || 20, 10) || 20);
    const slice = all.slice((pageNo - 1) * pageSize, pageNo * pageSize);
    return { data: slice, totalPage: Math.max(1, Math.ceil(all.length / pageSize)), pageNo, pageSize, totalCount: all.length };
  };
  H.GetTrendstatistics = async () => {
    let seed = 20261225;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const draws = [];
    for (let i = 0; i < 50; i++) {
      const d = [0, 1, 2].map(() => 1 + Math.floor(rnd() * 6));
      draws.push({ d, sum: d[0] + d[1] + d[2] });
    }
    const resultSumTrend = [];
    for (let n = 3; n <= 18; n++) {
      const hits = draws.filter((x) => x.sum === n).length;
      let gap = 0;
      for (const x of draws) { if (x.sum === n) break; gap++; }
      resultSumTrend.push({ number: String(n), avgCount: +(hits / 50).toFixed(2), notOpenCount: gap });
    }
    let smallCount = 0, equalCount = 0, bigCount = 0;
    for (const x of draws) { if (x.sum <= 9) smallCount++; else if (x.sum <= 11) equalCount++; else bigCount++; }
    const threeSameTrend = [];
    for (let r = 1; r <= 6; r++) threeSameTrend.push({ number: `${r}${r}${r}` });
    const twoSameTrend = [];
    for (let r = 1; r <= 6; r++) for (let o = 1; o <= 6; o++) { if (o !== r) twoSameTrend.push({ number: `${r}${r}${o}` }); }
    return {
      resultSumTrend, smallAndBigTrend: { smallCount, equalCount, bigCount }, threeSameTrend, twoSameTrend,
      list: [], trendList: [], statistics: { totalBet: 0, totalWin: 0, totalCount: 0 }, totalCount: 0,
    };
  };
  H.GetLotteryRankList = async (c) => pg([], c.body || {}, 20);
  H.GetUserRankList = async (c) => pg([], c.body || {}, 20);
  H.GetLotteryResult7Day = async () => ({ list: [], resultList: [], dayList: [] });
  H.GetLongDragon = async (c) => ({
    list: [], longDragonList: [], dragonList: [], typeId: c.body ? c.body.typeID ?? c.body.typeId ?? 0 : 0,
    longDragon: 0, dragonCount: 0, totalCount: 0,
  });
  H.D4GameCancelOrder = async (c) => {
    await me(c);
    return null;
  };

  // ---------- XoSo / FXoSo (Northern/Southern Vietnam lottery interfaces) ----------
  const XOSO_PAGES = (c, extra = {}) => {
    const b = c.body || {};
    return pg([], b, 20);
  };
  H.GetXosoGameBaseData = async () => ({ gameList: [], areaList: [], issueList: [], serviceTime: T.nowStr() });
  H.GetIssueNoList = async (c) => pg([], c.body || {}, 30);
  H.GetXosoResultPageList = async (c) => XOSO_PAGES(c);
  H.GetXosoRecordPageList = async (c) => XOSO_PAGES(c);
  H.AddXosoBetting = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const amount = money(b.amount || 0);
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    if (Number(u.amount || 0) < amount) throw apiErr('Insufficient balance', 1, 1008);
    const next = money(Number(u.amount || 0) - amount);
    await patchUser(u, { amount: next });
    await ctx.addTx(u, 'xoso_bet', -amount, 'XoSo bet', next);
    return { orderId: rid(), amount };
  };
  H.CancelXosoBetOrder = async () => null;
  H.GetXosoAreaPlay = async () => [];
  H.GetXosoAreaPlayOdd = async () => [];
  H.GetXosoGamePlay = H.GetXosoAreaPlay;
  H.GetFXosoIssueNoList = async (c) => pg([], c.body || {}, 30);
  H.GetFXosoAreaPlay = async () => [];
  H.GetFXosoAreaPlayOdd = async () => [];
  H.GetFXosoResultPageList = async (c) => XOSO_PAGES(c);
  H.GetFXosoResult = async (c) => ({ list: [], pageNo: c.body?.pageNo || 1, totalCount: 0 });
  H.GetFXosoRecordPageList = async (c) => XOSO_PAGES(c);
  H.AddFXosoBetting = H.AddXosoBetting;
  H.GetFXosoUserResult = async (c) => XOSO_PAGES(c);
  H.GetXosoResult = H.GetFXosoResult;
  H.GetXosoRecord = H.GetXosoRecordPageList;
  H.XosoBetting = H.AddXosoBetting;
  H.CancelBetOrder = H.CancelXosoBetOrder;

  // ---------- Maintenance / analytics / OtpGrab aux ----------
  H.GetMaintenanceInfo = async () => ({ enabled: false, notifyTip: '', serverTime: T.nowStr(), endTime: T.nowStr() });
  H.ArBuriedPage = async () => null;
  H.OtpGrabCustomerService = async () => 'https://t.me/hgnice_cs';
  H.OtpGrabInflightList = async (c) => {
    if (!c.user) return [];
    const rows = await DB.find('otpGrabOrders', { userId: c.user.userId });
    return rows;
  };
};
