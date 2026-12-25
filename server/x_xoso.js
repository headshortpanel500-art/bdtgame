// XoSo / FXoSo (Vietnam lottery) handlers: issues, play configs, odds, records, results, betting.
const T = require('./time');

module.exports = function register(H, ctx) {
  const { DB, me, fresh, patchUser, pg, money, rid, apiErr } = ctx;

  const pad = T.pad;
  const parseT = T.parseTime;

  // City code keys map to translations code9900..code9945.
  const NORTH_CITIES = [9900, 9901, 9902, 9904, 9905, 9906];
  const CENTRAL_CITIES = [9907, 9908, 9909, 9910, 9911, 9912, 9913, 9914, 9915, 9916, 9917, 9919, 9920, 9922];
  const SOUTH_CITIES = [9924, 9925, 9926, 9927, 9928, 9929, 9930, 9931, 9932, 9933, 9934, 9935, 9936, 9937, 9938, 9940, 9941, 9942, 9943, 9944, 9945];

  const AREAS = [
    { areId: 1, areNameCode: 9480, region: 'north', drawTime: '18:15', cities: NORTH_CITIES },
    { areId: 2, areNameCode: 9481, region: 'south', drawTime: '17:15', cities: CENTRAL_CITIES },
    { areId: 3, areNameCode: 9482, region: 'south', drawTime: '16:15', cities: SOUTH_CITIES },
  ];

  const FUN_ODDS = [99, 50, 30, 20, 15, 12, 10, 9, 8, 7, 8, 9, 10, 12, 15, 20, 30, 50, 99];
  const FUN_PLAYS = FUN_ODDS.map((odds, n) => ({
    oddTypeName: String(n), oddTypeNameCode: 9500 + n, oddsOrAmount: odds,
  }));

  const CATEGORIES = [
    { categoryId: 1, categoryNameCode: 9402, plays: [
      { playId: 1, playNameCode: 9402, betType: 1, mode: 'exact', digits: 2, odds: 99 },
    ] },
    { categoryId: 2, categoryNameCode: 9411, plays: [
      { playId: 2, playNameCode: 9411, betType: 2, mode: 'group', digits: 2, odds: 45 },
    ] },
    { categoryId: 3, categoryNameCode: 9412, plays: [
      { playId: 3, playNameCode: 9412, betType: 3, mode: 'group', digits: 3, odds: 900 },
    ] },
    { categoryId: 4, categoryNameCode: 9413, plays: [
      { playId: 4, playNameCode: 9413, betType: 4, mode: 'group', digits: 4, odds: 9000 },
    ] },
    { categoryId: 5, categoryNameCode: 9420, plays: [
      { playId: 5, playNameCode: 9421, betType: 5, mode: 'exact', digits: 2, odds: 99 },
      { playId: 6, playNameCode: 9425, betType: 6, mode: 'exact', digits: 2, odds: 99, prizeType: 7 },
    ] },
    { categoryId: 6, categoryNameCode: 9440, plays: [
      { playId: 7, playNameCode: 9442, betType: 31, mode: 'exact', digits: 3, odds: 900 },
      { playId: 8, playNameCode: 9443, betType: 32, mode: 'exact', digits: 3, odds: 900, prizeType: 6 },
    ] },
    { categoryId: 7, categoryNameCode: 9450, plays: [
      { playId: 9, playNameCode: 9450, betType: 41, mode: 'exact', digits: 4, odds: 9000 },
    ] },
    { categoryId: 8, categoryNameCode: 9470, plays: [
      { playId: 10, playNameCode: 9472, betType: 51, mode: 'fun', digits: 2, odds: 7, fun: true },
    ] },
  ];

  function findCategory(id) {
    return CATEGORIES.find((c) => String(c.categoryId) === String(id)) || CATEGORIES[0];
  }
  function findPlay(categoryId, playId, betType) {
    const cat = findCategory(categoryId);
    let play = null;
    if (playId !== undefined && playId !== null && playId !== '') {
      play = cat.plays.find((p) => String(p.playId) === String(playId));
    }
    if (!play && betType !== undefined && betType !== null && betType !== '') {
      play = cat.plays.find((p) => String(p.betType) === String(betType));
    }
    return { cat, play: play || cat.plays[0] };
  }

  function hashSeed(seed) {
    let h = 2166136261;
    for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rngFrom(seed) {
    let h = hashSeed(seed);
    return () => {
      h += 0x6D2B79F5;
      let t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function digitStr(rnd, len) {
    let s = '';
    for (let i = 0; i < len; i++) s += Math.floor(rnd() * 10);
    return s;
  }
  function makeDraw(issueNo, region) {
    const rnd = rngFrom(`${issueNo}|${region || 'south'}`);
    const out = [];
    const add = (type, len) => out.push({ resultType: type, result: digitStr(rnd, len) });
    if (region === 'north') {
      add(0, 5); add(1, 5);
      for (let i = 0; i < 2; i++) add(2, 5);
      for (let i = 0; i < 6; i++) add(3, 5);
      for (let i = 0; i < 4; i++) add(4, 4);
      for (let i = 0; i < 6; i++) add(5, 4);
      for (let i = 0; i < 3; i++) add(6, 3);
      for (let i = 0; i < 4; i++) add(7, 2);
    } else {
      add(0, 6); add(1, 5); add(2, 5);
      for (let i = 0; i < 2; i++) add(3, 5);
      for (let i = 0; i < 7; i++) add(4, 4);
      add(5, 4);
      for (let i = 0; i < 3; i++) add(6, 4);
      add(7, 3);
      add(8, 2);
    }
    return out;
  }

  const WEEK_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const weekdayKey = (d) => WEEK_KEYS[d.getDay()];

  function dayInfo(dayStr) {
    const [y, m, d] = dayStr.split('-').map(Number);
    const date = new Date(y, (m || 1) - 1, d || 1);
    return { date, dow: date.getDay(), dayStr, compact: dayStr.replace(/-/g, '') };
  }
  function addDays(dayStr, delta) {
    const [y, m, d] = dayStr.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    dt.setDate(dt.getDate() + delta);
    return T.fmt(dt, false);
  }
  function todayStr() { return T.fmt(new Date(), false); }

  function citiesForDay(area, info) {
    if (area.areId === 1) {
      const idx = ((info.dow + 6) % 7) % area.cities.length;
      return [area.cities[idx]];
    }
    const count = area.areId === 2 ? 3 : 4;
    const start = (info.dow * count) % area.cities.length;
    const out = [];
    for (let i = 0; i < count; i++) out.push(area.cities[(start + i) % area.cities.length]);
    return out;
  }

  function xosoDayData(dayStr, nowMs = Date.now()) {
    const info = dayInfo(dayStr);
    const now = T.nowStr();
    const isToday = dayStr === todayStr();
    const areInfos = AREAS.map((area) => {
      let closing = `${dayStr} ${area.drawTime}:00`;
      if (isToday && parseT(closing) <= nowMs) {
        closing = T.fmt(new Date(nowMs + 40 * 60 * 1000));
      }
      const issues = citiesForDay(area, info).map((cc) => ({
        code: cc, nameCode: cc, cityCode: cc,
        issueNo: `${info.compact}${String(cc).slice(-2)}`,
        type: 1, status: 1, areId: area.areId, endTime: closing,
      }));
      return {
        areId: area.areId, areNameCode: area.areNameCode,
        serverTime: now, closingTime: closing, areIssueNos: issues,
      };
    });
    return { week: weekdayKey(info.date), day: dayStr, areInfos };
  }

  function xosoDays(dateTime, span) {
    let base = todayStr();
    if (dateTime) {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dateTime));
      if (m) base = m[1];
    }
    const list = [];
    const startDelta = dateTime ? -1 : -1;
    const endDelta = dateTime ? 2 : 5;
    for (let i = startDelta; i <= endDelta; i++) list.push(xosoDayData(addDays(base, i)));
    return list;
  }

  function fxPeriodMs(nowMs) {
    return Math.floor(nowMs / 300000) * 300000 + 300000;
  }
  function hhmm(ms) {
    const d = new Date(ms);
    return `${pad(d.getHours())}${pad(d.getMinutes())}`;
  }
  function fxIssueNo(dayCompact, cc, periodTag) {
    return `FX${dayCompact}${String(cc).slice(-2)}-${periodTag}`;
  }
  function fxCitiesForDay(info, count = 4) {
    const start = (info.dow * count) % SOUTH_CITIES.length;
    const out = [];
    for (let i = 0; i < count; i++) out.push(SOUTH_CITIES[(start + i) % SOUTH_CITIES.length]);
    return out;
  }
  function fxDayData(dayStr, opts = {}, nowMs = Date.now()) {
    const info = dayInfo(dayStr);
    const today = todayStr();
    const areId = Number(opts.areId || 1);
    const typeId = Number(opts.typeId || 0);
    const isToday = dayStr === today;
    let cities = fxCitiesForDay(info, 4);
    if (typeId) cities = [typeId];
    else if (isToday) cities = cities.slice(0, 3);

    const issues = cities.map((cc) => {
      let endMs, periodTag;
      if (isToday) {
        endMs = fxPeriodMs(nowMs);
        periodTag = hhmm(endMs);
      } else {
        endMs = parseT(`${dayStr} 23:45:00`);
        periodTag = '2345';
      }
      const issueNo = fxIssueNo(info.compact, cc, periodTag);
      return {
        code: cc, nameCode: cc, cityCode: cc, issueNo,
        type: 2, status: 1, areId,
        endTime: T.fmt(new Date(endMs)),
      };
    });
    const closing = T.fmt(new Date(fxPeriodMs(nowMs)));
    return {
      week: weekdayKey(info.date), day: dayStr,
      areInfos: [{
        areId, areNameCode: 9482, serverTime: T.nowStr(), closingTime: closing,
        areIssueNos: issues,
      }],
    };
  }
  function fxDays(body = {}) {
    const dateTime = body.dateTime || body.day;
    let base = todayStr();
    if (dateTime) {
      const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(dateTime));
      if (m) base = m[1];
    }
    const opts = { areId: Number(body.are ?? body.areId ?? 1) || 1, typeId: Number(body.typeId || 0) || 0 };
    const out = [];
    const end = dateTime ? 1 : 3;
    for (let i = -1; i <= end; i++) out.push(fxDayData(addDays(base, i), opts));
    return out;
  }

  // ---------- Base data ----------
  H.GetXosoGameBaseData = async () => ({
    categorys: CATEGORIES.map((c) => ({ value: c.categoryId, nameCode: c.categoryNameCode })),
    ares: AREAS.map((a) => ({ value: a.areId, nameCode: a.areNameCode })),
    areInfos: [],
  });

  // ---------- Issue lists ----------
  H.GetIssueNoList = async (c) => {
    const b = c.body || {};
    return xosoDays(b.dateTime || b.day || null);
  };
  H.GetFXosoIssueNoList = async (c) => {
    const b = c.body || {};
    return fxDays(b);
  };

  // ---------- Play configuration ----------
  const areaPlayPayload = (body = {}) => ({
    areaConfigList: [{
      areaId: Number(body.areaId ?? body.areId ?? 1) || 1,
      categoryId: 0,
      gameCategoryList: CATEGORIES.map((cat) => ({
        categoryId: cat.categoryId,
        categoryNameCode: cat.categoryNameCode,
        gamePlayList: cat.plays.map((p) => ({
          playId: p.playId, playNameCode: p.playNameCode, betType: p.betType,
          categoryId: cat.categoryId,
          availableBetNumber: 5000, eachIssueBetMaxWinningAmount: 5000000,
        })),
      })),
    }],
  });
  H.GetXosoAreaPlay = async (c) => areaPlayPayload(c.body || {});
  H.GetFXosoAreaPlay = async (c) => areaPlayPayload(c.body || {});

  function areaPlayOdd(body = {}) {
    const { cat, play } = findPlay(body.categoryId, body.playId, body.betType);
    const fun = !!play.fun;
    const digits = Number(play.digits || 2);
    return {
      betMethod: '123',
      betScopeConfig: fun ? '1' : '4321'.slice(4 - digits),
      isThreeNumber: !fun && digits === 3 ? 1 : 0,
      betNumber: fun ? 1 : digits,
      fastSpeciaSelectNo: fun ? '' : '12345',
      fastRandomType: fun ? 0 : 1,
      fastSpeciaType: fun ? 0 : 1,
      fastRandomSelecNo: fun ? '1' : '2,3,4,5',
      perBetNumber: fun ? 1 : digits,
      funPlayOddList: fun ? FUN_PLAYS : [],
      playOddInfo: {
        defaultOdds: 1,
        oddsOrAmount: play.odds,
        bettingAmount: 1000,
        bettingMultiple: '1,2,5,10,20',
      },
      categoryId: cat.categoryId,
      categoryNameCode: cat.categoryNameCode,
      playId: play.playId,
      playNameCode: play.playNameCode,
      betType: play.betType,
    };
  }
  H.GetXosoAreaPlayOdd = async (c) => areaPlayOdd(c.body || {});
  H.GetFXosoAreaPlayOdd = async (c) => areaPlayOdd(c.body || {});

  // ---------- Bet evaluation ----------
  function parseTokens(content, format, digits) {
    const raw = String(content == null ? '' : content).trim();
    if (!raw) return [];
    if (Number(format) === 1) {
      const groups = raw.split(',').map((g) => g.split('|').map((s) => s.trim()).filter(Boolean));
      if (groups.length > 1) {
        let out = [''];
        for (const g of groups) {
          if (!g.length) continue;
          const next = [];
          for (const prefix of out) for (const opt of g) next.push(prefix + opt);
          out = next;
        }
        const combos = out.filter(Boolean);
        if (combos.length) return combos;
      }
      const flat = groups.flat();
      if (flat.length > 1 && flat.every((x) => x.length === digits)) return flat;
      return flat.length ? flat : [raw];
    }
    return raw.split(/[,|]/).map((s) => s.trim()).filter(Boolean);
  }

  function prizeFor(draw, type) {
    const e = draw.find((r) => Number(r.resultType) === Number(type));
    return e ? String(e.result) : '';
  }

  function evalBetRow(b, draw) {
    const mode = b.mode || 'exact';
    const digits = Number(b.digits || 2);
    const odds = Number(b.odds || 10);
    const special = prizeFor(draw, 0);
    const perToken = money(Number(b.initialAmount || 0) * Number(b.bettingMultiple || 1) * Number(b.defaultOdds || 1));

    if (mode === 'fun') {
      const last2 = special.slice(-2).padStart(2, '0');
      const sum = Number(last2[0] || 0) + Number(last2[1] || 0);
      const tokens = parseTokens(b.bettingContent, 3, 1);
      let hits = 0;
      let winOdds = odds;
      for (const tk of tokens) {
        const t = String(tk).trim().toLowerCase();
        let yes = false;
        if (/^\d+$/.test(t)) { yes = Number(t) === sum; if (yes) winOdds = FUN_ODDS[sum] || odds; }
        else if (t === 'big') yes = sum >= 10;
        else if (t === 'small') yes = sum <= 8;
        else if (t === 'odd') yes = sum % 2 === 1;
        else if (t === 'even') yes = sum % 2 === 0;
        else if (t === 'draw') yes = sum === 9;
        if (yes) hits += 1;
      }
      return { hits, winAmount: hits ? money(perToken * winOdds * hits) : 0, winningNum: String(sum), target: String(sum) };
    }

    let base = special;
    if (b.prizeType !== undefined && b.prizeType !== null && b.prizeType !== '') {
      const p = prizeFor(draw, b.prizeType);
      if (p) base = p;
    }
    const target = String(base).slice(-digits).padStart(digits, '0');
    const targetSorted = target.split('').sort().join('');
    const tokens = parseTokens(b.bettingContent, b.bettingFormat, digits);
    let hits = 0;
    for (let tk of tokens) {
      tk = String(tk).replace(/\D/g, '');
      if (!tk) continue;
      if (tk.length > digits) tk = tk.slice(-digits);
      if (tk.length < digits) tk = tk.padStart(digits, '0');
      if (mode === 'group') {
        if (tk.split('').sort().join('') === targetSorted) hits += 1;
      } else if (tk === target) hits += 1;
    }
    return { hits, winAmount: hits ? money(perToken * odds * hits) : 0, winningNum: target, target };
  }

  async function settleUser(userId, family) {
    const rows = await DB.find('bets', { userId, family });
    const nowMs = Date.now();
    for (const b of rows) {
      if (b.status !== 1) continue;
      if (b.endTime && parseT(b.endTime) > nowMs) continue;
      const draw = makeDraw(b.issueNo, b.drawRegion || (family === 'fxoso' ? 'south' : 'south'));
      const ev = evalBetRow(b, draw);
      const status = ev.hits > 0 ? 3 : 2;
      const upd = {
        status, winningAmount: ev.winAmount, winLoseAmount: ev.winAmount,
        winningNum: ev.winningNum, issueNoStatus: 0,
        openingTime: b.endTime || T.nowStr(), settledAt: T.nowStr(),
      };
      await DB.update('bets', { id: b.id }, upd);
      Object.assign(b, upd);
      if (ev.winAmount > 0) {
        const u = await DB.findOne('users', { userId });
        if (u) {
          const next = money(Number(u.amount || 0) + ev.winAmount);
          await DB.update('users', { userId }, { amount: next });
          await DB.insert('transactions', {
            id: rid(), userId, type: 'lottery_win', amount: ev.winAmount, balanceAfter: next,
            remark: `${family} win ${b.issueNo}`, createdAt: T.nowStr(),
          });
        }
      }
    }
  }

  // ---------- Betting ----------
  function categoryById(id) { return findCategory(id); }

  async function placeBets(c, family) {
    const u = await fresh(c);
    const b = c.body || {};
    const list = Array.isArray(b.xosoBettingData) ? b.xosoBettingData : [];
    if (!list.length) throw apiErr('Invalid bet', 1, 1003);
    const areId = Number(b.areId || 1) || 1;
    const area = AREAS.find((a) => a.areId === areId) || AREAS[0];
    const region = area.region;
    const typeId = Number(b.typeId || 0) || 0;
    const issueNo = String(b.issueNo || '');
    if (!issueNo) throw apiErr('Invalid issue', 1, 1003);

    const nowMs = Date.now();
    const nowStr = T.nowStr();
    const parsed = [];
    let totalStake = 0;
    for (const item of list) {
      const cat = categoryById(item.bettingParentType);
      const play = cat.plays.find((p) => String(p.betType) === String(item.bettingType)) || cat.plays[0];
      const totalBetting = Math.max(1, parseInt(item.totalBetting ?? 1, 10) || 1);
      const initialAmount = money(item.initialAmount || 0);
      const multiple = Number(item.bettingMultiple || 1) || 1;
      const defaultOdds = Number(item.defaultOdds || 1) || 1;
      const stake = money(totalBetting * initialAmount * multiple * defaultOdds);
      if (!(stake > 0)) continue;
      totalStake = money(totalStake + stake);
      parsed.push({ cat, play, item, totalBetting, initialAmount, multiple, defaultOdds, stake });
    }
    if (!parsed.length) throw apiErr('Invalid bet amount', 1, 1001);
    if (Number(u.amount || 0) < totalStake) throw apiErr('Insufficient balance', 1, 1008);

    // Determine end time for settlement.
    let endMs;
    const issueDay = /^\d{8}/.test(issueNo) ? `${issueNo.slice(0, 4)}-${issueNo.slice(4, 6)}-${issueNo.slice(6, 8)}` : todayStr();
    const fxPrefix = /^FX(\d{8})/.exec(issueNo);
    if (family === 'fxoso') {
      if (fxPrefix) {
        const tag = (/-(\d{4})$/.exec(issueNo) || [])[1];
        endMs = parseT(`${fxPrefix[1].slice(0, 4)}-${fxPrefix[1].slice(4, 6)}-${fxPrefix[1].slice(6, 8)} ${(tag || '2345').slice(0, 2)}:${(tag || '2345').slice(2, 4)}:00`);
        if (!(endMs > nowMs) || issueDay >= todayStr()) endMs = fxPeriodMs(nowMs);
      } else {
        endMs = fxPeriodMs(nowMs);
      }
    } else if (issueDay >= todayStr()) {
      endMs = nowMs + 15 * 60 * 1000;
    } else {
      endMs = parseT(`${issueDay} ${area.drawTime}:00`);
    }
    const endTime = T.fmt(new Date(endMs));

    const orderNo = String(Date.now()) + String(Math.floor(Math.random() * 900) + 100);
    let balance = money(Number(u.amount || 0) - totalStake);
    await patchUser(u, { amount: balance });
    await ctx.addTx(u, family === 'fxoso' ? 'fxoso_bet' : 'xoso_bet', -totalStake,
      `${family === 'fxoso' ? 'FXoSo' : 'XoSo'} bet ${issueNo}`, balance);

    for (let i = 0; i < parsed.length; i++) {
      const { cat, play, item, totalBetting, initialAmount, multiple, defaultOdds, stake } = parsed[i];
      const betId = rid();
      const row = {
        id: betId, orderNo: i === 0 ? orderNo : `${orderNo}${i}`,
        userId: u.userId, family, gameType: family,
        issueNo, issueNumber: issueNo,
        areId, areNameCode: area.areNameCode,
        typeId: family === 'fxoso' ? (typeId || issueNo.slice(-6, -5) || 0) : 0,
        typeCode: String(Number(issueNo.replace(/^FX/, '').replace(/^(\d{8})(\d{2})-?(\d{4})?.*$/, '$2')) || typeId || 0).padStart(2, '0'),
        nameCode: Number(issueNo.replace(/^FX/, '').replace(/^(\d{8})(\d{2}).*$/, '$2')) || 0,
        categoryId: cat.categoryId, categoryNameCode: cat.categoryNameCode,
        playId: play.playId, playNameCode: play.playNameCode, betType: play.betType,
        mode: play.mode, digits: play.digits, odds: play.odds, prizeType: play.prizeType ?? null,
        fun: !!play.fun,
        bettingParentType: cat.categoryId, bettingType: play.betType,
        bettingFormat: Number(item.bettingFormat || 1),
        bettingContent: String(item.bettingContent || ''),
        totalBetting, initialAmount, bettingMultiple: multiple, defaultOdds,
        amount: stake, realBettingAmount: stake, totalAmount: money(totalBetting * initialAmount * multiple),
        betMultiple: multiple, winLoseAmount: 0, winAmount: 0, winningAmount: 0,
        status: 1, issueNoStatus: 1, winningNum: '',
        drawRegion: region, endTime, createTime: nowStr, createdAt: nowStr,
        openingTime: '',
      };
      // nameCode / typeCode in Vietnamese city codes when possible.
      if (family === 'xoso') {
        const ccMatch = /^\d{8}(\d{2})$/.exec(issueNo);
        row.nameCode = ccMatch ? 9900 + Number(ccMatch[1]) : 0;
      } else {
        const fxMatch = /^FX\d{8}(\d{2})-/.exec(issueNo);
        row.typeCode = fxMatch ? 9900 + Number(fxMatch[1]) : (typeId || 0);
        row.typeId = row.typeCode;
        row.nameCode = row.typeCode;
      }
      await DB.insert('bets', row);
    }
    return { orderNo, amount: totalStake, balance: balance.toFixed(2) };
  }

  H.AddXosoBetting = async (c) => placeBets(c, 'xoso');
  H.AddFXosoBetting = async (c) => placeBets(c, 'fxoso');

  H.CancelXosoBetOrder = async (c) => {
    const u = await fresh(c);
    const b = c.body || {};
    const id = b.orderId ?? b.id ?? b.orderNo;
    if (id === undefined || id === null || id === '') throw apiErr('Order not found', 1, 9007);
    let row = await DB.findOne('bets', { userId: u.userId, id: String(id) });
    if (!row) row = await DB.findOne('bets', { userId: u.userId, orderNo: String(id) });
    if (!row) throw apiErr('Order not found', 1, 9007);
    if (row.status !== 1) throw apiErr('Order cannot be cancelled', 1, 9008);
    const freshU = await fresh(c);
    const refund = money(row.amount || 0);
    const balance = money(Number(freshU.amount || 0) + refund);
    await patchUser(freshU, { amount: balance });
    await ctx.addTx(freshU, 'xoso_cancel', refund, `Cancel ${row.family} bet ${row.issueNo}`, balance);
    await DB.update('bets', { id: row.id }, { status: 5, issueNoStatus: 0, settledAt: T.nowStr() });
    return null;
  };

  // ---------- Records ----------
  function recordView(b) {
    const pending = b.status === 1;
    const draw = pending ? null : makeDraw(b.issueNo, b.drawRegion || 'south');
    const drawRegion = b.drawRegion || (b.family === 'fxoso' ? 'south' : 'south');
    const finalDraw = draw || makeDraw(b.issueNo, drawRegion);
    return {
      id: b.id, orderNo: b.orderNo, issueNo: b.issueNo, issueNumber: b.issueNo,
      areId: b.areId, areNameCode: b.areNameCode, typeCode: b.typeCode, nameCode: b.nameCode,
      bettingParentType: b.categoryId, bettingParentTypeNameCode: b.categoryNameCode,
      bettingType: b.betType, bettingTypeNameCode: b.playNameCode,
      bettingFormat: b.bettingFormat, bettingContent: b.bettingContent,
      totalBetting: b.totalBetting, bettingMultiple: b.bettingMultiple,
      amount: money(b.amount), realBettingAmount: money(b.amount),
      status: b.status, winningAmount: money(b.winningAmount || 0),
      winLoseAmount: money(b.winningAmount || 0),
      issueNoStatus: pending ? 1 : 0,
      createTime: b.createTime, openingTime: b.openingTime || b.endTime || '',
      winningNum: b.winningNum || '', openingResult: pending ? null : finalDraw,
    };
  }

  function filterRecords(rows, b) {
    let list = rows.slice();
    if (b.areId !== undefined && b.areId !== '' && b.areId !== null) list = list.filter((r) => String(r.areId) === String(b.areId));
    if (b.bettingParentType !== undefined && b.bettingParentType !== '' && b.bettingParentType !== null) {
      list = list.filter((r) => String(r.categoryId) === String(b.bettingParentType));
    }
    if (b.typeId !== undefined && b.typeId !== '' && b.typeId !== null) {
      list = list.filter((r) => String(r.typeId) === String(b.typeId) || String(r.typeCode) === String(b.typeId));
    }
    if (b.startDate) {
      const s = String(b.startDate);
      list = list.filter((r) => String(r.createTime || '') >= s);
    }
    if (b.endDate) {
      const e = String(b.endDate);
      list = list.filter((r) => String(r.createTime || '') <= e);
    }
    list.sort((a, z) => String(z.createdAt || z.id).localeCompare(String(a.createdAt || a.id)) || String(z.id).localeCompare(String(a.id)));
    return list;
  }

  async function recordsHandler(c, family) {
    const u = await fresh(c);
    await settleUser(u.userId, family);
    const rows = await DB.find('bets', { userId: u.userId, family });
    const list = filterRecords(rows, c.body || {}).map(recordView);
    return pg(list, c.body || {}, 10);
  }
  H.GetXosoRecordPageList = async (c) => recordsHandler(c, 'xoso');
  H.GetFXosoRecordPageList = async (c) => recordsHandler(c, 'fxoso');

  // ---------- Results ----------
  function xosoResultItems(body = {}) {
    const areId = Number(body.areId || 0) || 0;
    const cityCode = Number(body.cityCode || 0) || 0;
    const nowMs = Date.now();
    const items = [];
    const base = todayStr();
    for (let d = 0; d < 40; d++) {
      const day = addDays(base, -d);
      const info = dayInfo(day);
      for (const area of AREAS) {
        if (areId && area.areId !== areId) continue;
        let cities = citiesForDay(area, info);
        if (cityCode) cities = cities.filter((cc) => cc === cityCode);
        if (!cities.length) continue;
        for (const cc of cities) {
          if (cityCode && cc !== cityCode) continue;
          const issueNo = `${info.compact}${String(cc).slice(-2)}`;
          const t = parseT(`${day} ${area.drawTime}:00`);
          items.push({
            issueNumber: issueNo, issueNo,
            areId: area.areId, areNameCode: area.areNameCode, nameCode: cc, cityCode: cc,
            openingResult: makeDraw(issueNo, area.region),
            openingTime: `${day} ${area.drawTime}:00`,
            resultTime: t,
          });
        }
      }
    }
    items.sort((a, b) => b.resultTime - a.resultTime);
    return items;
  }

  function fxResultItems(body = {}) {
    const typeId = Number(body.typeId || body.cityCode || 0) || 0;
    const nowMs = Date.now();
    const end0 = Math.floor(nowMs / 300000) * 300000;
    const items = [];
    const count = 60;
    for (let i = 1; i <= count; i++) {
      const endMs = end0 - (i - 1) * 300000;
      const d = new Date(endMs);
      const day = T.fmt(d, false);
      const info = dayInfo(day);
      let cities = typeId ? [typeId] : SOUTH_CITIES;
      if (!typeId) {
        const idx = i % SOUTH_CITIES.length;
        cities = [SOUTH_CITIES[idx]];
      }
      for (const cc of cities) {
        const issueNo = fxIssueNo(info.compact, cc, hhmm(endMs));
        items.push({
          issueNumber: issueNo, issueNo,
          areId: Number(body.areId || 1) || 1, typeId: cc, typeCode: cc, nameCode: cc,
          openingResult: makeDraw(issueNo, 'south'),
          openingTime: T.fmt(d),
          resultTime: endMs,
        });
      }
    }
    items.sort((a, b) => b.resultTime - a.resultTime);
    return items;
  }

  H.GetXosoResultPageList = async (c) => pg(xosoResultItems(c.body || {}), c.body || {}, 10);
  H.GetFXosoResultPageList = async (c) => pg(fxResultItems(c.body || {}), c.body || {}, 10);

  H.GetFXosoResult = async (c) => {
    const b = c.body || {};
    const cc = Number(b.typeId || b.areId || 0) || 9924;
    const endMs = fxPeriodMs(Date.now());
    const d = new Date(endMs);
    const day = T.fmt(d, false);
    const issueNo = fxIssueNo(dayInfo(day).compact, cc, hhmm(endMs));
    return {
      issueNumber: issueNo, issueNo, areId: Number(b.areId || 1) || 1,
      typeId: cc, typeCode: cc,
      openingResult: makeDraw(issueNo, 'south'), openingTime: T.fmt(d), status: 2,
    };
  };

  H.GetFXosoUserResult = async (c) => {
    const b = c.body || {};
    const u = await fresh(c);
    const issueNo = String(b.issueNo || '');
    let row = null;
    if (issueNo) row = await DB.findOne('bets', { userId: u.userId, issueNo });
    if (!row) {
      const rows = await DB.find('bets', { userId: u.userId, family: 'fxoso' });
      rows.sort((a, z) => String(z.createdAt).localeCompare(String(a.createdAt)));
      row = rows[0] || null;
    }
    if (!row) return { status: 0, openingResult: [] };
    await settleUser(u.userId, 'fxoso');
    const updated = await DB.findOne('bets', { id: row.id }) || row;
    const draw = makeDraw(updated.issueNo || issueNo, updated.drawRegion || 'south');
    return {
      status: updated.status,
      id: updated.id, orderNo: updated.orderNo, issueNo: updated.issueNo,
      bettingParentTypeNameCode: updated.categoryNameCode, bettingTypeNameCode: updated.playNameCode,
      bettingContent: updated.bettingContent, bettingFormat: updated.bettingFormat,
      totalBetting: updated.totalBetting, bettingMultiple: updated.bettingMultiple,
      realBettingAmount: updated.realBettingAmount, amount: updated.amount,
      winningAmount: money(updated.winningAmount || 0), winningNum: updated.winningNum || '',
      openingResult: draw, createTime: updated.createTime, openingTime: updated.openingTime || '',
      result: { premium: draw.filter((x) => x.resultType === 0).map((x) => x.result).join(',') },
      data: { openingResult: draw, issueNumber: updated.issueNo, bettingContent: updated.bettingContent },
    };
  };
};
