// Minimal persistence layer: uses MongoDB when MONGODB_URI is reachable, otherwise a local JSON file.
// Same method surface either way so handlers never care which backend is active.
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUNDLED_FILE = path.join(__dirname, '..', 'data', 'db.json');
const IS_VERCEL = !!process.env.VERCEL;
const DATA_DIR = IS_VERCEL ? path.join(os.tmpdir(), 'hgnice-data') : path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'db.json');

const state = { mode: 'file', data: {}, client: null, db: null };

function loadFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE) && IS_VERCEL) {
    try {
      if (fs.existsSync(BUNDLED_FILE)) fs.copyFileSync(BUNDLED_FILE, FILE);
    } catch (e) { console.error('[db] seed copy failed:', e.message); }
  }
  if (fs.existsSync(FILE)) {
    try { state.data = JSON.parse(fs.readFileSync(FILE, 'utf8') || '{}'); } catch { state.data = {}; }
  }
}

function saveFile() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(state.data, null, 0));
}

function col(name) {
  if (!state.data[name]) state.data[name] = [];
  return state.data[name];
}

function matchOne(doc, q) {
  if (!q) return true;
  for (const k of Object.keys(q)) {
    const cond = q[k];
    const val = doc[k];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      for (const op of Object.keys(cond)) {
        const c = cond[op];
        if (op === '$in' && !cond.$in.some((x) => JSON.stringify(x) === JSON.stringify(val))) return false;
        else if (op === '$nin' && cond.$in.some((x) => JSON.stringify(x) === JSON.stringify(val))) return false;
        else if (op === '$ne' && JSON.stringify(val) === JSON.stringify(c)) return false;
        else if (op === '$gt' && !(val > c)) return false;
        else if (op === '$gte' && !(val >= c)) return false;
        else if (op === '$lt' && !(val < c)) return false;
        else if (op === '$lte' && !(val <= c)) return false;
        else if (op === '$exists' && (val !== undefined) !== !!c) return false;
        else if (op === '$regex' && !(new RegExp(c).test(String(val ?? '')))) return false;
      }
    } else if (Array.isArray(cond)) {
      if (!cond.some((x) => JSON.stringify(x) === JSON.stringify(val))) return false;
    } else if (val !== cond) {
      if (cond instanceof Date && val instanceof Date) { if (cond.getTime() !== val.getTime()) return false; }
      else if (cond === null || cond === undefined ? val !== cond : String(val) !== String(cond)) {
        if (!(typeof val === 'object' && val !== null && JSON.stringify(val) === JSON.stringify(cond))) return false;
      }
    }
  }
  return true;
}

function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }

async function init() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'hgnice';
  if (uri) {
    try {
      const { MongoClient } = require('mongodb');
      const c = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
      await c.connect();
      await c.db(dbName).command({ ping: 1 });
      state.client = c;
      state.db = c.db(dbName);
      state.mode = 'mongo';
      console.log('[db] connected to MongoDB, db =', dbName);
      return state.mode;
    } catch (e) {
      console.error('[db] MongoDB unreachable (' + String(e.message).split('\n')[0] + ') -> using local file store data/db.json');
    }
  }
  loadFile();
  state.mode = 'file';
  console.log('[db] file store at', FILE);
  return state.mode;
}

const db = {
  init,
  mode: () => state.mode,
  async find(name, q = {}, opts = {}) {
    if (state.db) {
      let cur = state.db.collection(name).find(q);
      if (opts.sort) cur = cur.sort(opts.sort);
      if (opts.limit) cur = cur.limit(opts.limit);
      const arr = await cur.toArray();
      return arr.map((d) => { const { _id, ...rest } = d; return rest; });
    }
    let arr = col(name).filter((d) => matchOne(d, q)).map(clone);
    if (opts.sort) {
      const [[k, dir]] = Object.entries(opts.sort);
      arr.sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * (dir || 1));
    }
    if (opts.limit) arr = arr.slice(0, opts.limit);
    return arr;
  },
  async findOne(name, q = {}) {
    if (state.db) {
      const d = await state.db.collection(name).findOne(q);
      if (!d) return null;
      const { _id, ...rest } = d; return rest;
    }
    const d = col(name).find((x) => matchOne(x, q));
    return d ? clone(d) : null;
  },
  async insert(name, doc) {
    const copy = clone(doc);
    if (state.db) { await state.db.collection(name).insertOne(copy); return doc; }
    col(name).push(copy); saveFile(); return doc;
  },
  async update(name, q, patch) {
    if (state.db) {
      const clean = {}; for (const k of Object.keys(patch)) clean[k] = patch[k];
      const r = await state.db.collection(name).updateMany(q, { $set: clean });
      return r.modifiedCount || 0;
    }
    let n = 0;
    for (const d of col(name)) if (matchOne(d, q)) { Object.assign(d, patch); n++; }
    if (n) saveFile();
    return n;
  },
  async remove(name, q) {
    if (state.db) { const r = await state.db.collection(name).deleteMany(q); return r.deletedCount || 0; }
    const c = col(name); const before = c.length;
    state.data[name] = c.filter((d) => !matchOne(d, q));
    if (c.length !== state.data[name].length) saveFile();
    return before - state.data[name].length;
  },
  async count(name, q = {}) {
    if (state.db) return state.db.collection(name).countDocuments(q);
    return col(name).filter((d) => matchOne(d, q)).length;
  },
};

module.exports = db;
