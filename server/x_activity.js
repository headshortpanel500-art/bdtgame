// Activity center handlers: sign-in, daily/weekly rewards, period cards, newbie gift,
// first recharge, point mall, points lottery, turntable, championship, treasure chest.
const T = require('./time');

module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, rid, apiErr } = ctx;

  // ============ Daily sign-in ============
  const SIGN_REWARDS = [
    { day: 1, amount: 50, bouns: 0.5 }, { day: 2, amount: 100, bouns: 1 },
    { day: 3, amount: 150, bouns: 1.5 }, { day: 4, amount: 200, bouns: 2 },
    { day: 5, amount: 300, bouns: 3 }, { day: 6, amount: 500, bouns: 5 },
    { day: 7, amount: 1000, bouns: 10 },
  ];
  function signState(u) {
    return {
      signCount: Number(u.signCount || 0),
      signInSum: money(u.signInSum || 0),
      signDate: u.signDate || '',
      hasSignedToday: u.signDate === ctx.today(),
    };
  }
  async function weeklyRechargeRewards() {
    const row = await DB.findOne('settings', { key: 'sign_recharges' });
    if (row) return row.value;
    const list = SIGN_REWARDS.map((r, i) => ({
      day: r.day, amount: r.amount, bouns: r.bouns,
      rechargeAmount: [100, 200, 300, 500, 1000, 2000, 5000][i],
    }));
    await DB.insert('settings', { key: 'sign_recharges', value: list });
    return list;
  }

  H.GetContinuousSignInRecharges = async (c) => {
    const u = await fresh(c);
    return { signInRechargesList: await weeklyRechargeRewards(), signIn: signState(u) };
  };
  H.GetContinuousSignInRecharges = H.GetContinuousSignInRecharges;
  // alias used by /activity/DailySignIn/Rules & /DailySignIn (frontend name)
  H.GetContinuousSignInRecharges = H.GetContinuousSignInRecharges;
  H['GetContinuousSignInRecharges'] = H.GetContinuousSignInRecharges;
  H.GetContinuousSinInList = async (c) => {
    await me(c);
    const rows = await DB.find('signRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({
      id: r.id, day: r.day, amount: money(r.amount), bouns: money(r.bouns), bonus: money(r.bouns),
      addTime: r.createdAt, createdAt: r.createdAt, signDate: r.createdAt,
    })), c.body, 20);
  };
  H.SetContinuousSinIn = async (c) => {
    const u = await fresh(c);
    const today = ctx.today();
    if (u.signDate === today) throw apiErr('Already checked in today', 1, 9003);
    let count = Number(u.signCount || 0);
    const yest = T.ymd(new Date(Date.now() - 86400000));
    if (u.signDate !== yest) count = 0;
    count = Math.min(count + 1, 7);
    const reward = SIGN_REWARDS[count - 1];
    const nextAmount = money(Number(u.amount || 0) + reward.bouns);
    await patchUser(u, {
      amount: nextAmount, signCount: count, signInSum: money(Number(u.signInSum || 0) + reward.bouns),
      signDate: today,
    });
    await DB.insert('signRecords', { id: rid(), userId: u.userId, day: count, amount: reward.amount, bouns: reward.bouns, createdAt: ctx.nowStr() });
    await ctx.addTx(u, 'sign_in', reward.bouns, `Day ${count} check-in reward`, nextAmount);
    return { amount: reward.bouns, signCount: count, signInSum: money(Number(u.signInSum || 0) + reward.bouns) };
  };
  // frontend real endpoint spelling variants
  H.SetContinuousSignIn = H.SetContinuousSinIn;
  H.GetContinuousSignInList = H.GetContinuousSinInList;

  // ============ Daily / weekly awards & period cards ============
  const DAILY_TASKS = [
    { id: 101, title: 'Daily Task 1: Deposit any amount', awardAmount: 10, targetAmount: 100, type: 'recharge', receiveState: 0 },
    { id: 102, title: 'Daily Task 2: Bet 5 rounds', awardAmount: 15, targetAmount: 500, type: 'bet', receiveState: 0 },
    { id: 103, title: 'Daily Task 3: WinGo turnover 1,000', awardAmount: 20, targetAmount: 1000, type: 'bet', receiveState: 0 },
  ];
  const WEEKLY_TASKS = [
    { id: 201, title: 'Weekly Task 1: Cumulative deposit 5,000', awardAmount: 100, targetAmount: 5000, type: 'recharge', receiveState: 0 },
    { id: 202, title: 'Weekly Task 2: Cumulative bet 50,000', awardAmount: 200, targetAmount: 50000, type: 'bet', receiveState: 0 },
  ];

  async function taskRows(userId, key, base) {
    const done = await DB.find('taskClaims', { userId });
    const claimed = new Set(done.map((x) => String(x.taskId)));
    return base.map((t) => ({ ...t, receiveState: claimed.has(String(t.id)) ? 1 : 0, claimed: claimed.has(String(t.id)) }));
  }
  H.GetDailyAwardList = async (c) => {
    const rows = await taskRows(c.user ? c.user.userId : 0, 'daily', DAILY_TASKS);
    return rows;
  };
  H.GetWeeklyAwardList = async (c) => taskRows(c.user ? c.user.userId : 0, 'weekly', WEEKLY_TASKS);
  H.GetDailyAwardCount = async (c) => {
    const rows = await taskRows(c.user ? c.user.userId : 0, 'daily', DAILY_TASKS);
    return { count: rows.filter((r) => r.receiveState === 0).length, total: rows.length, unReceivedCount: rows.filter((r) => r.receiveState === 0).length };
  };
  H.GetDailyAwardRecordList = async (c) => {
    await me(c);
    const rows = await DB.find('awardRecords', { userId: c.user.userId, kind: 'daily' }, { sort: { id: -1 } });
    return pg(rows.map(formatAwardRecord), c.body, 20);
  };
  H.GetWeeklyAwardRecordList = async (c) => {
    await me(c);
    const rows = await DB.find('awardRecords', { userId: c.user.userId, kind: 'weekly' }, { sort: { id: -1 } });
    return pg(rows.map(formatAwardRecord), c.body, 20);
  };
  function formatAwardRecord(r) {
    return {
      id: r.id, title: r.title || r.remark, awardAmount: money(r.amount), amount: money(r.amount),
      receiveState: 1, status: 1, addTime: r.createdAt, createdAt: r.createdAt, remark: r.remark || '',
    };
  }
  async function claimTask(kind, c, list) {
    const u = await fresh(c);
    const b = c.body || {};
    const taskId = b.id ?? b.taskId ?? b.awardId ?? b.receiveId;
    const task = list.find((t) => String(t.id) === String(taskId)) || list[0];
    if (!task) throw apiErr('Task not found', 1, 9004);
    const exists = await DB.findOne('taskClaims', { userId: u.userId, taskId: task.id });
    if (exists) throw apiErr('Already received', 1, 9005);
    await DB.insert('taskClaims', { id: rid(), userId: u.userId, taskId: task.id, kind, createdAt: ctx.nowStr() });
    await ctx.credit(u, task.awardAmount, 'task_' + kind, `Claim ${kind} task: ${task.title}`);
    await DB.insert('awardRecords', { id: rid(), userId: u.userId, kind, title: task.title, amount: task.awardAmount, createdAt: ctx.nowStr() });
    return null;
  }
  H.ReceiveDailyAward = async (c) => claimTask('daily', c, DAILY_TASKS);
  H.ReceiveWeeklyAward = async (c) => claimTask('weekly', c, WEEKLY_TASKS);
  H.ReceiveAward = async (c) => {
    const b = c.body || {};
    const kind = String(b.awardType || b.type || 'general');
    const amount = Number(b.amount || b.awardAmount || 0);
    if (amount > 0) {
      await ctx.credit(c.user, amount, 'reward', 'Activity reward');
      await DB.insert('awardRecords', { id: rid(), userId: c.user.userId, kind, title: b.title || 'Activity reward', amount, createdAt: ctx.nowStr() });
    }
    return null;
  };
  H.GetActivityCenterTabSort = async () => {
    const row = await DB.findOne('settings', { key: 'activity_tabs' });
    if (row) return row.value;
    const list = [
      { tabKey: 'GiftPack', tabSort: 100 }, { tabKey: 'DailyTask', tabSort: 95 }, { tabKey: 'WeeklyTask', tabSort: 90 },
      { tabKey: 'WeekCard', tabSort: 85 }, { tabKey: 'MonthCard', tabSort: 80 },
    ];
    await DB.insert('settings', { key: 'activity_tabs', value: list });
    return list;
  };
  const PERIOD_CARDS = [
    { id: 1, cardType: 1, cardName: 'Week Card', price: 1000, totalDays: 7, dailyRewardAmount: 200, buyLimit: 1 },
    { id: 2, cardType: 2, cardName: 'Month Card', price: 5000, totalDays: 30, dailyRewardAmount: 400, buyLimit: 1 },
  ];
  function decorateCard(u, card) {
    return {
      ...card, holding: {
        ...card, cardState: 1, totalDays: card.totalDays, takeDayCount: 0, remainRewardAmount: money(card.dailyRewardAmount * card.totalDays),
        canTakeToday: true, dailyRewardAmount: card.dailyRewardAmount, realtimeTaken: false, realtimeRewardAmount: 0,
        days: Array.from({ length: card.totalDays }, (_, i) => ({ dayIndex: i + 1, status: i === 0 ? 3 : 2 })),
      },
    };
  }
  H.GetPeriodCardInfo = async (c) => {
    await me(c);
    const owned = await DB.find('periodCards', { userId: c.user.userId });
    return PERIOD_CARDS.map((card) => decorateCard(c.user, card));
  };
  H.BuyPeriodCard = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const card = PERIOD_CARDS.find((x) => String(x.cardType) === String(b.cardType ?? b.type) || String(x.id) === String(b.cardId ?? b.id)) || PERIOD_CARDS[0];
    if (Number(u.amount || 0) < card.price) throw apiErr('Insufficient balance', 1, 1008);
    await patchUser(u, { amount: money(Number(u.amount) - card.price) });
    await ctx.addTx(u, 'period_card', -card.price, `Buy ${card.cardName}`, Number(u.amount) - card.price);
    await DB.insert('periodCards', { id: rid(), userId: u.userId, cardType: card.cardType, cardName: card.cardName, price: card.price, boughtAt: ctx.nowStr(), takenDays: 0, totalDays: card.totalDays });
    return null;
  };
  H.TakeDailyReward = async (c) => {
    const u = await fresh(c);
    const cardType = c.body.cardType ?? c.body.type ?? 1;
    const card = PERIOD_CARDS.find((x) => String(x.cardType) === String(cardType)) || PERIOD_CARDS[0];
    await ctx.credit(u, card.dailyRewardAmount, 'period_card', `${card.cardName} daily reward`);
    return null;
  };
  H.GetMyPeriodCardRecords = async (c) => {
    await me(c);
    const rows = await DB.find('periodCards', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({ ...r, createDate: Date.parse(r.boughtAt) || Date.now(), addTime: r.boughtAt })), c.body, 20);
  };

  // ============ Newbie gift pack & first recharge ============
  const GIFT_PACKS = [
    { id: 1, giftPackName: 'Newbie Pack 1', rechargeAmount: 100, bonusAmount: 20, giftPackConfigId: 1 },
    { id: 2, giftPackName: 'Newbie Pack 2', rechargeAmount: 500, bonusAmount: 120, giftPackConfigId: 2 },
    { id: 3, giftPackName: 'Newbie Pack 3', rechargeAmount: 1000, bonusAmount: 300, giftPackConfigId: 3 },
  ];
  const FIRST_DEPOSIT = {
    activityStartDate: '2026-01-01 00:00:00',
    firstDepositTimeLiness: '2027-12-31 23:59:59',
    bonusLimit: 5000,
    firstDeposiSendBonust: 50,
    newUserRewardAmount: 10,
    rewardState: 0,
    isAutomaticDistribution: true,
  };
  H.GetGiftPackUserRewardRecord = async (c) => {
    const u = c.user || { userId: 0 };
    const rows = c.user ? await DB.find('firstDepositRewards', { userId: c.user.userId }, { sort: { id: -1 } }) : [];
    const packs = GIFT_PACK_CONFIG.map((g) => ({
      ...g,
      state: g.grandTotalDeposit <= Number(u.totalRecharge || 0) ? 1 : 0,
    }));
    return {
      firstDepositConfig: FIRST_DEPOSIT,
      giftPackConfigAwardList: packs,
      newUserRewardRecordList: rows.map(formatFirstReward),
      giftPackConfigList: packs,
    };
  };
  const GIFT_PACK_CONFIG = [
    { id: 1, registerDays: 7, grandTotalDeposit: 100, configAwardList: [
      { totalValidBet: 500, giveAwayBonus: 20 }, { totalValidBet: 2000, giveAwayBonus: 60 }, { totalValidBet: 5000, giveAwayBonus: 150 },
    ] },
    { id: 2, registerDays: 15, grandTotalDeposit: 500, configAwardList: [
      { totalValidBet: 5000, giveAwayBonus: 88 }, { totalValidBet: 20000, giveAwayBonus: 288 }, { totalValidBet: 50000, giveAwayBonus: 888 },
    ] },
    { id: 3, registerDays: 30, grandTotalDeposit: 1000, configAwardList: [
      { totalValidBet: 20000, giveAwayBonus: 300 }, { totalValidBet: 80000, giveAwayBonus: 1200 }, { totalValidBet: 200000, giveAwayBonus: 3888 },
    ] },
  ];
  function formatFirstReward(r) {
    const totalDeposit = Number(r.totalDeposit ?? r.amount ?? 0);
    const totalBet = Number(r.totalValidBet ?? 0);
    return {
      id: r.id, orderId: r.id, awardAmount: money(r.amount), amount: money(r.amount), optType: r.optType ?? 2,
      state: r.state ?? 0, status: r.state ?? 0, operateState: r.operateState ?? 0,
      registerDays: r.registerDays ?? 7, actualGrandTotalDeposit: money(totalDeposit), actualTotalValidBet: money(totalBet),
      giveAwayBonus: money(r.amount), orderAmount: money(r.amount),
      remark: r.remark || 'First recharge reward',
      addTime: r.createdAt, createdAt: r.createdAt,
    };
  }
  H.ApplyReceiveGiftPackUserReward = async (c) => {
    const u = await fresh(c);
    const id = c.body.orderId ?? c.body.id;
    const row = id ? await DB.findOne('firstDepositRewards', { id, userId: u.userId }) : null;
    if (!row) throw apiErr('Record not found', 1, 9006);
    if (row.state === 1) throw apiErr('Already received', 1, 9005);
    await DB.update('firstDepositRewards', { id: row.id }, { state: 1, optType: 2 });
    await ctx.credit(u, row.amount, 'gift_pack', 'Receive gift pack reward');
    return null;
  };
  H.ApplyFirstCharge = async (c) => {
    const u = await fresh(c);
    const row = await DB.findOne('firstDepositRewards', { userId: u.userId, optType: 1, state: 0 });
    if (!row) throw apiErr('No reward available', 1, 9006);
    await DB.update('firstDepositRewards', { id: row.id }, { optType: 2 });
    return null;
  };
  H.GetNewbieGiftPackage = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const items = GIFT_PACKS.map((g) => ({ ...g, receiveState: 0, canReceive: !!u && Number(u.totalRecharge || 0) >= g.rechargeAmount }));
    return {
      title: 'Newbie gift pack', receivedNumber: 0, totalNumber: items.length,
      description: 'Complete tasks to claim generous newbie rewards', status: 1,
      giftPackList: items, list: items, tiers: items.map((g, i) => ({ tierId: i + 1, ...g })),
      amount: FIRST_DEPOSIT.firstDeposiSendBonust, totalAmount: FIRST_DEPOSIT.bonusLimit, ...FIRST_DEPOSIT,
    };
  };
  H.GetFirstRechargeList = async (c) => {
    const u = c.user ? await fresh(c) : null;
    return [
      { id: 1, rechargeAmount: 100, bonusAmount: 10, state: (u && Number(u.totalRecharge || 0) >= 100) ? 0 : 0, receiveState: 0 },
      { id: 2, rechargeAmount: 500, bonusAmount: 60, state: 0, receiveState: 0 },
      { id: 3, rechargeAmount: 1000, bonusAmount: 150, state: 0, receiveState: 0 },
      { id: 4, rechargeAmount: 5000, bonusAmount: 888, state: 0, receiveState: 0 },
    ];
  };
  H.ReceiveFirstRechargeReward = async (c) => {
    const u = await fresh(c);
    const id = c.body.id ?? c.body.rewardId ?? 1;
    const tiers = { 1: [100, 10], 2: [500, 60], 3: [1000, 150], 4: [5000, 888] };
    const t = tiers[id] || tiers[1];
    if (Number(u.totalRecharge || 0) < t[0]) throw apiErr('Recharge condition not met', 1, 9007);
    const exists = await DB.findOne('firstChargeClaims', { userId: u.userId, id });
    if (exists) throw apiErr('Already received', 1, 9005);
    await DB.insert('firstChargeClaims', { id: rid(), userId: u.userId, rewardId: id, createdAt: ctx.nowStr() });
    await ctx.credit(u, t[1], 'first_recharge', `First recharge tier ${id}`);
    return null;
  };
  H.GetActiveSetting = async () => {
    const row = await DB.findOne('settings', { key: 'active_setting' });
    if (row) return row.value;
    const val = {
      isOpenActivityAward: true, isOpenNewbieGift: true, isOpenDailyTask: true, isOpenWeeklyTask: true,
      isOpenPeriodCard: true, isOpenFirstRecharge: true, isOpenTreasureChest: true, isOpenPointMall: true,
      isOpenTurntable: true, isOpenChampion: true,
      dailyTaskStartTime: '00:00:00', dailyTaskEndTime: '23:59:59',
    };
    await DB.insert('settings', { key: 'active_setting', value: val });
    return val;
  };
  H.GetTreasureChestPopupItems = async () => ({
    list: [
      { id: 1, itemName: 'Balance +৳5', itemType: 1, amount: 5, icon: '' },
      { id: 2, itemName: 'Balance +৳10', itemType: 1, amount: 10, icon: '' },
      { id: 3, itemName: 'Balance +৳20', itemType: 1, amount: 20, icon: '' },
    ],
    count: 0, treasureChestCount: 0,
  });
  H.OpenTreasureChest = async (c) => {
    await me(c);
    const prizes = [5, 10, 20];
    const amount = prizes[Math.floor(Math.random() * prizes.length)];
    await ctx.credit(c.user, amount, 'treasure_chest', 'Treasure chest reward');
    return { amount, awardAmount: amount, itemName: `Balance +৳${amount}` };
  };

  // ============ Point mall ============
  const PRODUCT_TYPES = [
    { typeID: 1, typeName: 'Cash', name: 'Cash' },
    { typeID: 2, typeName: 'Coupon', name: 'Coupon' },
    { typeID: 1000, typeName: 'Treasure', name: 'Treasure' },
  ];
  const PRODUCTS = [
    { id: 1, typeId: 1, productName: 'Redeem ৳5 Balance', productImg: '', integral: 500, stock: 999, grandTotal: 120, productAmount: 5 },
    { id: 2, typeId: 1, productName: 'Redeem ৳10 Balance', productImg: '', integral: 1000, stock: 500, grandTotal: 80, productAmount: 10 },
    { id: 3, typeId: 1, productName: 'Redeem ৳25 Balance', productImg: '', integral: 2500, stock: 200, grandTotal: 40, productAmount: 25 },
    { id: 4, typeId: 1, productName: 'Redeem ৳50 Balance', productImg: '', integral: 5000, stock: 100, grandTotal: 20, productAmount: 50 },
    { id: 5, typeId: 2, productName: '৳20 Recharge Coupon', productImg: '', integral: 1500, stock: 300, grandTotal: 55, productAmount: 20, couponNum: 1 },
    { id: 6, typeId: 2, productName: '৳50 Recharge Coupon', productImg: '', integral: 3500, stock: 150, grandTotal: 30, productAmount: 50, couponNum: 1 },
  ];
  const LOTTERIES = [
    { pointsLotteryID: 1, title: 'Points Treasure #1', productName: '৳100 Balance', prizeAmount: 100, perTicketPoints: 100, status: 1, totalTickets: 100, soldTickets: 26, endTime: '2027-01-31 23:59:59', drawingTime: '2027-02-01 00:00:00', winningNumber: '' },
    { pointsLotteryID: 2, title: 'Points Treasure #2', productName: '৳300 Balance', prizeAmount: 300, perTicketPoints: 200, status: 1, totalTickets: 100, soldTickets: 12, endTime: '2027-02-15 23:59:59', drawingTime: '2027-02-16 00:00:00', winningNumber: '' },
  ];
  const POINT_RULES = [
    { lotteryAmount: 100, exchange_Rate: 1 }, { lotteryAmount: 500, exchange_Rate: 5 },
    { lotteryAmount: 1000, exchange_Rate: 10 }, { lotteryAmount: 5000, exchange_Rate: 50 },
  ];
  const ADDRESSES = async (userId) => {
    const rows = await DB.find('userAddresses', { userId });
    return rows.map((r, i) => {
      const phone = String(r.phone || '');
      const area = String(r.area ?? r.areaCode ?? '').replace('+', '');
      return {
        ...r, addressId: r.id, id: r.id, uid: r.id, name: r.userName || r.name || '', userName: r.userName || r.name || '',
        phone, area, address: r.address || '', region: r.region || '',
        defaultAddress: !!r.defaultAddress || (i === 0 && !rows.some((x) => x.defaultAddress)),
      };
    });
  };

  H.GetProductTypeList = async () => ({ productTypeList: PRODUCT_TYPES });
  H.GetPointMallProductTypes = H.GetProductTypeList;
  H.GetProductList = async (c) => {
    const b = c.body || {};
    const typeId = Number(b.typeId || 0);
    const list = PRODUCTS.filter((p) => !typeId || typeId === 1000 || p.typeId === typeId).map((p) => ({ ...p, productTypes: PRODUCT_TYPES }));
    return pg(list, b, 20);
  };
  H.GetBannerTypeList = async () => ({
    productTypeList: PRODUCT_TYPES, bannerTypeList: [
      { id: 1, bannerType: 1, typeName: 'Point Mall', bannerUrl: 'https://ossimg.hgniceagent.com/bdtgame/banner/Banner_20250609152954s53v.png' },
    ],
  });
  H.GetIntegralLogList = async (c) => {
    await me(c);
    const rows = await DB.find('pointLogs', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({ ...r, addTime: r.createdAt, integral: r.integral, amount: r.integral })), c.body, 20);
  };
  H.GetProductOrderList = async (c) => {
    await me(c);
    const b = c.body || {};
    let rows = await DB.find('productOrders', { userId: c.user.userId }, { sort: { id: -1 } });
    if (b.orderStatus !== undefined && b.orderStatus !== -1 && b.orderStatus !== '' && b.orderStatus !== null) rows = rows.filter((r) => String(r.state) === String(b.orderStatus));
    return pg(rows.map(formatOrder), b, 20);
  };
  H.GetPointsLotteryOrderList = async (c) => {
    await me(c);
    const b = c.body || {};
    const rows = await DB.find('lotteryOrders', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map(formatOrder), b, 20);
  };
  H.GetPointMallOrderList = async (c) => {
    await me(c);
    const rows = await DB.find('productOrders', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map(formatOrder), c.body, 20);
  };
  function formatOrder(r) {
    return {
      id: r.id, orderId: r.id, orderNo: r.orderNo || r.id, orderNumber: r.orderNo || r.id, orderType: r.orderType ?? 1,
      productId: r.productId, productName: r.productName, productImg: r.productImg || '',
      integral: r.integral ?? r.points ?? 0, points: r.points ?? r.integral ?? 0,
      counts: Number(r.counts ?? 1) || 1, count: Number(r.counts ?? 1) || 1,
      amount: money(r.amount ?? r.productAmount), state: r.state ?? 0,
      status: r.state ?? 0, stateName: ['', 'Processing', 'Completed', 'Cancelled'][r.state ?? 0] || 'Processing',
      addTime: r.createdAt, createdAt: r.createdAt, upTime: r.upTime || r.updatedAt || r.createdAt || '',
      remark: r.remark || '', address: r.address || null,
    };
  }
  H.GetProductOrderDetails = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const ordNo = b.orderNumber ?? b.orderNo ?? c.query.orderNumber;
    const id = b.id ?? b.orderId ?? c.query.id;
    let r = null;
    if (ordNo) r = await DB.findOne('productOrders', { userId: u.userId, orderNo: String(ordNo) });
    if (!r && id != null && id !== 0 && id !== '0' && !(typeof id === 'number' && Number.isNaN(id))) {
      r = await DB.findOne('productOrders', { userId: u.userId, id: String(id) });
      if (!r) r = await DB.findOne('productOrders', { userId: u.userId, orderNo: String(id) });
    }
    if (!r) {
      return {
        state: 1, orderId: 0, id: 0, orderNumber: '', orderType: b.orderType ?? 1, productName: '', productImg: '',
        integral: 0, counts: 1, amount: 0, addTime: '', createdAt: '', upTime: '',
      };
    }
    return formatOrder(r);
  };
  H.GetPointsLotteryDetails = async (c) => {
    await me(c);
    const b = c.body || {};
    const id = b.pointLotteryID ?? b.pointsLotteryID ?? b.id;
    const item = LOTTERIES.find((x) => String(x.pointsLotteryID) === String(id)) || LOTTERIES[0];
    const orders = await DB.find('lotteryOrders', {});
    const users = orders.map((o) => ({
      userId: o.userId, userName: o.userName || 'Player', userPhoto: o.userPhoto || '1', isWin: false, addTime: o.createdAt,
      orderInfoList: [{ addTime: o.createdAt, ticketsInfoList: [{ ticketNumber: o.ticketNumber }] }],
    }));
    return { ...item, users, list: [{ ...item, users }] };
  };
  H.GetPointsLotteryList = async (c) => {
    await me(c);
    const b = c.body || {};
    const list = LOTTERIES.map((x) => {
      const orders = [];
      return { ...x, users: [], orderList: orders };
    });
    return pg(list.filter((x) => b.status === undefined || b.status === -1 || x.status === 1), b, 5);
  };
  H.GetPointsLotteryOrderList = async (c) => {
    await me(c);
    const b = c.body || {};
    const rows = await DB.find('lotteryOrders', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map(formatOrder), b, 20);
  };
  H.GetPointLotteryUserAddress = async (c) => {
    await me(c);
    return ADDRESSES(c.user.userId);
  };
  H.GetUserAddress = async (c) => {
    await me(c);
    const rows = await DB.find('userAddresses', { userId: c.user.userId });
    if (!rows.length) return null;
    const r = rows.find((x) => x.defaultAddress) || rows[rows.length - 1];
    const phone = String(r.phone || '');
    let area = String(r.area ?? r.areaCode ?? '');
    const full = area + phone;
    const areaMatch = full.match(/^\+?(\d{1,4})/);
    if (areaMatch) area = areaMatch[1];
    return {
      ...r, addressId: r.id, id: r.id,
      name: r.userName || r.name || '', userName: r.userName || r.name || '',
      phone, area, address: r.address || '', region: r.region || '',
    };
  };
  H.AddPointsLotteryUserAddress = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
    await DB.insert('userAddresses', {
      id, userId: u.userId, uid: id,
      userName: b.userName || b.name || '', name: b.name || b.userName || '',
      phone: b.phone || b.phoneNumber || '', areaCode: b.areaCode || b.area || '', area: b.area || b.areaCode || '',
      address: b.address || b.detail || '', region: b.region || '', defaultAddress: false, createdAt: ctx.nowStr(),
    });
    return { addressId: id, id };
  };
  H.UpdateUserAddress = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.addressId ?? b.id;
    const fields = {
      userName: b.userName ?? b.name ?? '', name: b.name ?? b.userName ?? '',
      phone: b.phone ?? b.phoneNumber ?? '', address: b.address ?? b.detail ?? '',
      region: b.region || '', area: b.area ?? b.areaCode ?? '', areaCode: b.areaCode ?? b.area ?? '',
    };
    let target = id != null ? await DB.findOne('userAddresses', { userId: u.userId, id }) : null;
    if (!target) {
      const rows = await DB.find('userAddresses', { userId: u.userId });
      target = rows[rows.length - 1] || null;
    }
    if (target) {
      await DB.update('userAddresses', { userId: u.userId, id: target.id }, fields);
      return { addressId: target.id, id: target.id };
    }
    const nid = id ?? rid(6);
    await DB.insert('userAddresses', { id: nid, userId: u.userId, uid: nid, ...fields, defaultAddress: true, createdAt: ctx.nowStr() });
    return { addressId: nid, id: nid };
  };
  H.UpdatePointLotteryUserAddress = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.userAddressId ?? b.addressId ?? b.id;
    const fields = {
      userName: b.userName ?? b.name ?? '', name: b.name ?? b.userName ?? '',
      phone: b.phone ?? b.phoneNumber ?? '', address: b.address ?? b.detail ?? '',
      region: b.region || '', area: b.area ?? b.areaCode ?? '', areaCode: b.areaCode ?? b.area ?? '',
    };
    const target = id != null ? await DB.findOne('userAddresses', { userId: u.userId, id: String(id) }) : null;
    if (target) await DB.update('userAddresses', { userId: u.userId, id: target.id }, fields);
    return { addressId: id, id };
  };
  H.DeletePointsLotteryUserAddress = async (c) => {
    const u = await fresh(c);
    const id = c.body.addressId ?? c.body.id;
    await DB.remove('userAddresses', { userId: u.userId, id });
    return null;
  };
  H.SetDefaultPointsLotteryUserAddress = async (c) => {
    const u = await fresh(c);
    const id = c.body.addressId ?? c.body.id;
    const rows = await DB.find('userAddresses', { userId: u.userId });
    for (const r of rows) await DB.update('userAddresses', { userId: u.userId, id: r.id }, { defaultAddress: String(r.id) === String(id) });
    return null;
  };
  H.GetProductRules = async () => POINT_RULES;
  H.GetPointMallState = async (c) => ({ points: c.user ? Number(c.user.points || 0) : 0, integral: c.user ? Number(c.user.points || 0) : 0, isOpenPointMall: true });
  H.GetProductOrder = H.GetProductOrderDetails;
  H.SetProductOrder = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const productId = b.productId ?? b.id;
    const product = PRODUCTS.find((p) => String(p.id) === String(productId)) || PRODUCTS[0];
    const counts = Math.max(1, parseInt(b.counts || 1, 10) || 1);
    const cost = product.integral * counts;
    const points = money(u.points || 0);
    if (points < cost) throw apiErr('Insufficient points', 1, 9008);
    await patchUser(u, { points: money(points - cost) });
    const orderId = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
    let addr = null;
    if (b.addressId) addr = await DB.findOne('userAddresses', { userId: u.userId, id: String(b.addressId) });
    await DB.insert('productOrders', {
      id: orderId, orderNo: orderId, userId: u.userId, productId: product.id, productName: product.productName,
      productImg: product.productImg, integral: product.integral * counts, unitIntegral: product.integral,
      points: product.integral * counts, counts, amount: product.productAmount, orderType: product.typeId,
      state: 1, remark: 'Points redeemed', address: addr ? { ...addr } : null, createdAt: ctx.nowStr(), upTime: ctx.nowStr(),
    });
    await DB.insert('pointLogs', { id: rid(), userId: u.userId, integral: -(product.integral * counts), type: 'redeem', remark: `Redeem ${product.productName}`, createdAt: ctx.nowStr() });
    if (product.typeId === 1) {
      // cash redemption: convert productAmount to balance
      await ctx.credit(u, product.productAmount, 'point_redeem', `Redeem ${product.productName}`);
      await DB.update('productOrders', { id: orderId }, { state: 2, remark: 'Balance credited' });
    }
    return { orderId, id: orderId };
  };
  H.CancelOrderData = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    let o = null;
    if (b.orderNumber != null || b.orderNo != null) {
      o = await DB.findOne('productOrders', { userId: u.userId, orderNo: String(b.orderNumber ?? b.orderNo) });
    }
    const id = b.orderId ?? b.id;
    if (!o && id != null) o = await DB.findOne('productOrders', { userId: u.userId, id: String(id) });
    if (!o) throw apiErr('Order not found', 1, 9009);
    if (o.state !== 1) throw apiErr('Order cannot be cancelled', 1, 9010);
    await DB.update('productOrders', { id: o.id }, { state: 3, upTime: ctx.nowStr() });
    const fresh2 = await fresh(c);
    await patchUser(fresh2, { points: money(Number(fresh2.points || 0) + Number(o.integral || 0)) });
    return null;
  };
  H.JoinPointsLottery = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const item = LOTTERIES.find((x) => String(x.pointsLotteryID) === String(b.pointsLotteryID)) || LOTTERIES[0];
    const count = Math.max(1, parseInt(b.counts || b.count || 1, 10) || 1);
    const cost = item.perTicketPoints * count;
    if (Number(u.points || 0) < cost) throw apiErr('Insufficient points', 1, 9008);
    await patchUser(u, { points: money(Number(u.points || 0) - cost) });
    const out = [];
    for (let i = 0; i < count; i++) {
      const ticketNumber = String(Math.floor(Math.random() * 900000) + 100000);
      const orderId = rid(8);
      await DB.insert('lotteryOrders', {
        id: orderId, orderNo: orderId, userId: u.userId, userName: u.nickName || 'Player', userPhoto: u.userPhoto || '1',
        pointLotteryID: item.pointsLotteryID, productName: item.productName, productImg: '', integral: item.perTicketPoints,
        ticketNumber, state: 1, createdAt: ctx.nowStr(),
      });
      out.push({ ticketNumber, orderId, pointsLotteryID: item.pointsLotteryID });
    }
    await DB.insert('pointLogs', { id: rid(), userId: u.userId, integral: -cost, type: 'lottery', remark: `Join ${item.title}`, createdAt: ctx.nowStr() });
    return out;
  };
  H.ReceiveAllGrandAward = async (c) => {
    await me(c);
    return null;
  };
  H.GetPrize = async (c) => {
    const b = c.body || {};
    return { prizeAmount: 0, prizeName: '', state: 0, ...b };
  };
  H.ReceiveRegisterGift = async (c) => {
    const u = await fresh(c);
    const exists = await DB.findOne('registerGiftClaims', { userId: u.userId });
    if (exists) throw apiErr('Already received', 1, 9005);
    await DB.insert('registerGiftClaims', { id: rid(), userId: u.userId, createdAt: ctx.nowStr() });
    await ctx.credit(u, 5, 'register_gift', 'Register gift reward');
    return null;
  };
  H.ReceiveDownAppReward = async (c) => {
    await me(c);
    return null;
  };
  H.ReceiveReturnAwards = async (c) => {
    await me(c);
    return null;
  };
  H.GetOldReturnNewRechargeAwardInfo = async (c) => {
    await me(c);
    return { returnAwards: [], returnNewRechargeAwards: [], list: [] };
  };
  H.GetRechargeCategoryUsableCoupon = async () => [];
  H.GetInvitationNoAuthCouponByNumber = async () => [];
  H.GetProxyUserInvitationCoupon = async (c) => {
    await me(c);
    const rows = await DB.find('coupons', {});
    return rows;
  };
  H.ReceiveCoupon = async (c) => {
    await me(c);
    const b = c.body || {};
    await DB.insert('coupons', {
      id: rid(), couponNum: rid(4), userId: c.user.userId, amount: money(b.amount || 10), minSpend: money(b.minSpend || 100),
      state: 0, validDays: 30, createdAt: ctx.nowStr(),
    });
    return { couponNum: rid(4), amount: 10 };
  };
  H.ConversionRedpage = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const code = String(b.redpageCode || b.code || b.giftCode || '');
    if (!code) throw apiErr('Please enter gift code', 1, 9011);
    const exists = await DB.findOne('giftClaims', { userId: u.userId, code });
    if (exists) throw apiErr('Gift code already used', 1, 9012);
    await DB.insert('giftClaims', { id: rid(), userId: u.userId, code, createdAt: ctx.nowStr() });
    await ctx.credit(u, Number(b.amount || 10), 'gift_code', `Redeem gift code ${code}`);
    return { amount: Number(b.amount || 10), code };
  };
  H.GetRedpagePageList = async (c) => {
    await me(c);
    const rows = await DB.find('giftClaims', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({ id: r.id, code: r.code, giftCode: r.code, amount: 10, state: 1, addTime: r.createdAt, createdAt: r.createdAt })), c.body, 20);
  };

  // ============ Weekly/daily record center & reward center ============
  H.GetRewardCenterList = async (c) => {
    await me(c);
    const b = c.body || {};
    let rows = await DB.find('awardRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    if (b.rewardType !== undefined && b.rewardType !== null && b.rewardType !== -1) rows = rows.filter((r) => String(r.kind) === String(b.rewardType));
    return pg(rows.map(formatAwardRecord), b, 20);
  };
  H.GetRewardCenterRecordPageList = H.GetRewardCenterList;

  // ============ Turntable ============
  const TT_REWARDS = [
    { id: 1, rewardType: 1, rewardSetting: '0.50', prizePicturesUrl: '' },
    { id: 2, rewardType: 1, rewardSetting: '1.00', prizePicturesUrl: '' },
    { id: 3, rewardType: 1, rewardSetting: '2.00', prizePicturesUrl: '' },
    { id: 4, rewardType: 1, rewardSetting: '5.00', prizePicturesUrl: '' },
    { id: 5, rewardType: 1, rewardSetting: '10.00', prizePicturesUrl: '' },
    { id: 6, rewardType: 1, rewardSetting: '0.20', prizePicturesUrl: '' },
    { id: 7, rewardType: 1, rewardSetting: '20.00', prizePicturesUrl: '' },
    { id: 8, rewardType: 1, rewardSetting: '0.10', prizePicturesUrl: '' },
  ];
  const TT_TASKS = [
    { targetAmount: 100, rotateNum: 1, taskType: 1, rewardSetting: '1 spin' },
    { targetAmount: 500, rotateNum: 2, taskType: 1, rewardSetting: '2 spins' },
    { targetAmount: 1000, rotateNum: 3, taskType: 1, rewardSetting: '3 spins' },
    { targetAmount: 5000, rotateNum: 5, taskType: 1, rewardSetting: '5 spins' },
    { targetAmount: 10000, rotateNum: 10, taskType: 1, rewardSetting: '10 spins' },
  ];
  async function ttState(userId) {
    const row = await DB.findOne('turntable', { userId });
    if (row) return row;
    const val = { userId, sumRotateNum: 3, usedRotateNum: 0, createdAt: ctx.nowStr() };
    await DB.insert('turntable', val);
    return val;
  }
  H.GetTurnTableInfo = async (c) => {
    await me(c);
    return {
      rewardList: TT_REWARDS, vipRating: '0,1,2,3,4,5,6', bindingType: -1,
      taskList: TT_TASKS, activityStartTime: '2026-01-01 00:00:00', activityEndTime: '2027-12-31 23:59:59',
    };
  };
  H.GetTurnTableUserRotateNum = async (c) => {
    const u = await me(c);
    const st = await ttState(u.userId);
    return { sumRotateNum: st.sumRotateNum, surplusRotateNum: Math.max(0, st.sumRotateNum - st.usedRotateNum) };
  };
  H.GetNowdayRechargeAmount = async (c) => {
    await me(c);
    return 0;
  };
  H.GetTurnTableRecord = async (c) => {
    await me(c);
    const rows = await DB.find('turntableRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({ id: r.id, rewardSetting: r.rewardSetting, rewardType: r.rewardType || 1, addTime: r.createdAt, createdAt: r.createdAt })), c.body, 20);
  };
  H.TurnTableDraw = async (c) => {
    const u = await fresh(c);
    const st = await ttState(u.userId);
    const remain = st.sumRotateNum - st.usedRotateNum;
    if (remain <= 0) throw apiErr('No free spins', 1, 905);
    const idx = Math.floor(Math.random() * TT_REWARDS.length);
    const reward = TT_REWARDS[idx];
    await DB.update('turntable', { userId: u.userId }, { usedRotateNum: st.usedRotateNum + 1 });
    await DB.insert('turntableRecords', { id: rid(), userId: u.userId, rewardSetting: reward.rewardSetting, rewardType: reward.rewardType, createdAt: ctx.nowStr() });
    await ctx.credit(u, Number(reward.rewardSetting), 'turntable', 'Turntable reward');
    return { ...reward, index: idx, surplusRotateNum: remain - 1, rewardSetting: reward.rewardSetting };
  };
  H.GetInvitedWheelInfo = async (c) => {
    await me(c);
    return { rewardList: TT_REWARDS, surplusRotateNum: 1, sumRotateNum: 1, vipRating: '0,1,2,3,4,5,6', taskList: [], bindingType: -1 };
  };
  H.SpinInvitedWheel = async (c) => ({ ...TT_REWARDS[0], surplusRotateNum: 0 });
  H.GetUserInvitedWheelWithdrawList = async (c) => pg([], c.body || {}, 20);
  H.SubmitInvitedWheelWithdraw = async () => null;
  H.GetInvitedWheelRules = async () => ({ content: '' });

  // ============ Championship ============
  const CHAMPIONS = [
    { id: 1, championName: 'Weekly Betting Championship', title: 'Weekly Betting Championship', rewardAmount: 50000, startTime: '2026-12-01 00:00:00', endTime: '2026-12-31 23:59:59', state: 1, type: 1, coverUrl: '', remark: 'Bet more to climb the leaderboard' },
    { id: 2, championName: 'WinGo Turnover Race', title: 'WinGo Turnover Race', rewardAmount: 20000, startTime: '2026-12-15 00:00:00', endTime: '2027-01-15 23:59:59', state: 1, type: 2, coverUrl: '', remark: 'Top turnover wins the prize' },
  ];
  H.GetChampionTaskList = async (c) => {
    const b = c.body || {};
    let list = CHAMPIONS;
    if (b.state !== undefined && b.state !== null && b.state !== '' && Number(b.state) !== -1) list = list.filter((x) => Number(x.state) === Number(b.state));
    return pg(list, b, 10);
  };
  H.GetChampionEntrance = async () => ({ list: CHAMPIONS, championList: CHAMPIONS, isOpenChampion: true });
  H.ChampionEntrance = async () => ({ list: CHAMPIONS, championList: CHAMPIONS, isOpenChampion: true });
  H.GetChampionTaskDetail = async (c) => {
    const id = c.body.championId ?? c.body.id ?? c.query.championId;
    const item = CHAMPIONS.find((x) => String(x.id) === String(id)) || CHAMPIONS[0];
    return { ...item, taskList: [], ranking: [], userTask: null, joinState: 0, myRank: 0, myAmount: 0 };
  };
  H.JoinChampionTask = async (c) => {
    await me(c);
    const b = c.body || {};
    const championId = b.championId ?? b.id ?? 1;
    const exists = await DB.findOne('championJoins', { userId: c.user.userId, championId });
    if (!exists) await DB.insert('championJoins', { id: rid(), userId: c.user.userId, championId, createdAt: ctx.nowStr() });
    return null;
  };
  H.GetTop10ChampionTaskDataUserList = async (c) => {
    const rows = [];
    return pg(rows, c.body || {}, 10);
  };
  H.GetMyChampionTaskList = async (c) => {
    await me(c);
    const b = c.body || {};
    const rows = await DB.find('championJoins', { userId: c.user.userId }, { sort: { id: -1 } });
    const list = rows.map((r) => {
      const ch = CHAMPIONS.find((x) => String(x.id) === String(r.championId)) || CHAMPIONS[0];
      return { ...ch, joinTime: r.createdAt, createdAt: r.createdAt, myRank: 0, myReward: 0, state: 1 };
    });
    return pg(list, b, 10);
  };
  H.GetActivityDetails = async (c) => {
    const b = c.body || {};
    const id = b.bannerId ?? b.id ?? b.activityId ?? c.query.id ?? c.query.bannerId;
    const list = (await DB.findOne('settings', { key: 'GetActivityList' }))?.value?.list || [];
    const item = list.find((x) => String(x.bannerID) === String(id)) || list[0] || {};
    return {
      id: item.bannerID, bannerID: item.bannerID, title: item.bannerTitle || 'Activity', bannerTitle: item.bannerTitle,
      coverUrl: item.bannerUrl || '', bannerUrl: item.bannerUrl || '', jumpType: item.jumpType ?? 1,
      contents: item.contents || '', img: item.contents || '', accessAuthType: item.accessAuthType ?? 0,
    };
  };
  H.GetActivityDetail = H.GetActivityDetails;
};
