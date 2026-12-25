// Copies the mirrored frontend (site/) into Vercel's static output dir (public/).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'site');
const dst = path.join(root, 'public');

fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log('[build] copied site -> public');
