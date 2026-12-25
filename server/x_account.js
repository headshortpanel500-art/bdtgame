// Account, security, messages, customer service and static content handlers.
module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, apiErr } = ctx;

  // ---- verification / binding ----
  H.GetGoogleVerify = async (c) => {
    const u = await fresh(c);
    return { isBindGoogle: !!u.google, google: u.google || '', isOpenGoogle: true };
  };
  H.BindGoogleVerify = async (c) => {
    const u = await me(c);
    const code = String(c.body.verifyCode || c.body.code || '');
    if (code && code !== '123456' && code.length < 4) throw apiErr('Verification code error', 1, 1101);
    await patchUser(u, { google: c.body.email || c.body.google || 'user@gmail.com' });
    return null;
  };
  H.CloseGoogleVerify = async (c) => {
    const u = await me(c);
    await patchUser(u, { google: '' });
    return null;
  };
  H.BindEmail = async (c) => {
    const u = await me(c);
    const email = String(c.body.email || c.body.emailAddress || '');
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw apiErr('Invalid email', 1, 1102);
    await patchUser(u, { email });
    return null;
  };
  H.bindEmail = H.BindEmail;
  H.BindPhone = async (c) => {
    const u = await me(c);
    const phone = String(c.body.phone || c.body.mobile || '').replace(/^\+?880/, '');
    if (phone) await patchUser(u, { phone });
    return null;
  };
  H.GetBalanceByARGame = async (c) => {
    const u = await fresh(c);
    return { amount: Number(u.amount || 0).toFixed(2), balance: Number(u.amount || 0).toFixed(2) };
  };
  H.NotifyARGameRecover = async () => null;
  H.FBMsgSubscribe = async () => null;
  H.UpdateUserFirebaseToken = async () => null;
  H.SaveUserGuidelines = async (c) => { await me(c); return null; };
  H.SaveUserDayRequest = async (c) => { await me(c); return null; };

  // ---- customer service ----
  const CS_GROUPS = [
    { id: 1, groupName: 'Online Customer Service', groupType: 1, icon: '', list: [] },
    { id: 2, groupName: 'Agent Service', groupType: 2, icon: '', list: [] },
  ];
  H.GetCustomerServiceGroup = async () => CS_GROUPS;
  H.GetCustomerServiceTypelist = async () => [
    { id: 1, typeName: 'General', name: 'General' },
    { id: 2, typeName: 'Deposit', name: 'Deposit' },
    { id: 3, typeName: 'Withdraw', name: 'Withdraw' },
  ];
  H.GetCustomerServiceList = async (c) => {
    const b = c.body || {};
    const list = [
      { id: 1, serviceName: 'HGNICE Online Support', account: 'HGNICE_CS', link: 'https://t.me/hgnice_cs', type: Number(b.type || b.groupId || 1), icon: '' },
    ];
    return { list, pageNo: 1, pageSize: 20, totalCount: list.length, totalPage: 1 };
  };
  H.GetAgentServiceTypeList = async () => [
    { id: 1, typeName: 'Agent Support', name: 'Agent Support' },
    { id: 2, typeName: 'Promotion Support', name: 'Promotion Support' },
  ];
  H.GetAgentServiceList = async () => {
    const list = [
      { id: 1, serviceName: 'HGNICE Agent Support', account: 'HGNICE_Agent', link: 'https://t.me/hgnice_agent', type: 1, icon: '' },
    ];
    return { list, pageNo: 1, pageSize: 20, totalCount: list.length, totalPage: 1 };
  };

  // ---- static content ----
  H.GetAgreement = async () => ({
    title: 'User Agreement',
    content: '<p>Welcome to HGNICE. By registering and using this platform you agree to abide by the platform rules, applicable laws and fair-play requirements.</p>',
    subTree: null,
  });
  H.GetPlayingGuide = async () => ({
    title: 'Playing Guide',
    content: [
      { title: '1. Register & Login', content: 'Register with your mobile number, set a password and log in to start playing.' },
      { title: '2. Deposit', content: 'Open Wallet > Recharge, choose a payment channel, complete the transfer and submit the order.' },
      { title: '3. Place a Bet', content: 'Pick a game, select your number or option, set the amount and confirm.' },
      { title: '4. Withdraw', content: 'Open Wallet > Withdraw, bind your bank account or wallet and submit a withdrawal request.' },
    ],
  });
  H.SubmitSuggest = async (c) => {
    await me(c);
    await DB.insert('suggestions', {
      id: ctx.rid(), userId: c.user.userId, content: String(c.body.content || c.body.suggest || '').slice(0, 2000),
      contact: String(c.body.contact || ''), createdAt: ctx.nowStr(),
    });
    return null;
  };

  // ---- site messages ----
  const fallbackMessage = {
    title: 'LIVECHAT',
    siteMessage: "Attention! ! ! To all HGNICE, Curently our customer service only use LIVE CHAT WE DON'T HAVE TELEGRAM ACCOUNT LIVE CHAT available on our website, apart from what we have inform you that this is not HGNICE costumer service, do not provide personal data and transaction outside the application or website for recharge and withdrawal , please be careful with those acting on behalf of HGNICE. Thank You!",
    sort: null,
    addtime: '2025-06-09 15:38:09',
  };
  async function siteMessages() {
    const settings = await DB.findOne('settings', { key: 'site_messages' });
    if (settings && Array.isArray(settings.value)) return settings.value;
    const list = [fallbackMessage];
    await DB.insert('settings', { key: 'site_messages', value: list });
    return list;
  }
  H.GetSiteMessageList = async (c) => {
    const list = await siteMessages();
    const b = c.body || {};
    return pg(list, b, 20);
  };
  H.GetSitePopMsgList = async () => {
    const list = await siteMessages();
    return list.map((m, i) => ({ id: i + 1, ...m, isRead: false }));
  };
  H.GetSiteMessage = H.GetSiteMessageList;
  H.SetOneMessageState = async (c) => {
    const b = c.body || {};
    const id = b.id ?? b.messageId ?? b.siteMessageId;
    const list = await siteMessages();
    const next = list.map((m, i) => (String(m.id ?? i + 1) === String(id) ? { ...m, isRead: true } : m));
    await DB.remove('settings', { key: 'site_messages' });
    await DB.insert('settings', { key: 'site_messages', value: next });
    return null;
  };
  H.SetAllMessageState = async () => {
    const list = await siteMessages();
    const next = list.map((m) => ({ ...m, isRead: true }));
    await DB.remove('settings', { key: 'site_messages' });
    await DB.insert('settings', { key: 'site_messages', value: next });
    return null;
  };
};
