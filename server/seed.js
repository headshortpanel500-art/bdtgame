const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const T = require('./time');

const FIX_DIR = path.join(__dirname, 'fixtures');

async function seedSettings(db) {
  for (const f of fs.readdirSync(FIX_DIR)) {
    if (!f.endsWith('.json')) continue;
    const key = f.replace(/\.json$/, '');
    const exists = await db.findOne('settings', { key });
    if (exists) continue;
    let value;
    try {
      const j = JSON.parse(fs.readFileSync(path.join(FIX_DIR, f), 'utf8'));
      value = j && typeof j === 'object' && 'code' in j && 'data' in j ? j.data : j;
    } catch { continue; }
    await db.insert('settings', { key, value });
  }
}

async function seedUser(db) {
  const username = '880171325198814';
  const existing = await db.findOne('users', { username });
  if (existing) return existing;
  const salt = crypto.randomBytes(8).toString('hex');
  const pwdHash = crypto.createHash('sha256').update(salt + ':Adiat123').digest('hex');
  const initialBalance = parseFloat(process.env.INITIAL_BALANCE || '10000');
  const user = {
    userId: 10001,
    username,
    phone: '171325198814',
    areaCode: '+880',
    numberType: '880',
    pwdHash,
    salt,
    nickName: 'Adiat',
    userPhoto: '1',
    amount: initialBalance,
    usdAmount: 0,
    points: 0,
    vipLevel: 0,
    vipExp: 0,
    inviteCode: '171325198814',
    parentUserId: 0,
    parentInviteCode: '',
    email: '',
    useLanguage: 'en',
    loginFailCount: 0,
    unRead: 0,
    createdAt: T.nowStr(),
    lastLoginTime: '',
    userLoginDate: '',
    status: 1,
  };
  await db.insert('users', user);
  console.log(`[seed] created user ${username} / Adiat123  balance=${initialBalance}`);
  return user;
}

async function runIfNeeded(db) {
  await seedSettings(db);
  await seedUser(db);
  // counters for order ids
  const seq = await db.findOne('counters', { key: 'orderId' });
  if (!seq) await db.insert('counters', { key: 'orderId', value: 100000 });
}

module.exports = { runIfNeeded };
