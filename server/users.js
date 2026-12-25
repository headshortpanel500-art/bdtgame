const T = require('./time');

function userView(u) {
  const amount = Number(u.amount || 0).toFixed(2);
  return {
    userId: u.userId,
    nickName: u.nickName,
    userPhoto: String(u.userPhoto || '1'),
    amount,
    balance: amount,
    usdAmount: '0.00',
    integral: Number(u.points || 0),
    inviteCode: u.inviteCode,
    verifyMethods: { mobile: u.phone || '', email: u.email || '', google: '' },
    isGoogle: false,
    isOpenPointMall: false,
    bindReward: 0,
    channelAmountofCode: '0',
    isPopupCommissionSwitch: false,
    isShowWalletTotalCT: false,
    regType: 1,
    unRead: Number(u.unRead || 0),
    userLoginDate: u.userLoginDate || '',
    vipLevel: Number(u.vipLevel || 0),
    vipExperience: Number(u.vipExp || 0),
    phone: u.phone || '',
    areaCode: u.areaCode || '+880',
    email: u.email || '',
    parentUserId: u.parentUserId || 0,
    parentInviteCode: u.parentInviteCode || '',
    safeAmount: '0.00',
    totalRecharge: Number(u.totalRecharge || 0).toFixed(2),
    totalWithdraw: Number(u.totalWithdraw || 0).toFixed(2),
    uRate: Number(u.uRate || 100),
    trxRate: Number(u.trxRate || 1),
    isOpenOfficialRechargeInputDialog: '0',
    isShowRechargeBankList: '1',
    groupDataShowAuth: [],
    useLanguage: u.useLanguage || 'en',
    mobileBind: true,
    emailBind: !!u.email,
    pwdBind: true,
    hasBettingAuth: true,
    status: 1,
    createdAt: u.createdAt,
  };
}

module.exports = { userView };
