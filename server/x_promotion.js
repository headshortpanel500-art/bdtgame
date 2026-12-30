// Promotion / referral / team / commission / VIP / registration handlers.
const T = require('./time');

module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, rid, apiErr, siteOrigin } = ctx;

  // ============ Registration ============
  H.Register = async (c) => {
    const b = c.body || {};
    const phone = String(b.phone || b.mobile || b.number || b.username || '').replace(/^\+?880/, '');
    const pwd = String(b.pwd || b.password || '');
    if (!/^1\d{9,11}$/.test(phone)) throw apiErr('Invalid mobile number', 1, 1101);
    if (pwd.length < 6) throw apiErr('Password must be at least 6 characters', 1, 1102);
    const username = '880' + phone;
    if (await DB.findOne('users', { username })) throw apiErr('Account already exists', 1, 1103);
    const salt = rid(8);
    const pwdHash = require('crypto').createHash('sha256').update(salt + ':' + pwd).digest('hex');
    const users = await DB.find('users', {});
    const userId = users.reduce((m, u) => Math.max(m, Number(u.userId) || 0), 10000) + 1;
    const inviteCode = String(b.inviteCode || b.invitationCode || '');
    const parent = inviteCode ? await DB.findOne('users', { inviteCode }) : null;
    const user = {
      userId, username, phone, areaCode: String(b.areaCode || '+880'), numberType: '880', pwdHash, salt,
      nickName: 'User' + phone.slice(-4), userPhoto: '1', amount: 0, usdAmount: 0, points: 0, vipLevel: 0, vipExp: 0,
      inviteCode: phone, parentUserId: parent ? parent.userId : 0, parentInviteCode: parent ? parent.inviteCode : '',
      parentChain: parent ? [...(parent.parentChain || []), parent.userId].slice(-6) : [],
      email: '', useLanguage: 'en', loginFailCount: 0, unRead: 0, status: 1,
      createdAt: ctx.nowStr(), lastLoginTime: ctx.nowStr(), userLoginDate: ctx.today(),
    };
    await DB.insert('users', user);
    // Mirror new mobile registrations into the admin panel's MongoDB user directory.
    try {
      const adminBase = process.env.ADMIN_API_URL || 'http://127.0.0.1:4000';
      const resp = await fetch(adminBase.replace(/\/$/, '') + '/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '0' + phone.replace(/^0/, ''), password: pwd, name: user.nickName }),
        signal: AbortSignal.timeout(3000),
      });
      if (!resp.ok && resp.status !== 409) {
        console.error('[admin-sync] register mirror failed', resp.status, (await resp.text()).slice(0, 120));
      }
    } catch (e) {
      console.error('[admin-sync] register mirror failed:', String(e.message || e));
    }
    const authMod = require('./auth');
    const tokens = await authMod.issueTokens(user);
    return {
      ...authMod.loginData(user, tokens), userId, username, number: phone,
      inviteCode: user.inviteCode, token: tokens.token, tokenHeader: 'Bearer ', refreshToken: tokens.refreshToken,
    };
  };

  // ============ Promotion ============
  function typeList() {
    return [
      { type: -1, typeName: 'All', typeNameCode: 0, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 1, typeName: 'Invitation Bonus', typeNameCode: 1, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 2, typeName: 'Team Commission', typeNameCode: 2, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 3, typeName: 'Subordinate Rebate', typeNameCode: 3, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 4, typeName: 'Betting Rebate', typeNameCode: 4, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 5, typeName: 'Daily Commission', typeNameCode: 5, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 6, typeName: 'Team Partner', typeNameCode: 6, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 7, typeName: 'Weekly Bonus', typeNameCode: 7, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
    ];
  }
  H.PromotionMytem = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const b = c.body || {};
    const rows = u ? await DB.find('users', { parentUserId: u.userId }) : [];
    const list = rows.map((s, i) => ({
      userID: s.userId, userId: s.userId, nickName: s.nickName || ('User' + s.userId), userPhoto: s.userPhoto || '1',
      lv: 1, level: 1, userState: 1, status: 1, rebateAmount: money(s.totalRebate || 0), betRebateAmount: money(s.totalRebate || 0),
      rechargeAmount: money(s.totalRecharge || 0), registerTime: s.createdAt || '', createdAt: s.createdAt || '',
    }));
    return pg(list, b, 20);
  };
  H.PromotionTutorial = async () => ({
    rebateratelist: [
      { title: 'Level 1', rate: '35%', content: '35% of the valid betting amount of level-1 subordinates' },
      { title: 'Level 2', rate: '25%', content: '25% of the valid betting amount of level-2 subordinates' },
      { title: 'Level 3', rate: '15%', content: '15% of the valid betting amount of level-3 subordinates' },
    ],
    dianzilist: [
      { title: 'Level 1', rate: '0.8%' }, { title: 'Level 2', rate: '0.5%' }, { title: 'Level 3', rate: '0.3%' },
    ],
    shixunlist: [{ title: 'Level 1', rate: '0.8%' }, { title: 'Level 2', rate: '0.5%' }],
    tiyulist: [{ title: 'Level 1', rate: '0.5%' }, { title: 'Level 2', rate: '0.3%' }],
    chesslist: [{ title: 'Level 1', rate: '0.5%' }, { title: 'Level 2', rate: '0.3%' }],
  });
  H.GetTotalRebateRules = async (c) => {
    await me(c);
    const data = await H.PromotionTutorial();
    return { ...data };
  };
  H.GetUrlAddress = async (c) => {
    const u = c.user || {};
    const code = u.inviteCode || '';
    const base = siteOrigin(c);
    const url = `${base}/#/register?inviteCode=${code}`;
    return {
      url, inviteUrl: url, invitationLink: url, invitationCode: code, shareUrl: url,
      androidUrl: '', iosUrl: '', pwaUrl: url, code,
    };
  };
  H.NewPromotion = async (c) => {
    const u = c.user || {};
    return {
      inviteCode: u.inviteCode || '', invitationCode: u.inviteCode || '',
      url: `${siteOrigin(c)}/#/register?inviteCode=${u.inviteCode || ''}`,
    };
  };
  H.GetInviteCode = async (c) => ({ inviteCode: (c.user && c.user.inviteCode) || '' });

  function promoRecordRows(rows) {
    return rows.map((r) => ({
      id: r.id, userId: r.userId || r.childUserId || 0, childUserId: r.childUserId || 0,
      userName: r.userName || '', userPhoto: r.userPhoto || '1', level: r.level || 1, lv: r.level || 1,
      amount: money(r.amount), commission: money(r.amount), rewardAmount: money(r.amount),
      betAmount: money(r.betAmount || r.amount), rechargeAmount: money(r.rechargeAmount || r.amount),
      type: r.type || 2, status: r.status ?? 1, remark: r.remark || '',
      addTime: r.createdAt, createdAt: r.createdAt, settleTime: r.createdAt,
    }));
  }
  async function pushPromoRecord(userId, patch) {
    await DB.insert('promotionRecords', { id: rid(), userId, createdAt: ctx.nowStr(), ...patch });
  }

  H.GetPromotionRecord = async (c) => {
    await me(c);
    const rows = await DB.find('promotionRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(promoRecordRows(rows), c.body || {}, 20);
  };
  H.GetSubordinateList = async (c) => {
    await me(c);
    const rows = await DB.find('users', { parentUserId: c.user.userId });
    const b = c.body || {};
    const list = rows.map((u) => ({
      id: u.userId, userId: u.userId, userName: u.nickName || ('User' + u.userId), userPhoto: u.userPhoto || '1',
      level: 1, registerTime: u.createdAt, createdAt: u.createdAt, totalRecharge: money(u.totalRecharge),
      totalBet: 0, commission: 0, status: 1,
    }));
    return pg(list, b, 20);
  };
  H.GetCommissionDetails = async (c) => {
    await me(c);
    const u = await fresh(c);
    const rows = await DB.find('commissionRecords', { userId: u.userId }, { sort: { id: -1 } });
    const b = c.body || {};
    const dateStr = String(b.date || ctx.nowStr()).slice(0, 10);
    const items = [
      { type: 1, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
      { type: 2, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
      { type: 3, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
      { type: 4, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
      { type: 5, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
      { type: 6, children_LotteryAmount_Users: 0, rebateLevel: 5, children_LotteryAmount: 0, rebateAmount: 0, rebateWhereItemDetails: [1, 2, 3, 4, 5].map((lv) => ({ levelId: lv, children_LotteryAmount: 0, rebateRate: 35, rebateAmount: 0 })) },
    ];
    const totalRebate = rows.reduce((s, r) => s + Number(r.amount || 0), 0);
    return {
      settlementTime: `${dateStr} 02:00:00`, time: `${dateStr} 02:00:00`, date: dateStr,
      children_LotteryAmount_Users: 0, children_LotteryAmount: '0.00', rebateAmount_Last: money(totalRebate),
      rebateWhereItems: items, children_LotteryAmount_Users_All: 0,
      list: rows.map((r) => ({ id: r.id, commission: money(r.amount), amount: money(r.amount), type: r.type || 2, level: r.level || 1, createdAt: r.createdAt, addTime: r.createdAt })),
    };
  };
  H.GetCommissionDetail = H.GetCommissionDetails;
  H.GetTeamReport = async (c) => {
    await me(c);
    const rows = await DB.find('promotionRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(promoRecordRows(rows), c.body || {}, 20);
  };
  H.GetTeamDayReport = async (c) => {
    const u = await fresh(c);
    const subs = await DB.find('users', { parentUserId: u.userId });
    const recharges = await DB.find('recharges', {});
    const bets = await DB.find('bets', {});
    const betAmountSum = bets.reduce((s, x) => s + Number(x.amount || 0), 0);
    const list = subs.map((s) => ({
      userId: s.userId, userID: s.userId, nickName: s.nickName || ('User' + s.userId), userPhoto: s.userPhoto || '1',
      lv: 1, level: 1, rechargeAmount: money(s.totalRecharge || 0), lotteryAmount: 0, betAmount: 0,
      rebateAmount: money(s.totalRebate || 0), searchTime: s.createdAt || ctx.nowStr(),
      registerTime: s.createdAt || '', createdAt: s.createdAt || '', userState: 1, status: 1,
    }));
    const stats = {
      betCountSum: bets.length, betAmountSum: money(betAmountSum),
      firstRecahrgeCount: 0, firstRecahrgeAmountSum: 0,
      recahrgeCount: recharges.length, recahrgeAmountSum: money(recharges.reduce((s, x) => s + Number(x.amount || 0), 0)),
      rebateAmountSum: money(u.totalRebate || 0), teamCount: subs.length,
      totalBetAmount: money(betAmountSum), totalRechargeAmount: money(Number(u.totalRecharge || 0)),
    };
    return { ...pg(list, c.body || {}, 20), ...stats, data: stats };
  };
  H.TeamDayReport = H.GetTeamDayReport;
  H.GetMyPromotion = async (c) => {
    const u = await fresh(c);
    const subs = await DB.find('users', { parentUserId: u.userId });
    return {
      inviteCode: u.inviteCode || '', invitationCode: u.inviteCode || '',
      inviteUrl: `${siteOrigin(c)}/#/register?inviteCode=${u.inviteCode || ''}`,
      subordinateCount: subs.length, teamCount: subs.length, totalCommission: money(u.totalCommission || 0),
      totalRebate: money(u.totalRebate || 0), todayCommission: 0, todayRebate: 0,
      commissionAmount: money(u.totalCommission || 0), teamAmount: 0, childCount: subs.length,
    };
  };
  H.GetPromotion = H.GetMyPromotion;
  H.Promotion = H.GetMyPromotion;
  H.GetPartnerRewards = async (c) => {
    const u = await fresh(c);
    return {
      configAmount: 100, totalAmount: money(u.totalCommission || 0), invitationCode: u.inviteCode || '',
      effectiveQuantity: 0, numberOfInvitations: 0, days: '30',
      items: [
        { type: 1, title: 'Invite 1 friend', amount: 20, status: 0, description: 'Invite 1 friend to register' },
        { type: 2, title: 'Invite 3 friends', amount: 100, status: 0, description: 'Invite 3 friends to register' },
        { type: 3, title: 'Invite 10 friends', amount: 500, status: 0, description: 'Invite 10 friends to register' },
      ],
      list: [],
    };
  };
  H.GetPartnerRewardsDeatilList = async (c) => {
    await me(c);
    const rows = await DB.find('partnerRewards', { userId: c.user.userId }, { sort: { id: -1 } });
    return pg(rows.map((r) => ({
      id: r.id, rewardAmount: money(r.amount), amount: money(r.amount), status: r.status ?? 0,
      remark: r.remark || '', addTime: r.createdAt, createdAt: r.createdAt,
    })), c.body || {}, 20);
  };
  H.GetPartnerRewardsDetailList = H.GetPartnerRewardsDeatilList;
  H.GetAgentServiceList = async (c) => {
    const list = [
      { id: 1, name: 'Telegram', account: '@hgnice_agent', url: 'https://t.me/hgnice_agent', icon: '' },
      { id: 2, name: 'WhatsApp', account: '+8801700000000', url: 'https://wa.me/8801700000000', icon: '' },
    ];
    const b = c.body || {};
    return { list, pageNo: b.pageNo || 1, pageSize: 20, totalCount: list.length, totalPage: 1 };
  };
  H.GetCustomerServiceList = H.GetCustomerServiceList || (async () => ({ list: [], pageNo: 1, pageSize: 20, totalCount: 0, totalPage: 1 }));

  // ============ Invitation bonus tasks ============
  const INVITE_TASKS = [
    { id: 1, taskPeople: 1, taskRechargePeople: 0, taskAmount: 20, rechargeAmount: 0, rewardAmount: 20 },
    { id: 2, taskPeople: 3, taskRechargePeople: 0, taskAmount: 100, rechargeAmount: 0, rewardAmount: 100 },
    { id: 3, taskPeople: 3, taskRechargePeople: 1, taskAmount: 300, rechargeAmount: 100, rewardAmount: 300 },
    { id: 4, taskPeople: 10, taskRechargePeople: 3, taskAmount: 500, rechargeAmount: 500, rewardAmount: 500 },
  ];
  async function taskRowsNow(c) {
    const u = c.user ? await fresh(c) : null;
    const subs = u ? await DB.find('users', { parentUserId: u.userId }) : [];
    const claimed = u ? await DB.find('inviteTaskClaims', { userId: u.userId }) : [];
    const claimMap = new Map(claimed.map((x) => [String(x.taskId), x]));
    const efficientPeople = subs.length;
    const rechargePeople = subs.filter((s) => Number(s.totalRecharge || 0) > 0).length;
    return INVITE_TASKS.map((t) => {
      const cl = claimMap.get(String(t.id));
      const isFinshed = efficientPeople >= t.taskPeople && rechargePeople >= t.taskRechargePeople;
      return {
        id: t.id, taskID: t.id, taskName: `Invite ${t.taskPeople} friends${t.taskRechargePeople ? ` (${t.taskRechargePeople} recharge)` : ''}`,
        taskPeople: t.taskPeople, taskRechargePeople: t.taskRechargePeople, taskAmount: t.taskAmount,
        rechargeAmount: t.rechargeAmount, awardAmount: t.taskAmount, rewardAmount: t.taskAmount, targetCount: t.taskPeople,
        efficientPeople, rechargePeople, isFinshed: isFinshed ? 1 : 0, isReceive: cl ? 1 : 0,
        state: cl ? 1 : 0, receiveState: cl ? 1 : 0, progress: efficientPeople, currentCount: efficientPeople,
        beginDate: '2026-01-01 00:00:00', endDate: '2027-12-31 23:59:59', startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59',
      };
    });
  }
  H.GetTaskList = async (c) => {
    const taskList = await taskRowsNow(c);
    return { taskList, list: taskList, totalCount: taskList.length };
  };
  H.GetCurrentActivityTasks = async (c) => {
    const taskList = await taskRowsNow(c);
    return { taskList, list: taskList, totalCount: taskList.length };
  };
  H.GetInvitationBonusInfo = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const subs = u ? await DB.find('users', { parentUserId: u.userId }) : [];
    return {
      inviteCount: subs.length, validInviteCount: subs.length, rewardAmount: money(u ? u.inviteReward || 0 : 0),
      totalReward: money(u ? u.inviteReward || 0 : 0), totalInvite: subs.length, invitationCode: u ? u.inviteCode : '',
      inviteUrl: u ? `${siteOrigin(c)}/#/register?inviteCode=${u.inviteCode}` : '',
      activityStartDate: '2026-01-01 00:00:00', activityEndDate: '2027-12-31 23:59:59', ruleContent: '',
    };
  };
  H.GetVipUsers = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const lvl = u ? Number(u.vipLevel || 0) : 0;
    const exp = u ? Number(u.vipExp || 0) : 0;
    const nextUp = [0, 1000, 5000, 20000, 50000, 100000, 300000, 600000, 1000000, 2000000, 5000000][Math.min(lvl + 1, 10)];
    return {
      vipLevel: lvl, vipExperience: exp, exp, level: lvl, vipName: 'VIP' + lvl,
      nextLevelExp: nextUp, currentExp: exp, upgrade: nextUp, nextLevel: lvl + 1,
      remainExp: Math.max(0, nextUp - exp), totalRecharge: u ? money(u.totalRecharge) : 0, totalBet: 0,
      isVip: lvl > 0, vipList: vipLevels(), levelList: vipLevels(),
    };
  };

  // ============ VIP ============
  function vipLevels() {
    const rates = [
      [0.008, 0.005, 0.003, 0.002, 0.001],
      [0.009, 0.006, 0.004, 0.0025, 0.0012],
      [0.010, 0.007, 0.0045, 0.003, 0.0015],
      [0.012, 0.008, 0.005, 0.0035, 0.002],
      [0.014, 0.009, 0.006, 0.004, 0.0025],
      [0.016, 0.010, 0.007, 0.0045, 0.003],
      [0.018, 0.012, 0.008, 0.005, 0.0035],
      [0.020, 0.014, 0.009, 0.006, 0.004],
      [0.022, 0.016, 0.010, 0.007, 0.0045],
      [0.025, 0.018, 0.012, 0.008, 0.005],
    ];
    return rates.map((r, i) => ({
      id: i + 1, level: i + 1, vipLevel: i + 1, lv: i + 1, name: 'VIP ' + (i + 1),
      electronic: r[0], realPerson: r[1], lottery: r[2], sport: r[3], chess: r[4],
      electronicRate: r[0], realPersonRate: r[1], lotteryRate: r[2], sportRate: r[3], chessRate: r[4],
      upAmount: [0, 1000, 5000, 20000, 50000, 100000, 300000, 600000, 1000000, 2000000][i],
      upgradeAmount: [0, 1000, 5000, 20000, 50000, 100000, 300000, 600000, 1000000, 2000000][i],
      weekReward: [0, 10, 50, 100, 200, 500, 1000, 2000, 5000, 10000][i],
      monthReward: [0, 50, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000][i],
      rebateRate: r[0], state: 1, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59',
    }));
  }
  const VIP_AMOUNTS = [0, 1000, 5000, 20000, 50000, 100000, 300000, 600000, 1000000, 2000000, 5000000];
  H.GetVipUserLevelDetail = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const lvl = u ? Number(u.vipLevel || 0) : 0;
    const exp = u ? Number(u.vipExp || 0) : 0;
    return Array.from({ length: 10 }, (_, i) => {
      const id = i + 1;
      const upgrade = VIP_AMOUNTS[id];
      return {
        id, vipName: 'VIP' + id, amount: VIP_AMOUNTS[id], upgrade,
        currentExp: Math.min(exp, upgrade), maxExp: upgrade,
        status: lvl > id ? 2 : lvl === id ? 1 : 0, state: lvl >= id ? 1 : 0,
        weekReward: [10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000][i],
        monthReward: [50, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000][i],
        cashbackRate: +(0.008 + i * 0.001).toFixed(3),
      };
    });
  };
  H.GetListVipLevel = async (c) => {
    const b = c.body || {};
    const lvl = Math.max(1, Math.min(10, Number(b.vipLevel || 1)));
    const rates = [0.3, 0.5, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5];
    return Array.from({ length: 10 }, (_, i) => ({
      id: i + 1, vipLevel: i + 1, vipName: 'VIP' + (i + 1), rate: rates[i], balance: 0, integral: 0,
      weekReward: [10, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000][i],
      monthReward: [50, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000][i],
      state: i + 1 <= lvl ? 1 : 0, totalAmount: VIP_AMOUNTS[i + 1], amount: VIP_AMOUNTS[i + 1],
    }));
  };
  H.GetAllVipLevelList = async () => vipLevels();
  H.GetListVipUserRewards = async (c) => {
    const b = c.body || {};
    const lvl = Math.max(1, Math.min(10, Number(b.vipLevel || 1)));
    const v = vipLevels()[lvl - 1];
    return [
      { id: lvl * 10 + 1, rewardType: 1, rate: 0, integral: 0, balance: v.weekReward, amount: v.weekReward, title: 'Weekly reward', receiveState: 0, state: 0 },
      { id: lvl * 10 + 2, rewardType: 2, rate: 0, integral: 0, balance: v.monthReward, amount: v.monthReward, title: 'Monthly reward', receiveState: 0, state: 0 },
      { id: lvl * 10 + 3, rewardType: 3, rate: v.electronicRate * 100, integral: 0, balance: 0, title: 'Slots rebate', receiveState: 1, state: 1 },
      { id: lvl * 10 + 4, rewardType: 4, rate: v.realPersonRate * 100, integral: 0, balance: 0, title: 'Casino rebate', receiveState: 1, state: 1 },
      { id: lvl * 10 + 5, rewardType: 5, rate: v.lotteryRate * 100, integral: 0, balance: 0, title: 'Lottery rebate', receiveState: 1, state: 1 },
    ];
  };
  H.GetVipUserLevelDetail_old = async (c) => {
    const u = c.user ? await fresh(c) : null;
    const lvl = u ? Number(u.vipLevel || 0) : 0;
    const cur = vipLevels()[Math.min(lvl, 9)];
    const next = vipLevels()[Math.min(lvl + 1, 9)];
    return {
      ...cur, vipLevel: lvl, vipExperience: u ? Number(u.vipExp || 0) : 0,
      nextLevel: lvl + 1, nextLevelExp: next.upgradeAmount, currentLevelExp: cur.upgradeAmount,
      remainExp: Math.max(0, next.upgradeAmount - (u ? Number(u.vipExp || 0) : 0)), rebateRate: cur.rebateRate,
      weekRewardState: 0, monthRewardState: 0,
    };
  };
  H.GetPageListVipUserRecord = async (c) => {
    await me(c);
    const rows = await DB.find('vipRecords', { userId: c.user.userId }, { sort: { id: -1 } });
    const list = rows.map((r) => ({
      id: r.id, remark: r.remark || 'VIP reward', amount: money(r.amount), awardAmount: money(r.amount),
      type: r.type || 1, status: 1, addTime: r.createdAt, createdAt: r.createdAt,
    }));
    return pg(list, c.body || {}, 20);
  };
  H.AddReceiveAward = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const type = Number(b.rewardType ?? b.type ?? 1);
    const lvl = Math.max(1, Math.min(10, Number(b.vipLevel || u.vipLevel || 1)));
    const reward = type === 2 ? vipLevels()[lvl - 1].monthReward : vipLevels()[lvl - 1].weekReward;
    const ridRec = b.receiveId ?? b.id;
    if (ridRec !== undefined) {
      const exists = await DB.findOne('vipRecords', { userId: u.userId, receiveId: ridRec });
      if (exists) throw apiErr('Already received', 1, 9005);
    }
    if (reward > 0) {
      await DB.insert('vipRecords', { id: rid(), userId: u.userId, receiveId: ridRec, amount: reward, type, remark: 'VIP level reward', createdAt: ctx.nowStr() });
      await ctx.credit(u, reward, 'vip_reward', 'VIP level reward');
    }
    const freshU = await fresh(c);
    return { integral: 0, balance: money(freshU.amount || 0), amount: reward };
  };
};
