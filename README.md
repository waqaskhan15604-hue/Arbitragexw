# CrossX PRO — Arbitrage Scanner

A self-hosted spot cross-exchange scanner for Binance, MEXC, Bitget and WEEX (only where the installed CCXT version has an adapter).

## What it does
- Fetches spot order books and compares buy asks against sell bids.
- Calculates volume-weighted buy/sell prices for your chosen USDT notional.
- Estimates taker trading fees (uses market defaults unless account-specific fees are available).
- Shows gross spread and estimated net P/L before transfer/rebalancing costs.
- Includes an asset network metadata checker for deposit/withdrawal status, network fees and minimum withdrawals where the exchange adapter exposes them.
- Filters by minimum gross spread and trade size.

## Run locally
1. Install Node.js 20 or newer.
2. Extract this ZIP.
3. Open a terminal in the extracted `crossx_pro` folder.
4. Run:
   ```bash
   npm install
   cp .env.example .env
   npm start
   ```
5. Open http://localhost:3000

## Deploy
This is a Node.js app, not a GitHub Pages-only static site. GitHub Pages cannot run the API server. Push the folder to GitHub, then create a Node web service on Render/Railway/Fly.io and set the start command to `npm start`. Set the root directory to the project folder. Keep API keys in the hosting provider's environment variables, never in frontend files or GitHub.

## Optional API credentials
Public order-book scanning normally does not need keys. Some exchanges require authenticated read-only credentials for account trading fees or complete deposit/withdrawal metadata. If needed, create **read-only** API keys and add them as environment variables:
- `BINANCE_API_KEY`, `BINANCE_API_SECRET`
- `MEXC_API_KEY`, `MEXC_API_SECRET`
- `BITGET_API_KEY`, `BITGET_API_SECRET`, `BITGET_PASSWORD`
- `WEEX_API_KEY`, `WEEX_API_SECRET`, `WEEX_PASSWORD` (only if supported by your CCXT adapter)

Never enable trading or withdrawals on these keys. Never share keys with anyone.

## Important limitations
- WEEX support depends on whether your installed CCXT version exposes a `weex` adapter. The app displays unsupported adapters instead of pretending they work.
- Network status may be unavailable, delayed, region/account-specific, or require authenticated access. The app shows UNKNOWN if it cannot verify it. Do not treat UNKNOWN as OPEN.
- The app does not automatically submit trades or withdrawals.
- "Net estimated" is after estimated buy/sell trading fees but **before** transfer/rebalancing costs. The network checker provides data separately; the app does not silently assume a network is open or subtract an unverified withdrawal fee.
- Arbitrage execution is not guaranteed. Market depth changes, partial fills, fees, minimum order sizes, token contract/network mismatches and transfer delays can eliminate profit.
- For safer cross-exchange arbitrage, many traders pre-fund both exchanges and rebalance separately rather than waiting for an on-chain transfer between buy and sell.

## Security
Do not put API secrets in the browser. Do not commit `.env`. Use read-only permissions only. This tool is an analytics scanner, not financial advice.
