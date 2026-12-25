// StrongBox (safe / interest vault) and Super Jackpot handlers.
module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, apiErr } = ctx;

  // ---- vault config stored in settings.safe_config ----
  const DEFAULT_SAFE = {
    dayShareRate: 0.05,
    shareAmount: 1000,
    shareTime: 1,
    maxSafeAmount: 1000000,
    safeTotalAmount: 50000000,
    isOpenNewSetting: '1',
  };
  async function safeCfg() {
    const row = await DB.findOne('settings', { key: 'safe_config' });
    if (row) return row.value;
    await DB.insert('settings', { key: 'safe_config', value: DEFAULT_SAFE });
    return DEFAULT_SAFE;
  }

  H.GetSafeInfo = async (c) => {
    const cfg = await safeCfg();
    const u = c.user ? await fresh(c) : null;
    const safeAmount = money(u ? u.safeAmount || 0 : 0);
    return {
      ...cfg,
      safeAmount,
      safeEarnings: money(safeAmount * cfg.dayShareRate),
      willSafeEarnings: money(safeAmount * cfg.dayShareRate),
      userDayShareRate: cfg.dayShareRate,
      safeBoxCodeAmount: 0,
    };
  };

  H.GetSafeAmount = async (c) => {
    const u = await fresh(c);
    const cfg = await safeCfg();
    const safeAmount = money(u.safeAmount || 0);
    return {
      balance: safeAmount,
      dayShareRate: cfg.dayShareRate,
      safeEarnings: money(safeAmount * cfg.dayShareRate),
    };
  };

  H.GetSafeUserAmount = async (c) => {
    const u = await fresh(c);
    return { balance: Number(u.amount || 0), amountOfCode: 0, amount: Number(u.amount || 0).toFixed(2) };
  };

  async function safeLog(u, type, amount, remark) {
    await DB.insert('safeLogs', {
      id: ctx.rid(), userId: u.userId, type, amount: money(amount), remark,
      createdAt: ctx.nowStr(), addTime: ctx.nowStr(), createTime: ctx.nowStr(),
    });
  }

  H.SetSafeInto = async (c) => {
    const u = await fresh(c);
    const cfg = await safeCfg();
    const amount = money(c.body.amount);
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    if (cfg.isOpenNewSetting === '1' && Number(c.body.amount) % cfg.shareAmount !== 0) {
      // multiples of shareAmount only when slider used; allow anyway but reject below min
    }
    if (Number(u.amount || 0) < amount) throw apiErr('Insufficient balance', 1, 1008);
    await patchUser(u, { amount: money(Number(u.amount) - amount), safeAmount: money(Number(u.safeAmount || 0) + amount) });
    await ctx.addTx(u, 'safe_in', -amount, 'Transfer in to StrongBox', Number(u.amount) - amount);
    await safeLog(u, 'in', amount, 'Transfer in');
    return { amount: amount.toFixed(2), balance: money(Number(u.amount) - amount) };
  };

  H.SetSafeBack = async (c) => {
    const u = await fresh(c);
    const amount = money(c.body.amount);
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    if (Number(u.safeAmount || 0) < amount) throw apiErr('Insufficient safe balance', 1, 1008);
    await patchUser(u, { amount: money(Number(u.amount || 0) + amount), safeAmount: money(Number(u.safeAmount) - amount) });
    await ctx.addTx(u, 'safe_out', amount, 'Transfer out of StrongBox', Number(u.amount) + amount);
    await safeLog(u, 'out', amount, 'Transfer out');
    return { amount: amount.toFixed(2), balance: money(Number(u.amount) + amount) };
  };

  H.GetSafeList = async (c) => {
    await me(c);
    const logs = await DB.find('safeLogs', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(logs, c.body, 20);
  };

  H.GetSafeLogList = async (c) => {
    await me(c);
    const b = c.body || {};
    let logs = await DB.find('safeLogs', { userId: c.user.userId }, { sort: { id: -1 } });
    if (b.type !== undefined && b.type !== null && b.type !== '') logs = logs.filter((x) => String(x.type) === String(b.type));
    return pg(logs, b, 20);
  };

  // ---- Super Jackpot ----
  H.GetGrandAwardPageList = async (c) => {
    await me(c);
    const rows = await DB.find('grandAwards', {}, { sort: { id: -1 } });
    const list = rows.map((r) => ({
      id: r.id, awardAmount: money(r.awardAmount), multiple: r.multiple || 0, gameName: r.gameName || 'Super Jackpot',
      receiveState: r.receiveState || 0, receiveTime: r.receiveTime || '', createdAt: r.createdAt || '',
      userName: r.userName || 'Player', userPhoto: r.userPhoto || '1',
    }));
    return pg(list, c.body, 20);
  };

  H.GetHomeGrandAwardPageList = async (c) => {
    const rows = await DB.find('grandAwardHistory', {}, { sort: { id: -1 } });
    const list = rows.map((r) => ({
      id: r.id, userName: r.userName || 'Player', userId: r.userId || 0, userPhoto: r.userPhoto || '1',
      gameName: r.gameName || 'Super Jackpot', multiple: r.multiple || 0, winAmount: money(r.winAmount),
      addTime: r.createdAt || '', createdAt: r.createdAt || '',
    }));
    return pg(list, c.body, 20);
  };

  H.GetGrandAwardConfigList = async () => {
    const rule = [
      { multipleName: '1-10', betAmountName: '10-100', awardAmount: 1000 },
      { multipleName: '11-20', betAmountName: '100-1000', awardAmount: 5000 },
      { multipleName: '21-50', betAmountName: '1000-5000', awardAmount: 20000 },
      { multipleName: '51-100', betAmountName: '5000-10000', awardAmount: 50000 },
      { multipleName: '101+', betAmountName: '10000-50000', awardAmount: 100000 },
    ];
    return rule;
  };

  H.ReceiveGrandAward = async (c) => {
    await me(c);
    const b = c.body || {};
    const row = await DB.findOne('grandAwards', { id: b.id ?? b.orderId });
    if (!row || row.userId !== c.user.userId) throw apiErr('No reward found', 1, 9001);
    if (row.receiveState === 1) throw apiErr('Already received', 1, 9002);
    await DB.update('grandAwards', { id: row.id }, { receiveState: 1, receiveTime: ctx.nowStr() });
    await ctx.credit(c.user, row.awardAmount, 'jackpot', 'Super Jackpot reward');
    return null;
  };
  H.ThirdGameReceiveGrandPrizeReward = H.ReceiveGrandAward;

  H.GetThirdGameAwardsRecordPageList = async (c) => {
    await me(c);
    const b = c.body || {};
    const rows = await DB.find('grandAwardHistory', {}, { sort: { id: -1 } });
    return pg(rows.map((r) => ({
      id: r.id, userName: r.userName || 'Player', userPhoto: r.userPhoto || '1', gameName: r.gameName || 'Super Jackpot',
      multiple: r.multiple || 0, winAmount: money(r.winAmount), addTime: r.createdAt || '',
    })), b, 20);
  };
  H.GetThirdGameRewardsRecordPageList = async (c) => {
    await me(c);
    const rows = await DB.find('grandAwards', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({
      id: r.id, awardAmount: money(r.awardAmount), multiple: r.multiple || 0, gameName: r.gameName || 'Super Jackpot',
      receiveState: r.receiveState || 0, receiveTime: r.receiveTime || '', addTime: r.createdAt || '',
    })), c.body, 20);
  };
  H.GetReWordConfigList = H.GetGrandAwardConfigList;
};
