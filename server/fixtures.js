const fs = require('fs');
const path = require('path');
const DIR = path.join(__dirname, 'fixtures');
const cache = {};
function load(name) {
  if (name in cache) return cache[name];
  const f = path.join(DIR, name + '.json');
  if (!fs.existsSync(f)) { cache[name] = null; return null; }
  try {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    // fixtures captured via cap.js are full envelopes; earlier ones are raw data
    cache[name] = j && typeof j === 'object' && 'code' in j && 'data' in j ? j.data : j;
  } catch (e) { cache[name] = null; }
  return cache[name];
}
module.exports = { load };
