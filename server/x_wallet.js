// Wallet handlers: recharge methods/orders, withdrawal bindings, C2C, UPI, wallet apps.
const T = require('./time');

module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, rid, apiErr, siteOrigin } = ctx;

  // ---------- generic binding rows in `bindings` collection ----------
  async function bindings(userId, type) {
    return DB.find('bindings', { userId, type }, { sort: { id: -1 } });
  }
  async function addBinding(userId, type, row) {
    const id = row.id || rid(8);
    await DB.insert('bindings', { id, userId, type, createdAt: ctx.nowStr(), ...row });
    return id;
  }

  // ---------- recharge ----------
  const QUICK = [
    { amount: 100, giftValue: 0 }, { amount: 500, giftValue: 0 }, { amount: 1000, giftValue: 0 },
    { amount: 5000, giftValue: 0 }, { amount: 10000, giftValue: 0 },
  ];
  const quickList = (mult = 1) => QUICK.map((q) => ({ rechargeAmount: q.amount * mult, giftAmount: q.giftValue }));
  const quickConfig = () => QUICK.map((q) => ({ ...q }));

  // tab list returned by GetPayTypeName -> { typelist }
  const PAY_TYPES = [
    {
      payID: 12, payTypeID: 1, payName: 'UPI', paySysName: 'UPI', typeName: 'UPI', typeNameCode: 1,
      type: 12, sort: 1, sysCategoryId: 1, scope: '1|10|100|1000',
      minPrice: 100, maxPrice: 50000, miniPrice: 100, dp: 2,
      minRechargeRifts: 0, maxRechargeRifts: 0, vipRechargeRate: 0, newRechargeRiftRate: 0,
      rechargeRiftRate: 0, serviceFeeRate: 0,
      payNameUrl: '', payNameUrl2: '', quickConfig: quickConfig(), quickConfigList: quickList(1),
      hasArUpiPay: false, parameters: '',
    },
    {
      payID: 9, payTypeID: 2, payName: 'Bank Card', paySysName: 'Bank', typeName: 'Bank Card', typeNameCode: 2,
      type: 9, sort: 2, sysCategoryId: 2, scope: '10|50|100|500',
      minPrice: 100, maxPrice: 50000, miniPrice: 100, dp: 2,
      minRechargeRifts: 0, maxRechargeRifts: 0, vipRechargeRate: 0, newRechargeRiftRate: 0,
      rechargeRiftRate: 0, serviceFeeRate: 0,
      payNameUrl: '', payNameUrl2: '', quickConfig: quickConfig(), quickConfigList: quickList(1),
      hasArUpiPay: false, parameters: 'Account Name,accountName|Account Number,accountNo|IFSC Code,ifsc',
    },
    {
      payID: 19, payTypeID: 3, payName: 'USDT', paySysName: 'USDT', typeName: 'USDT', typeNameCode: 3,
      type: 19, sort: 3, sysCategoryId: 19, scope: '10|50|100|500|1000',
      minPrice: 100, maxPrice: 100000, miniPrice: 100, dp: 2,
      minRechargeRifts: 0, maxRechargeRifts: 0, vipRechargeRate: 0, newRechargeRiftRate: 0,
      rechargeRiftRate: 0, serviceFeeRate: 0,
      payNameUrl: '', payNameUrl2: '', quickConfig: quickConfig(), quickConfigList: quickList(10),
      hasArUpiPay: false, parameters: '',
    },
    {
      payID: 18, payTypeID: 4, payName: 'E-Wallet', paySysName: 'E-Wallet', typeName: 'E-Wallet', typeNameCode: 4,
      type: 18, sort: 4, sysCategoryId: 18, scope: '10|50|100|500',
      minPrice: 100, maxPrice: 50000, miniPrice: 100, dp: 2,
      minRechargeRifts: 0, maxRechargeRifts: 0, vipRechargeRate: 0, newRechargeRiftRate: 0,
      rechargeRiftRate: 0, serviceFeeRate: 0,
      payNameUrl: '', payNameUrl2: '', quickConfig: quickConfig(), quickConfigList: quickList(1),
      hasArUpiPay: false, parameters: '',
    },
  ];

  const RECHARGE_TYPES = [
    { id: 1, type: 1, payType: 1, typeName: 'UPI', name: 'UPI', icon: '', minAmount: 100, maxAmount: 50000, state: 1, sort: 1 },
    { id: 2, type: 2, payType: 2, typeName: 'Bank Card', name: 'Bank Card', icon: '', minAmount: 100, maxAmount: 50000, state: 1, sort: 2 },
    { id: 3, type: 3, payType: 3, typeName: 'USDT', name: 'USDT', icon: '', minAmount: 100, maxAmount: 100000, state: 1, sort: 3 },
    { id: 4, type: 4, payType: 4, typeName: 'E-Wallet', name: 'E-Wallet', icon: '', minAmount: 100, maxAmount: 50000, state: 1, sort: 4 },
  ];

  // channels shown once a tab is picked (GetLocalRechargeTypes / GetRechargeTypes)
  function channelsFor(payid) {
    const tab = PAY_TYPES.find((p) => Number(p.payID) === Number(payid)) || PAY_TYPES[0];
    const ch = {
      payTypeID: tab.payTypeID, payTypeId: tab.payTypeID, payID: tab.payID,
      payName: tab.payName, paySysName: tab.paySysName, name: tab.payName, payTypeName: tab.payName,
      miniPrice: tab.minPrice, minPrice: tab.minPrice, maxPrice: tab.maxPrice, dp: 2,
      rechargeRifts: 0, rechargeRiftRate: 0, delayedRewardDays: 0,
      quickConfig: quickConfig(), quickConfigList: tab.quickConfigList,
      parameters: tab.parameters || '', hasArUpiPay: false, bankCode: '', bankName: tab.paySysName,
      state: 1, type: 1,
    };
    let extra = {};
    if (Number(payid) === 9) {
      extra = {
        banklist: [
          { id: 1, bankCode: 'SBI', bankName: 'State Bank of India', icon: '', sort: 1, state: 1 },
          { id: 2, bankCode: 'HDFC', bankName: 'HDFC Bank', icon: '', sort: 2, state: 1 },
          { id: 3, bankCode: 'ICICI', bankName: 'ICICI Bank', icon: '', sort: 3, state: 1 },
          { id: 4, bankCode: 'AXIS', bankName: 'Axis Bank', icon: '', sort: 4, state: 1 },
          { id: 5, bankCode: 'PNB', bankName: 'Punjab National Bank', icon: '', sort: 5, state: 1 },
          { id: 6, bankCode: 'BOB', bankName: 'Bank of Baroda', icon: '', sort: 6, state: 1 },
        ],
      };
    }
    if (Number(payid) === 18) {
      extra = {
        banklist: [
          { id: 1, bankCode: 'KBZPay', bankName: 'KBZPay', icon: '', sort: 1, state: 1 },
          { id: 2, bankCode: 'WavePay', bankName: 'WavePay', icon: '', sort: 2, state: 1 },
        ],
      };
    }
    if (Number(payid) === 19) {
      extra = {
        localUsdtlist: [
          { id: 1, payTypeID: tab.payTypeID, chain: 'TRC20', network: 'TRC20', name: 'USDT TRC20', miniPrice: tab.minPrice, maxPrice: tab.maxPrice, rate: 1, state: 1 },
          { id: 2, payTypeID: tab.payTypeID, chain: 'BEP20', network: 'BEP20', name: 'USDT BEP20', miniPrice: tab.minPrice, maxPrice: tab.maxPrice, rate: 1, state: 1 },
        ],
      };
    }
    return { channel: ch, extra };
  }

  H.GetPayTypeName = async () => ({ typelist: PAY_TYPES });
  H.GetRechargeTypes = async (c) => {
    const payid = (c.body || {}).payid ?? (c.body || {}).payId ?? (c.body || {}).payID ?? 12;
    const { channel, extra } = channelsFor(payid);
    return { rechargetypelist: [channel], ...extra, thirdPayBankList: [] };
  };
  H.GetLocalRechargeTypes = async (c) => {
    const payid = (c.body || {}).payid ?? (c.body || {}).payId ?? (c.body || {}).payID ?? 12;
    const { channel, extra } = channelsFor(payid);
    return {
      rechargetypelist: [channel], banklist: extra.banklist || [], localUsdtlist: extra.localUsdtlist || [],
      thirdPayBankList: [], list: RECHARGE_TYPES, rechargeTypes: [channel], types: RECHARGE_TYPES,
    };
  };
  H.GetDateTimeScopeTypes = async () => ({
    typeList: [
      { type: 1, typeName: 'Invitation Bonus', typeNameCode: 1, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 2, typeName: 'Team Commission', typeNameCode: 2, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 3, typeName: 'Subordinate Rebate', typeNameCode: 3, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 4, typeName: 'Betting Rebate', typeNameCode: 4, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 5, typeName: 'Daily Commission', typeNameCode: 5, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 6, typeName: 'Team Partner', typeNameCode: 6, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
      { type: 7, typeName: 'Weekly Bonus', typeNameCode: 7, startTime: '2026-01-01 00:00:00', endTime: '2027-12-31 23:59:59' },
    ],
  });
  H.GetAllowBetSetting = async () => ({ allowBet: true, state: 1 });

  function formatRecharge(r) {
    return {
      id: r.id, orderId: r.id, orderNo: r.orderNo || r.id, orderNumber: r.orderNo || r.id,
      userId: r.userId, amount: money(r.amount), actualAmount: money(r.actualAmount ?? r.amount), payAmount: money(r.amount),
      fee: money(r.fee || 0), payType: r.payType || 1, payTypeName: r.payTypeName || 'UPI', typeName: r.payTypeName || 'UPI',
      state: r.state ?? 0, status: r.state ?? 0, statusName: ['Pending', 'Completed', 'Failed', 'Cancelled'][r.state ?? 0] || 'Pending',
      orderState: r.state ?? 0, stateName: ['Pending', 'Completed', 'Failed', 'Cancelled'][r.state ?? 0] || 'Pending',
      createdAt: r.createdAt, addTime: r.createdAt, createTime: r.createdAt, finishTime: r.finishTime || '',
      completeTime: r.finishTime || '', expireTime: r.expireTime || '', payUrl: r.payUrl || '', qrCode: r.qrCode || '',
      utr: r.utr || '', bankName: r.bankName || '', accountNo: r.accountNo || '', accountName: r.accountName || '',
      ifsc: r.ifsc || '', upiId: r.upiId || '', remark: r.remark || '', cancelReason: r.cancelReason || '',
    };
  }
  H.GetRechargeRecord = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    let rows = await DB.find('recharges', { userId: u.userId }, { sort: { id: -1 } });
    if (b.state !== undefined && b.state !== null && b.state !== '' && Number(b.state) !== -1) rows = rows.filter((r) => String(r.state) === String(b.state));
    return pg(rows.map(formatRecharge), b, 20);
  };
  H.GetRechargeRecordList = H.GetRechargeRecord;
  H.GetRechargeOrderList = H.GetRechargeRecord;

  async function createRecharge(c, third) {
    const u = await fresh(c);
    const b = c.body || {};
    const amount = money(b.amount);
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    const id = rid(10);
    const payType = Number(b.payType || b.type || 1);
    const typeName = (RECHARGE_TYPES.find((t) => Number(t.payType) === payType || Number(t.type) === payType) || RECHARGE_TYPES[0]).typeName;
    const row = {
      id, orderNo: id, userId: u.userId, amount, actualAmount: amount, payType, payTypeName: typeName,
      state: 0, third: !!third, createdAt: ctx.nowStr(), expireTime: T.fmt(new Date(Date.now() + 30 * 60000)),
      payUrl: '', qrCode: '', remark: third ? 'Third party recharge order' : 'Local recharge order',
    };
    await DB.insert('recharges', row);
    return formatRecharge(row);
  }
  H.CreateLocalRechargeOrderV3 = async (c) => createRecharge(c, false);
  H.CreateThirdRechargeOrderV3 = async (c) => createRecharge(c, true);
  H.CreateRechargeOrder = async (c) => createRecharge(c, false);
  H.CreateThirdRechargeOrder = async (c) => createRecharge(c, true);
  H.UpRechargesBankOrder = async (c) => createRecharge(c, true);
  H.CreateRechargeOrderAppeal = async (c) => {
    await me(c);
    const b = c.body || {};
    await DB.insert('rechargeAppeals', { id: rid(), userId: c.user.userId, orderId: b.orderId || b.id, content: b.content || b.reason || '', createdAt: ctx.nowStr() });
    return null;
  };

  H.GetLocalRechargeOrderV3 = async (c) => {
    const u = await fresh(c);
    const rows = await DB.find('recharges', { userId: u.userId, third: false }, { sort: { id: -1 } });
    return pg(rows.map(formatRecharge), c.body || {}, 20);
  };
  H.GetLocalRechargeOrderInfoV3 = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.orderId ?? b.id ?? b.orderNo;
    const r = await DB.findOne('recharges', { userId: u.userId, id }) || await DB.findOne('recharges', { userId: u.userId });
    if (!r) return formatRecharge({ id: id || rid(8), amount: b.amount || 0, payType: b.payType || 1, state: 0, createdAt: ctx.nowStr() });
    return formatRecharge(r);
  };
  H.SubmitLocalRechargeCompletedV3 = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.orderId ?? b.id;
    const r = await DB.findOne('recharges', { userId: u.userId, id }) || (await DB.find('recharges', { userId: u.userId }, { sort: { id: -1 } }))[0];
    if (!r) throw apiErr('Order not found', 1, 1201);
    if (r.state !== 0) throw apiErr('Order already processed', 1, 1202);
    await DB.update('recharges', { id: r.id }, { state: 1, utr: String(b.utr || b.transactionId || ''), finishTime: ctx.nowStr() });
    const freshU = await fresh(c);
    const nextAmount = money(Number(freshU.amount || 0) + Number(r.amount || 0));
    await patchUser(freshU, {
      amount: nextAmount,
      totalRecharge: money(Number(freshU.totalRecharge || 0) + Number(r.amount || 0)),
      firstRechargeAt: freshU.firstRechargeAt || ctx.nowStr(),
    });
    await ctx.addTx(freshU, 'recharge', r.amount, `Local recharge ${r.id}`, nextAmount);
    // first-deposit reward record
    const exists = await DB.findOne('firstDepositRewards', { userId: freshU.userId });
    if (!exists) {
      await DB.insert('firstDepositRewards', {
        id: rid(), userId: freshU.userId, amount: money(Number(r.amount || 0) * 0.5), optType: 1, state: 0,
        remark: 'First recharge bonus', createdAt: ctx.nowStr(),
      });
    }
    return formatRecharge({ ...r, state: 1, finishTime: ctx.nowStr() });
  };
  H.CancelRechargeOrder = async (c) => {
    const u = await fresh(c);
    const id = c.body.orderId ?? c.body.id;
    const r = await DB.findOne('recharges', { userId: u.userId, id });
    if (r && r.state === 0) await DB.update('recharges', { id }, { state: 3, cancelReason: 'Cancelled by user' });
    return null;
  };
  H.CheckFirstPixRecharge = async () => ({ isFirst: true, first: true });
  H.CheckUpiIdExists = async () => ({ exists: false, state: 0 });
  H.CheckUpiIdFastExists = async () => ({ exists: false, state: 0 });
  H.CheckFastUpiIdExists = H.CheckUpiIdFastExists;
  H.GetNewUPIBindMobileNo = async (c) => {
    const u = await fresh(c);
    const cc = String(u.areaCode || '+880').replace('+', '');
    return `${cc}${u.phone || ''}`;
  };
  H.GetNewUPIBindMobile = H.GetNewUPIBindMobileNo;

  // C2C recharge
  H.C2CRechargeCancel = async (c) => {
    await me(c);
    const id = c.body.orderId ?? c.body.id;
    await DB.update('recharges', { id, userId: c.user.userId }, { state: 3, cancelReason: c.body.reason || 'Cancelled' });
    return null;
  };
  H.C2CRechargeGetOrderDetail = async (c) => {
    await me(c);
    const id = c.body.orderId ?? c.body.id;
    const r = await DB.findOne('recharges', { id, userId: c.user.userId });
    return r ? formatRecharge(r) : formatRecharge({ id: id || rid(8), amount: c.body.amount || 0, state: 0, createdAt: ctx.nowStr() });
  };
  H.GetC2CCancelReason = async () => [
    { id: 1, reason: 'I do not want to recharge anymore' },
    { id: 2, reason: 'Amount transferred but order not confirmed' },
    { id: 3, reason: 'Other' },
  ];
  H.C2CRechargeAppeal = async (c) => {
    await me(c);
    await DB.insert('rechargeAppeals', { id: rid(), userId: c.user.userId, orderId: c.body.orderId, content: c.body.content || '', createdAt: ctx.nowStr() });
    return null;
  };

  // ---------- withdrawal ----------
  H.GetUserRealName = async (c) => {
    const u = c.user ? await fresh(c) : null;
    return { realName: (u && u.realName) || '', idCard: (u && u.idCard) || '', cpf: (u && u.idCard) || '', state: u && u.realName ? 1 : 0, isVerified: !!(u && u.realName), status: u && u.realName ? 1 : 0 };
  };
  const WITHDRAW_TYPES = [
    {
      withdrawID: 1, id: 1, type: 1, withdrawalType: 1, bindingType: 1, name: 'Bank Card', typeName: 'Bank Card',
      icon: '/assets/png/bank-DgVpwi7c.png', withBeforeImgUrl: '/assets/png/bank-DgVpwi7c.png', withAfterImgUrl: '/assets/png/bank-DgVpwi7c.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 1, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 2, id: 2, type: 2, withdrawalType: 2, bindingType: 2, name: 'UPI', typeName: 'UPI',
      icon: '/assets/png/upi-BaF6SSak.png', withBeforeImgUrl: '/assets/png/upi-BaF6SSak.png', withAfterImgUrl: '/assets/png/upi-BaF6SSak.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 2, need100: 0,
      recommandWithAmount: '200,500,1000,2000,5000', recommandWithAmountU: '200,500,1000,2000,5000',
    },
    {
      withdrawID: 3, id: 3, type: 3, withdrawalType: 3, bindingType: 3, name: 'USDT', typeName: 'USDT',
      icon: '/assets/png/usdt-CLUV05IT.png', withBeforeImgUrl: '/assets/png/usdt-CLUV05IT.png', withAfterImgUrl: '/assets/png/usdt-CLUV05IT.png', isAdd: 1,
      minAmount: 500, maxAmount: 100000, feeRate: 0, state: 1, sort: 3, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '50,100,200,500,1000',
    },
    {
      withdrawID: 5, id: 5, type: 5, withdrawalType: 5, bindingType: 5, name: 'PIX', typeName: 'PIX',
      icon: '/assets/png/bank-DgVpwi7c.png', withBeforeImgUrl: '/assets/png/bank-DgVpwi7c.png', withAfterImgUrl: '/assets/png/bank-DgVpwi7c.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 4, need100: 0,
      recommandWithAmount: '200,500,1000,2000,5000', recommandWithAmountU: '200,500,1000,2000,5000',
    },
    {
      withdrawID: 6, id: 6, type: 6, withdrawalType: 6, bindingType: 6, name: 'Wave Pay', typeName: 'Wave Pay',
      icon: '/assets/png/wave_icon-MMSgjjJE.png', withBeforeImgUrl: '/assets/png/wave_icon-MMSgjjJE.png', withAfterImgUrl: '/assets/png/wave_icon-MMSgjjJE.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 5, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 8, id: 8, type: 8, withdrawalType: 8, bindingType: 8, name: 'KBZPay', typeName: 'KBZPay',
      icon: '/assets/png/kbz_icon-j2UvitJy.png', withBeforeImgUrl: '/assets/png/kbz_icon-j2UvitJy.png', withAfterImgUrl: '/assets/png/kbz_icon-j2UvitJy.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 6, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 27, id: 27, type: 27, withdrawalType: 27, bindingType: 27, name: 'Fast UPI', typeName: 'Fast UPI',
      icon: '/assets/png/upi-BaF6SSak.png', withBeforeImgUrl: '/assets/png/upi-BaF6SSak.png', withAfterImgUrl: '/assets/png/upi-BaF6SSak.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 7, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 22, id: 22, type: 22, withdrawalType: 22, bindingType: 22, name: 'RSN Wallet', typeName: 'RSN Wallet',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 8, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 23, id: 23, type: 23, withdrawalType: 23, bindingType: 23, name: 'Easypaisa', typeName: 'Easypaisa',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 9, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 24, id: 24, type: 24, withdrawalType: 24, bindingType: 24, name: 'JazzCash', typeName: 'JazzCash',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 10, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 28, id: 28, type: 28, withdrawalType: 28, bindingType: 28, name: 'PkPay', typeName: 'PkPay',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 11, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 29, id: 29, type: 29, withdrawalType: 29, bindingType: 29, name: 'NoPay', typeName: 'NoPay',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 12, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 4, id: 4, type: 4, withdrawalType: 4, bindingType: 4, name: 'E-Wallet', typeName: 'E-Wallet',
      icon: '/assets/png/wallet1-CWTYFnS2.png', withBeforeImgUrl: '/assets/png/wallet1-CWTYFnS2.png', withAfterImgUrl: '/assets/png/wallet1-CWTYFnS2.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 13, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 20, id: 20, type: 20, withdrawalType: 20, bindingType: 20, name: 'C2C', typeName: 'C2C',
      icon: '/assets/png/banktobank-CqUPcPL6.png', withBeforeImgUrl: '/assets/png/banktobank-CqUPcPL6.png', withAfterImgUrl: '/assets/png/banktobank-CqUPcPL6.png', isAdd: 1,
      minAmount: 200, maxAmount: 50000, feeRate: 0, state: 1, sort: 14, need100: 0,
      recommandWithAmount: '500,1000,2000,5000,10000', recommandWithAmountU: '500,1000,2000,5000,10000',
    },
    {
      withdrawID: 21, id: 21, type: 21, withdrawalType: 21, bindingType: 21, name: 'AR Wallet', typeName: 'AR Wallet',
      icon: '/assets/png/ar_wallet-URr9bZZ_.png', withBeforeImgUrl: '/assets/png/ar_wallet-URr9bZZ_.png', withAfterImgUrl: '/assets/png/ar_wallet-URr9bZZ_.png', isAdd: 1,
      minAmount: 100, maxAmount: 50000, feeRate: 0, state: 1, sort: 15, need100: 0,
      recommandWithAmount: '100,200,500,1000,2000', recommandWithAmountU: '100,200,500,1000,2000',
    },
  ];
  H.GetWithdrawalTypes = async () => ({ withdrawlist: WITHDRAW_TYPES, list: WITHDRAW_TYPES, withdrawalTypes: WITHDRAW_TYPES, types: WITHDRAW_TYPES });
  const BANK_LIST = [
    { bankID: 1, id: 1, bankCode: 'SBI', bankName: 'State Bank of India', ifscCode: 'SBIN0001234', icon: '', state: 1, sort: 1 },
    { bankID: 2, id: 2, bankCode: 'HDFC', bankName: 'HDFC Bank', ifscCode: 'HDFC0001234', icon: '', state: 1, sort: 2 },
    { bankID: 3, id: 3, bankCode: 'ICICI', bankName: 'ICICI Bank', ifscCode: 'ICIC0001234', icon: '', state: 1, sort: 3 },
    { bankID: 4, id: 4, bankCode: 'AXIS', bankName: 'Axis Bank', ifscCode: 'UTIB0001234', icon: '', state: 1, sort: 4 },
    { bankID: 5, id: 5, bankCode: 'PNB', bankName: 'Punjab National Bank', ifscCode: 'PUNB0001234', icon: '', state: 1, sort: 5 },
    { bankID: 6, id: 6, bankCode: 'BOB', bankName: 'Bank of Baroda', ifscCode: 'BARB0001234', icon: '', state: 1, sort: 6 },
  ];
  const USDT_NETWORKS = [
    { bankID: 1, id: 1, bankCode: 'TRC20', bankName: 'USDT TRC20', reserved: 'T', ifscCode: '', icon: '', state: 1, sort: 1 },
    { bankID: 2, id: 2, bankCode: 'BEP20', bankName: 'USDT BEP20', reserved: '0x', ifscCode: '', icon: '', state: 1, sort: 2 },
    { bankID: 3, id: 3, bankCode: 'ERC20', bankName: 'USDT ERC20', reserved: '0x', ifscCode: '', icon: '', state: 1, sort: 3 },
  ];
  const OTHER_BANKS = {
    5: [
      { bankID: 1, id: 1, bankCode: 'CPF', bankName: 'CPF', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
      { bankID: 2, id: 2, bankCode: 'PHONE', bankName: 'PHONE', reserved: '', ifscCode: '', icon: '', state: 1, sort: 2 },
      { bankID: 3, id: 3, bankCode: 'EMAIL', bankName: 'EMAIL', reserved: '', ifscCode: '', icon: '', state: 1, sort: 3 },
      { bankID: 4, id: 4, bankCode: 'EVP', bankName: 'EVP', reserved: '', ifscCode: '', icon: '', state: 1, sort: 4 },
    ],
    6: [
      { bankID: 1, id: 1, bankCode: 'wave', bankName: 'Wave Pay', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    8: [
      { bankID: 1, id: 1, bankCode: 'kbz', bankName: 'KBZPay', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    22: [
      { bankID: 1, id: 1, bankCode: 'rsn', bankName: 'RSN Wallet', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    23: [
      { bankID: 1, id: 1, bankCode: 'easypaisa', bankName: 'Easypaisa', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    24: [
      { bankID: 1, id: 1, bankCode: 'jazzcash', bankName: 'JazzCash', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    28: [
      { bankID: 1, id: 1, bankCode: 'pkpay', bankName: 'PkPay', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
    29: [
      { bankID: 1, id: 1, bankCode: 'nopay', bankName: 'NoPay', reserved: '', ifscCode: '', icon: '', state: 1, sort: 1 },
    ],
  };
  const bankListFor = (withdrawid) => {
    const n = Number(withdrawid) || 1;
    if (n === 3) return USDT_NETWORKS;
    if (OTHER_BANKS[n]) return OTHER_BANKS[n];
    return BANK_LIST;
  };
  const findBank = (id, withdrawid) => {
    const src = bankListFor(withdrawid);
    return src.find((x) => Number(x.bankID) === Number(id)) || null;
  };
  H.GetBankList = async (c) => {
    const b = c.body || {};
    const withdrawid = Number(b.withdrawid ?? b.withdrawId ?? b.type ?? 1);
    const banklist = bankListFor(withdrawid);
    return { banklist, bankList: banklist, list: banklist };
  };
  const bankNameFor = (id, type) => {
    const row = findBank(id, type);
    return row ? row.bankName : '';
  };
  const typeofWithdraw = (b) => {
    const raw = Number(b.withdrawId ?? b.withdrawid ?? b.withdrawID ?? b.bankType ?? 0);
    if ([1,2,3,4,5,6,8,20,22,27].includes(raw)) return raw;
    const ct = String(b.codeType || '');
    if (/Wave/i.test(ct)) return 6;
    if (/KBZ/i.test(ct)) return 8;
    if (/PIX/i.test(ct)) return 5;
    if (/USDT/i.test(ct)) return 3;
    if (/FastUPI|NewUPI/i.test(ct)) return 27;
    if (/UPI/i.test(ct)) return 2;
    return 1;
  };

  async function listWithdrawalBanks(c) {
    const u = await fresh(c);
    const rows = await bindings(u.userId, 'bank');
    const b = c.body || {};
    const list = rows.map((r) => ({
      id: r.id, bankCardId: r.id, bankName: r.bankName || '', bankCode: r.bankCode || '', bankCard: r.bankCard || r.accountNo || '',
      accountNo: r.accountNo || r.bankCard || '', cardNo: r.bankCard || '', accountName: r.accountName || r.holderName || '',
      holderName: r.holderName || r.accountName || '', userName: r.holderName || r.accountName || '',
      ifsc: r.ifsc || '', ifscCode: r.ifsc || '', branch: r.branch || '', upi: r.upi || '', bankType: r.bankType || 1,
      type: r.bankType || 1, isDefault: !!r.default, default: !!r.default,
    }));
    return { list, bankCardList: list, bankList: list, pageNo: 1, pageSize: 50, totalCount: list.length, totalPage: 1 };
  }
  H.GetBankCardList = listWithdrawalBanks;
  H.GetWithdrawalBankList = listWithdrawalBanks;
  H.GetWithdrawalTypesList = async (c) => {
    const u = await fresh(c);
    return {
      bankCardList: (await listWithdrawalBanks(c)).list,
      upiList: (await bindings(u.userId, 'upi')).map(formatUpi),
      usdtList: (await bindings(u.userId, 'usdt')).map((r) => ({ id: r.id, address: r.address, usdtAddress: r.address, network: r.network || 'TRC20' })),
      walletList: (await bindings(u.userId, 'wallet')).map((r) => ({ id: r.id, wallet: r.wallet, account: r.account })),
      withdrawalTypes: WITHDRAW_TYPES,
    };
  };
  function formatUpi(r) {
    return { id: r.id, upiId: r.upiId || r.upi || '', upi: r.upiId || r.upi || '', name: r.name || r.userName || '', userName: r.userName || r.name || '', phone: r.phone || '', bankName: r.bankName || '', isDefault: !!r.default, default: !!r.default, state: 1 };
  }

  async function upsertBinding(u, kind, b, row) {
    const existingId = b.id && String(b.id).length > 4 ? b.id : null;
    if (existingId) {
      const ex = await DB.findOne('bindings', { userId: u.userId, id: existingId });
      if (ex) { await DB.update('bindings', { userId: u.userId, id: existingId }, row); return existingId; }
    }
    return addBinding(u.userId, kind, row);
  }
  H.SetWithdrawalBankCard = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const bank = findBank(b.bankid ?? b.bankId, 1) || {};
    const accountNo = String(b.accountno ?? b.accountNo ?? b.bankCard ?? b.cardNo ?? '');
    const holder = b.beneficiaryname || b.beneficiaryName || b.accountName || b.holderName || b.userName || b.name || '';
    const row = {
      bankName: b.bankName || bank.bankName || '',
      bankCode: b.bankCode || bank.bankCode || '',
      bankId: bank.bankID || Number(b.bankid ?? b.bankId) || 0,
      bankCard: accountNo, accountNo,
      accountName: holder, holderName: holder, beneficiaryName: holder,
      ifsc: b.ifsccode || b.ifscCode || b.ifsc || '',
      branch: b.bankbranchaddress || b.branch || '',
      cityCode: b.bankcitycode || '', provinceCode: b.bankprovincecode || '',
      email: b.email || '', phone: b.mobileno || b.mobileNo || '',
      bankType: 1, default: true,
    };
    const id = await upsertBinding(u, 'bank', b, row);
    return { id, bankCardId: id, bid: id };
  };
  H.NewSetWithdrawal = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const amount = money(b.amount ?? b.withdrawAmount ?? b.money);
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    if (Number(u.amount || 0) < amount) throw apiErr('Insufficient balance', 1, 1008);
    const next = money(Number(u.amount || 0) - amount);
    await patchUser(u, { amount: next, totalWithdraw: money(Number(u.totalWithdraw || 0) + amount) });
    const id = rid(10);
    const typeId = Number(b.bindingType || b.type || b.withdrawalType || b.bankType || 1);
    const wt = WITHDRAW_TYPES.find((t) => Number(t.type) === typeId) || WITHDRAW_TYPES[0];
    const row = {
      id, orderNo: id, userId: u.userId, amount, actualAmount: amount, fee: money(b.fee || 0),
      state: 0, status: 0, withdrawType: wt.type, type: wt.type, typeName: wt.typeName, bindingType: wt.bindingType,
      bankCardId: b.bankCardId || b.id || '', bankName: b.bankName || '', bankCard: b.bankCard || b.accountNo || '',
      accountName: b.accountName || b.holderName || b.userName || b.name || u.realName || '', ifsc: b.ifsc || '',
      upiId: b.upiId || b.upi || '', address: b.address || b.usdtAddress || '', remark: b.remark || '',
      createdAt: ctx.nowStr(), createdAtStr: ctx.nowStr(),
    };
    await DB.insert('withdrawals', row);
    await ctx.addTx(u, 'withdraw', -amount, `Withdraw ${id}`, next);
    return { id, orderId: id, orderNo: id, amount: money(amount), state: 0, status: 0 };
  };
  H.SetWithdrawalUsdt = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const net = findBank(b.bankid ?? b.bankId, 3) || USDT_NETWORKS[0];
    const address = b.usdtaddress || b.usdtAddress || b.address || '';
    const remark = b.usdtRemarkName || b.remark || b.alias || '';
    const row = {
      address, usdtAddress: address, network: net.bankCode, chain: net.bankCode,
      bankName: net.bankName, bankId: net.bankID, alias: remark, remark, usdtRemarkName: remark,
      withdrawId: 3, default: true,
    };
    const id = await upsertBinding(u, 'usdt', b, row);
    return { id, addressId: id, bid: id };
  };
  H.SetWithdrawalWallet = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const wd = Number(b.withdrawId ?? b.withdrawid ?? 6);
    const bank = findBank(b.bankId ?? b.bankid, wd) || bankListFor(wd)[0] || {};
    const account = String(b.mobileNo ?? b.account ?? b.wallet ?? b.walletAddress ?? '');
    const holder = b.beneficiaryName || b.beneficiaryname || b.name || b.userName || '';
    const row = {
      wallet: wd, withdrawId: wd, account, mobileNo: account, address: account,
      bankId: bank.bankID || 0, bankName: bank.bankName || '', bankCode: bank.bankCode || '',
      reserved: bank.reserved || '', beneficiaryName: holder, name: holder, holderName: holder,
      codeType: b.codeType || '', default: true,
    };
    const id = await upsertBinding(u, 'wallet', b, row);
    return { id, walletId: id, bid: id };
  };
  H.SetWithdrawalCpf = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const bank = findBank(b.bankId ?? b.bankid, 5) || OTHER_BANKS[5][0];
    const holder = b.name || b.beneficiaryName || b.userName || '';
    const accountNo = String(b.accountNo || b.cpf || '');
    const row = {
      withdrawId: 5, bankId: bank.bankID || 0, bankName: bank.bankName || '', bankCode: bank.bankCode || '',
      accountNo, cpf: b.cpf || '', pixType: b.pixType || '', beneficiaryName: holder, name: holder,
      holderName: holder, userName: holder, phone: b.mobileNo || '', default: true,
    };
    const id = await upsertBinding(u, 'pix', b, row);
    return { id, addressId: id, bid: id };
  };
  async function saveUpi(c, fast) {
    const u = await fresh(c);
    const b = c.body || {};
    const upiId = String(b.accountNo || b.upiId || b.upi || b.upiAddress || '');
    const holder = b.beneficiaryName || b.name || b.userName || b.holderName || '';
    const bankCode = String(b.bankCode || b.bankName || 'upi');
    const row = {
      upiId, upi: upiId, accountNo: upiId, upiName: holder,
      name: holder, userName: holder, holderName: holder, beneficiaryName: holder,
      phone: b.mobileNo || b.phone || b.mobile || '',
      bankCode, bankName: b.bankName || bankCode, categoryId: Number(b.categoryId ?? (fast ? 27 : 2)),
      codeType: b.codeType || '', pin: b.pin || '', fast: !!fast, default: true,
    };
    const id = await upsertBinding(u, 'upi', b, row);
    return { id, addressId: id, bid: id };
  }
  H.SetWithdrawalUPI = async (c) => saveUpi(c, false);
  H.SetWithdrawalNewUPI = async (c) => saveUpi(c, false);
  H.SetWithdrawalFastUPI = async (c) => saveUpi(c, true);
  const otpOk = async () => null;
  H.SetWithdrawalUPISendOtp = otpOk;
  H.SetWithdrawalFastUPISendOtp = otpOk;
  H.SetWithdrawalUPISendOtpByWithdrawId = otpOk;
  H.SetWithdrawalFastUPISendOtpByWithdrawId = otpOk;
  H.SetWithdrawalUPISendOtpByBid = otpOk;
  H.SetWithdrawalFastUPISendOtpByBid = otpOk;
  H.SetWithdrawalUPIVerifyOtp = otpOk;
  H.SetWithdrawalFastUPIVerifyOtp = otpOk;
  H.SetWithdrawalUPIVerifyOtpByWithdrawId = otpOk;
  H.SetWithdrawalFastUPIVerifyOtpByWithdrawId = otpOk;
  H.DeleteBankCard = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.id ?? b.bankCardId ?? b.bid ?? b.addressId ?? b.bankid;
    if (id !== undefined && id !== null && id !== '') await DB.remove('bindings', { userId: u.userId, id });
    return null;
  };
  H.DeleteWithdrawalBank = H.DeleteBankCard;

  H.GetWithdrawalLog = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    let rows = await DB.find('withdrawals', { userId: u.userId }, { sort: { id: -1 } });
    if (b.state !== undefined && b.state !== null && b.state !== '' && Number(b.state) !== -1) rows = rows.filter((r) => String(r.state) === String(b.state));
    const list = rows.map((r) => ({
      id: r.id, orderId: r.id, orderNo: r.orderNo || r.id, amount: money(r.amount), actualAmount: money(r.actualAmount ?? r.amount),
      fee: money(r.fee || 0), state: r.state ?? 0, status: r.status ?? r.state ?? 0,
      stateName: ['Pending', 'Completed', 'Failed', 'Cancelled'][r.state ?? 0] || 'Pending',
      statusName: ['Pending', 'Completed', 'Failed', 'Cancelled'][r.state ?? 0] || 'Pending',
      type: r.type || 1, withdrawType: r.withdrawType || r.type || 1, typeName: r.typeName || 'Bank Card',
      bankName: r.bankName || '', bankCard: r.bankCard || '', accountName: r.accountName || '', ifsc: r.ifsc || '',
      upiId: r.upiId || '', address: r.address || '', remark: r.remark || '', cancelReason: r.cancelReason || '',
      createdAt: r.createdAt, addTime: r.createdAt, createTime: r.createdAt, finishTime: r.finishTime || '', completeTime: r.finishTime || '',
    }));
    return pg(list, b, 20);
  };
  // withdrawals: per-method account list + rule (Withdraw page)
  H.getWithdrawals = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const type = Number(b.withdrawid ?? b.withdrawId ?? b.withdrawID ?? b.type ?? 1);
    const wt = WITHDRAW_TYPES.find((t) => Number(t.withdrawID) === type) || WITHDRAW_TYPES[0];
    let rows = [];
    let kind = 'bank';
    if (type === 1) { kind = 'bank'; rows = await bindings(u.userId, 'bank'); }
    else if (type === 2 || type === 27) {
      kind = 'upi';
      rows = (await bindings(u.userId, 'upi')).filter((r) => {
        const cat = Number(r.categoryId || 0);
        if (type === 27) return cat === 27 || r.fast;
        return cat !== 27 && !r.fast;
      });
    }
    else if (type === 3) { kind = 'usdt'; rows = await bindings(u.userId, 'usdt'); }
    else if (type === 5) { kind = 'pix'; rows = await bindings(u.userId, 'pix'); }
    else {
      kind = 'wallet';
      rows = (await bindings(u.userId, 'wallet')).filter((r) => Number(r.withdrawId ?? r.wallet) === type);
    }
    const withdrawalslist = rows.map((r) => {
      const holder = r.holderName || r.accountName || r.name || r.userName || r.beneficiaryName || r.upiName || '';
      const accountNo = kind === 'upi' ? (r.upiId || r.upi || r.accountNo || '')
        : kind === 'usdt' ? (r.address || r.usdtAddress || '')
        : kind === 'wallet' ? (r.account || r.mobileNo || r.address || r.wallet || '')
        : (r.accountNo || r.bankCard || '');
      const bankName = r.bankName || '';
      return {
        bid: r.id, id: r.id, name: holder || bankName || r.upiId || r.address || accountNo || wt.name,
        bankName, bankCode: r.bankCode || (kind === 'upi' ? 'upi' : ''),
        bankAlias: r.bankAlias || bankName, bankId: r.bankId || 0,
        beneficiaryName: holder, accountName: holder, holderName: holder,
        accountNo, bankCard: kind === 'bank' ? (r.bankCard || r.accountNo || '') : '',
        ifsc: r.ifsc || '', branch: r.branch || '',
        upiName: holder, upiAccount: kind === 'upi' ? accountNo : '', upiId: r.upiId || r.upi || '',
        address: kind === 'usdt' ? accountNo : '', usdtAddress: kind === 'usdt' ? accountNo : '',
        usdtRemarkName: r.alias || r.remark || r.usdtRemarkName || '',
        chain: r.chain || r.network || '', network: r.network || r.chain || '',
        walletName: r.bankName || r.walletName || '', wallet: r.bankName || r.wallet || '',
        mobileNO: accountNo, phone: r.phone || r.mobileNo || '',
        isKycOnline: true, isDefault: true, default: true, state: 1, status: 1,
      };
    });
    const canWithdraw = money(u.amount);
    const uRate = Number(u.uRate || 100) || 100;
    return {
      withdrawalslist,
      withdrawalsrule: {
        minPrice: Number(wt.minAmount), maxPrice: Number(wt.maxAmount),
        canWithdrawAmount: canWithdraw, amountofCode: 0, uRate,
        verify100: false, fee: 0, withMinPrice: Number(wt.minAmount), withMaxPrice: Number(wt.maxAmount),
        withdrawRate: 1, rate: 1, maxWithdrawAmount: Number(wt.maxAmount), minWithdrawAmount: Number(wt.minAmount),
        amount: canWithdraw, totalAmount: canWithdraw, withdrawalAmount: canWithdraw,
      },
      arUpiRecommandBankList: [],
    };
  };
  H.GetWithdrawLog = H.GetWithdrawalLog;
  H.GetWithdrawalRecord = H.GetWithdrawalLog;
  H.GetNeedKycConnectWithdrawOrder = async (c) => pg([], c.body || {}, 20);
  H.GetListFastUpiNeedKycConnectWithdrawOrder = H.GetNeedKycConnectWithdrawOrder;
  H.GetListNeedKycConnectWithdrawOrder = H.GetNeedKycConnectWithdrawOrder;
  H.C2CWithdrawConfirm = async () => null;
  H.C2CWithdrawAppeal = async () => null;
  H.C2CWithdrawRematch = async () => null;
  H.C2CWithdrawalCancel = async () => null;
  H.C2CWithdrawOrderAmountError = async () => null;
  H.GetC2CWithdrawRecord = async (c) => pg([], c.body || {}, 20);
  H.GetC2CWithdrawOrderDetail = async (c) => ({ id: c.body.orderId ?? c.body.id ?? '', state: 0, status: 0, amount: 0 });
  H.GetC2cRecordList = H.GetC2CWithdrawRecord;
  H.GetC2CRechargeRecord = H.GetRechargeRecord;

  // ---------- transaction history (TransAction page) ----------
  const TX_CODES = [
    [8000, 'Bet'], [8001, 'Agent commission'], [8002, 'Win'], [8003, 'Red envelope'], [8004, 'Deposit'],
    [8005, 'Withdraw'], [8006, 'Cancel withdrawal'], [8007, 'Attendance bonus'], [8008, "Agent's red envelope"],
    [8009, 'Withdrawal rejected'], [8010, 'Deposit Gift'], [8011, 'Manual deposit'], [8012, 'Sign up bonus'],
    [8013, 'Bonus'], [8014, 'First deposit bonus'], [8015, 'First deposit rebate'], [8016, 'Investment and financial management'],
    [8017, 'Financial income'], [8018, 'Financial capital'], [8019, 'Capital'], [8020, 'Invite bonus'],
    [8021, 'Game moved in'], [8022, 'Game moved out'], [8024, 'Winning slots'], [8025, 'Bank binding bonus'],
    [8026, 'Game refunded'], [8027, 'USDT deposit'], [8028, 'Betting rebate'], [8029, 'VIP level up reward'],
    [8030, 'VIP monthly reward'], [8031, 'VIP deposit bonus'], [8100, 'Bonus deduction'], [8101, 'Manual withdrawal'],
    [8102, 'One-Click rebate'],
  ];
  const TX_MAP = {
    lottery_bet: 8000, xoso_bet: 8000, bet: 8000,
    lottery_win: 8002, win: 8002,
    recharge: 8004, deposit: 8004, usdt_deposit: 8027, manual_deposit: 8011,
    withdraw: 8005, withdraw_cancel: 8006, withdraw_reject: 8009,
    sign_in: 8007, jackpot: 9309, red_envelope: 8003,
    commission: 8001, rebate: 8028, invite_task: 8020, invite_bonus: 8020,
    vip_reward: 8029, vip_monthly: 8030, vip_deposit: 8031,
    first_recharge: 8014, first_deposit: 8014, deposit_gift: 8010,
    safe_in: 8021, safe_out: 8022, code_wash: 8100,
    period_card: 8016, gift_pack: 8010, treasure_chest: 8003,
    point_redeem: 8100, lottery: 8100, register_gift: 8012, gift_code: 8013,
    turntable: 8003, task_recharge: 8013, task_bet: 8013, task_weekly: 8013,
    transfer_out: 8101, transfer_in: 8010,
  };
  function txCode(type) {
    const k = String(type || '');
    if (TX_MAP[k] !== undefined) return TX_MAP[k];
    if (/^task/.test(k)) return 8013;
    if (/winner|win/.test(k)) return 8002;
    if (/bet/.test(k)) return 8000;
    return 8013;
  }
  function txName(code) {
    const f = TX_CODES.find((x) => x[0] === code);
    return f ? f[1] : 'Bonus';
  }
  function formatTx(r) {
    const code = txCode(r.type);
    return {
      id: r.id, userId: r.userId, type: code, typeNameCode: code, typeName: txName(code),
      amount: money(r.amount), balanceAfter: money(r.balanceAfter), remark: r.remark || '',
      addTime: r.addTime || r.createdAt || '', createdAt: r.createdAt || r.addTime || '',
      typeColor: '',
    };
  }
  H.GetTransactionsTypes = async () => ({
    typeList: TX_CODES.map(([type, typeName]) => ({ type, typeNameCode: type, typeName, remark: '' })),
  });
  H.GetTransactions = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    let rows = (await DB.find('transactions', { userId: u.userId }, { sort: { id: -1 } })).map(formatTx);
    if (b.type !== undefined && b.type !== null && b.type !== '' && Number(b.type) !== -1) rows = rows.filter((r) => Number(r.type) === Number(b.type));
    if (b.date) rows = rows.filter((r) => String(r.addTime || '').startsWith(String(b.date).slice(0, 10)));
    return pg(rows, b, 10);
  };

  // ---------- AR pay / ARB / RSN wallets (local stand-ins) ----------
  const netStub = async (c) => {
    await me(c);
    return { state: 1, status: 1, isActive: true, amount: 0, balance: '0.00', url: '', memberInfo: null };
  };
  H.ARBWalletMemberInfoNet = netStub;
  H.ARBWalletActivateNet = async () => null;
  H.ARBWalletEnterNet = async (c) => ({ url: `${siteOrigin(c)}/#/arWallet`, state: 1 });
  H.GetARPayUrl = async (c) => ({ url: `${siteOrigin(c)}/#/arWallet`, payUrl: `${siteOrigin(c)}/#/arWallet` });
  H.RSNWalletMemberInfoNet = netStub;
  H.RSNWalletActivateNet = async () => null;
  H.RSNWalletEnterNet = async (c) => ({ url: `${siteOrigin(c)}/#/arWallet`, state: 1 });
  H.GetRSNPayUrl = async (c) => ({ url: `${siteOrigin(c)}/#/arWallet`, payUrl: `${siteOrigin(c)}/#/arWallet` });
  H.GetArUpiPayUrl = async (c) => ({ url: `${siteOrigin(c)}/#/arupi`, payUrl: `${siteOrigin(c)}/#/arupi`, state: 1 });
  H.GetPayUrl = H.GetArUpiPayUrl;
  H.GetArUpiOnGoingOrder = async () => null;
  H.ArUpiCancelRechargeOrder = async () => null;
  H.ArUpiNoPayCancelOrder = async () => null;
  H.ArUpiSubmitUtr = async () => null;
  H.ArUpiGetBankListToken = async () => ({ token: '', list: [] });
  H.GetArBuriedPage = async () => ({ list: [], content: '' });

  // ---------- other account/wallet odds and ends ----------
  H.Transfer = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const amount = money(b.amount);
    const to = String(b.toUserId || b.toAccount || b.number || b.toUserName || b.userName || '');
    if (!(amount > 0)) throw apiErr('Invalid amount', 1, 1001);
    if (Number(u.amount || 0) < amount) throw apiErr('Insufficient balance', 1, 1008);
    const target = to ? await DB.findOne('users', { username: to }) || await DB.findOne('users', { phone: to.replace(/^\+?880/, '') }) : null;
    if (!target) throw apiErr('Account not found', 1, 1009);
    const nextMe = money(Number(u.amount || 0) - amount);
    await patchUser(u, { amount: nextMe });
    await ctx.addTx(u, 'transfer_out', -amount, `Transfer to ${to}`, nextMe);
    await ctx.credit(target, amount, 'transfer_in', `Transfer from ${u.username}`);
    return { amount: money(amount), balance: nextMe };
  };
  H.GetBalanceByARGame = async (c) => {
    const u = await fresh(c);
    return { amount: money(u.amount), balance: money(u.amount) };
  };
  H.GetTransferInfo = async (c) => ({ balance: money((c.user || {}).amount || 0), transferRate: 1, minAmount: 10, maxAmount: 100000 });
  H.UploadImage = async () => ({ url: '', path: '', state: 1 });
  H.UploadVideo = async () => ({ url: '', path: '', state: 1 });
  H.UpdateOnlineStatus = async () => null;
  H.GetElectronWithChildGame = async () => [];
  H.GetVideWithChildGame = async () => [];
  H.HomePwaSettingPageInfo = async (c) => ({
    pwaJumpDomainList: [], domainList: [], apkUrl: '', iosUrl: '', pwaUrl: siteOrigin(c),
    appName: 'HGNICE', version: '1.0.0', downloadUrl: `${siteOrigin(c)}/#/downloadCenter`,
  });
  H.GetAppDownloadConfigList = async (c) => ({ list: [], androidUrl: '', iosUrl: '', pwaUrl: siteOrigin(c) });
  H.GetGameTypeList = async () => [
    { gameTypeId: 1, gameTypeName: 'Lottery' }, { gameTypeId: 2, gameTypeName: 'Casino' }, { gameTypeId: 3, gameTypeName: 'Slot' },
  ];
};
