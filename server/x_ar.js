// AR cashier (ar-wallet) local stubs.
// The upstream AR cashier lives on apiweb.apiarbpay.com and is unreachable from
// localhost; GetHomeSettings points the cashier base URL at this server so the
// AR pages (arupi / Appeal / kycAppeal / RechargeArUpi) render and operate.
const T = require('./time');

function wrap(data, extra = {}) {
  return { code: '1', msg: 'Succeed', msgCode: '0', data: data === undefined ? null : data, ...extra };
}
function fail(msg, code = '0') {
  return { code, msg: msg || 'error', msgCode: '1', data: null };
}

function arInfo() {
  const now = Date.now();
  const tid = 'T' + now;
  return {
    tid,
    merchantCode: 'AR007',
    merchantName: 'HGNICE',
    paymentExpireTime: 900,
    amount: 1000,
    randomAmount: 0,
    merchantOrder: 'AR' + now,
    platformOrder: 'AR' + now,
    buyOrderNo: '',
    sellOrderNo: '',
    chOrderNo: '',
    createTime: T.fmt(new Date(now)),
    memberId: '',
    externalMemberId: '',
    returnUrl: '',
    orderStatus: '1',
    upiId: 'hgnice@upi',
    utr: '',
    hideUpiCopyButton: 1,
    randomCode: '',
    isPhonepeWakeUp: 1,
  };
}

function install(app) {
  const handlers = {
    'GET /ar-wallet/health': () => ({ status: 'ok', time: Date.now() }),
    'POST /ar-wallet/domainConfig/markAbnormalDomains': () => ({ code: '1', msg: 'Succeed' }),
    'GET /ar-wallet/v4/apiCenter/fetchThirdPartyRechargePageInfoEncryption': () => wrap(arInfo()),
    'POST /ar-wallet/v4/apiCenter/cancellationReasonList': () => wrap([
      { id: 1, reason: 'I no longer need to recharge' },
      { id: 2, reason: 'Payment failed / amount not debited' },
      { id: 3, reason: 'Other reason' },
    ]),
    'POST /ar-wallet/v4/apiCenter/rechargeAppealExist': () => wrap({
      existAppeal: false, appealReason: '', images: '', video: '', url: '',
      isLink: false, orderStatus: 1, isAutoFlag: true,
    }),
    'POST /ar-wallet/v4/apiCenter/getBanks/forBuyAppeal': () => wrap([
      { bankCode: 'paytm', bankName: 'Paytm' },
      { bankCode: 'phonepe', bankName: 'PhonePe' },
      { bankCode: 'googlepay', bankName: 'Google Pay' },
      { bankCode: 'bhim', bankName: 'BHIM UPI' },
    ]),
    'POST /ar-wallet/v4/apiCenter/submitRechargeAppeal': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/subUtr': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/payWithoutUtr': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/noPay': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/subForWakeUp': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/verifyOtp': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/confirmPayment': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/sendOtp': () => wrap(null),
    'POST /ar-wallet/v4/apiCenter/status': () => wrap({ status: '1' }),
    'POST /ar-wallet/v4/apiCenter/onPaymentPageExit': () => wrap(null),
    'GET /ar-wallet/signUp/getCurrentCustomerServiceSystem': () => wrap({ url: '', customerServiceUrl: '', type: 'livechat' }),
  };

  app.use((req, res, next) => {
    const p = req.path;
    if (!p.startsWith('/ar-wallet/')) return next();
    if (p.startsWith('/ar-wallet/files/')) {
      if (req.method === 'PUT' || req.method === 'POST') return res.status(200).json({ code: '1', msg: 'Succeed' });
      return res.status(404).json({ code: '0', msg: 'Not found' });
    }
    // generateFileUrl is convenience for the local upload widget
    if (p === '/ar-wallet/v4/apiCenter/generateFileUrl' && req.method === 'POST') {
      const name = (req.body && (req.body.objectName || req.body.fileName)) || ('file_' + Date.now());
      const url = '/ar-wallet/files/' + encodeURIComponent(String(name));
      return res.json(wrap({ baseUrl: url, signedUrl: url }));
    }
    const key = req.method + ' ' + p;
    const fn = handlers[key];
    if (!fn) return res.json(wrap(null));
    try {
      return res.json(fn(req));
    } catch (e) {
      return res.json(fail(e.message));
    }
  });
  // Any unmatched method on a known ar-wallet path
  app.use((req, res, next) => next());
}

module.exports = { install };
