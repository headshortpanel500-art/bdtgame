# HGNICE local clone (bdtgame)

Same-to-same mirror of `https://hgnice.bet/` (SPA + API). Runs locally on `http://localhost:5173` and is ready for Vercel deployment.

## Local start

```powershell
cd C:\Users\ADIAT\Desktop\hell\clone_hgnice
npm start
# or: node server/index.js
```

Server: `http://localhost:5173` (SPA uses hash routes, e.g. `http://localhost:5173/#/`).

## Login

- Mobile: `171325198814`
- Password: `Adiat123`
- Username: `880171325198814`

## Database

`server/db.js` connects to MongoDB Atlas when `MONGODB_URI` is set and reachable; otherwise it falls back to the JSON store in `data/db.json`.

Create `.env` (or set Vercel env vars) to use Atlas:

```
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<db>?retryWrites=true&w=majority
MONGODB_DB=hgnice
```

The previously supplied URI for user `adiat-db` fails authentication (`bad auth`), so the local instance currently runs on the JSON fallback.

## Vercel deploy

Repo: `https://github.com/headshortpanel500-art/bdtgame` (branch `main`).

1. Import the repo in Vercel (Framework preset: Other). `vercel.json` is included:
   - Build command: `node scripts/build-vercel.js` (copies `site/` -> `public/`)
   - Output directory: `public`
   - API: `api/index.js` exports the Express app as a serverless function
   - Rewrites send `/api/*`, `/ar-wallet/*`, `/web/config`, `/MotoRace/*` and the lottery JSON feeds to the function
2. Add env vars in Vercel:
   - `MONGODB_URI` (+ optional `MONGODB_DB`) for shared persistent data. Strongly recommended: the serverless file fallback writes to `/tmp` and is per-instance/ephemeral, so logins and balances will not be shared across cold starts without Atlas.
3. Deploy. The SPA reads `VITE_API_URL` from `window.location.origin` in `site/index.html`, so it talks to the same deployment origin automatically. Referral/AR URLs are built from the request host and proxy headers.

Local check of the Vercel entry: set `VERCEL=1` in the environment; `server/db.js` then copies the bundled `data/db.json` to the OS temp dir on first load.

## Layout

- `site/` — patched frontend SPA bundles and static assets.
- `server/index.js` — Express app (`/api/webapi/:ep`, `/api/Lottery/:ep`), lottery JSON feeds, WebSocket endpoint `/ws/connect`, static hosting and SPA fallback. Exports `{ app, initApp }`; listens only when run directly.
- `server/lottery.js` — WinGo/TRX/K3/5D/Bingo18/4D/VideoWinGo/MotoRace handlers and odds/issue data.
- `server/x_*.js` — account, safe box, activity/point mall/turntable, promotion/referral, wallet (recharge/withdrawal/bindings), misc, XoSo and AR cashier stubs.
- `server/x_ar.js` — local JSON stubs for `/ar-wallet/*` (health, payment page info, cancellation reasons, appeals, banks, file upload).
- `server/fixtures/` — captured settings/game fixtures; `data/db.json` — JSON database seed.
- `api/index.js` — Vercel serverless entry.
- `scripts/build-vercel.js` — copies `site/` to `public/` for Vercel static hosting.
- `vercel.json` — build, function includes and rewrite rules.

## Notes

- `GetHomeSettings` rewrites `arbApiUrl` and `arbApiDomains` to the request origin so all AR UPI pages (`/arupi`, `/arupi/arupi_v2`, `/arupi/Appeal`, `/arupi/Fail`, `/arupi/Payment`, `/arupi/kycAppeal`, `/arupi/kycAppeal_v2`) and `/wallet/RechargeArUpi` run against local JSON stubs.
- `GetGameUrl` returns a same-origin URL for the lottery cards; clicking Win Go / K3 / 5D / Trx Win / MotoRace navigates to `/saasLottery/<game>?gameCode=...`.
- `/wallet/RechargeArUpi` is an iframe shell driven by `?submitUrl=...&type=...`.
- WebSocket `/ws/connect` is only started in the local long-running server; on Vercel `GetGameInfo` returns an empty `webSocketUrl` and game updates use HTTP polling.
