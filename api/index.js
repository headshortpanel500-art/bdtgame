// Vercel serverless entry: wraps the same Express app used by server/index.js.
// On Vercel the JSON file store lives in /tmp (seeded from the bundled data/db.json);
// set MONGODB_URI in Vercel env vars for shared persistent data.
const { app, initApp } = require('../server/index');

let ready = null;

module.exports = async function handler(req, res) {
  if (!ready) ready = initApp();
  try {
    await ready;
  } catch (e) {
    ready = null;
    console.error('[api] init failed', e);
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: null, code: 1, msg: 'Server init error', msgCode: 1 }));
    return;
  }
  return app(req, res);
};
