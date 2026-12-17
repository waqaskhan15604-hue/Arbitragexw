import express from "express";
import cors from "cors";
import ccxt from "ccxt";
import dotenv from "dotenv";

dotenv.config();
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const PORT = process.env.PORT || 3000;
const EXCHANGES = ["binance", "mexc", "bitget", "weex"];
const instances = {};

function makeExchange(id) {
  if (instances[id]) return instances[id];
  const Exchange = ccxt[id];
  if (!Exchange) return null;
  const key = process.env[`${id.toUpperCase()}_API_KEY`];
  const secret = process.env[`${id.toUpperCase()}_API_SECRET`];
  const password = process.env[`${id.toUpperCase()}_PASSWORD`];
  const ex = new Exchange({
    apiKey: key || undefined,
    secret: secret || undefined,
    password: password || undefined,
    enableRateLimit: true,
    timeout: 15000,
    options: { defaultType: "spot" }
  });
  instances[id] = ex;
  return ex;
}

const num = (v, d=0) => Number.isFinite(Number(v)) ? Number(v) : d;
const feeRate = (ex, market) => {
  const f = market?. taker;
  return Number.isFinite(f) ? f : 0.001;
};

app.get("/api/status", (_req,res) => {
  res.json({
    exchanges: EXCHANGES.map(id => ({ id, supported: !!ccxt[id], configured: !!process.env[`${id.toUpperCase()}_API_KEY`] })),
    note: "Market data is public where supported. Deposit/withdrawal status and account-specific fees may require read-only API credentials."
  });
});

app.get("/api/scan", async (req,res) => {
  const quote = String(req.query.quote || "USDT").toUpperCase();
  const minSpread = Math.max(0, num(req.query.minSpread, 1));
  const amountUsd = Math.max(10, num(req.query.amount, 100));
  const ids = EXCHANGES.filter(id => ccxt[id]);
  const results = await Promise.all(ids.map(async id => {
    const ex = makeExchange(id);
    try {
      await ex.loadMarkets();
      const symbols = Object.keys(ex.markets).filter(s => s.endsWith("/"+quote) && ex.markets[s]?.spot && ex.markets[s]?.active !== false);
      const books = await Promise.all(symbols.map(async symbol => {
        try {
          const ob = await ex.fetchOrderBook(symbol, 20);
          return [symbol, ob];
        } catch { return null; }
      }));
      return { id, markets: ex.markets, books: Object.fromEntries(books.filter(Boolean)) };
    } catch (e) {
      return { id, error: e.message, markets: {}, books: {} };
    }
  }));
  const opportunities = [];
  for (let i=0;i<results.length;i++) for (let j=0;j<results.length;j++) {
    if (i===j) continue;
    const buyEx=results[i], sellEx=results[j];
    for (const [symbol,buyBook] of Object.entries(buyEx.books || {})) {
      const sellBook=sellEx.books?.[symbol];
      if (!sellBook || !buyBook.asks?.length || !sellBook.bids?.length) continue;
      const buyMarket=buyEx.markets[symbol], sellMarket=sellEx.markets[symbol];
      const buyFee=feeRate(buyEx,buyMarket), sellFee=feeRate(sellEx,sellMarket);
      let remaining=amountUsd, qty=0, cost=0;
      for (const [price, volume] of buyBook.asks) {
        const take=Math.min(volume, remaining/price);
        qty+=take; cost+=take*price; remaining-=take*price;
        if (remaining<=0) break;
      }
      if (remaining>0 || qty<=0) continue;
      let sellRemaining=qty, proceeds=0;
      for (const [price, volume] of sellBook.bids) {
        const take=Math.min(volume,sellRemaining);
        proceeds+=take*price; sellRemaining-=take;
        if (sellRemaining<=1e-12) break;
      }
      if (sellRemaining>1e-10) continue;
      const avgBuy=cost/qty, avgSell=proceeds/qty;
      const buyCost=cost*(1+buyFee), sellNet=proceeds*(1-sellFee);
      const grossSpread=(avgSell/avgBuy-1)*100;
      const netBeforeTransfer=(sellNet-buyCost);
      const netPct=(netBeforeTransfer/buyCost)*100;
      if (grossSpread < minSpread) continue;
      opportunities.push({
        symbol, base:symbol.split("/")[0], quote,
        buyExchange:buyEx.id, sellExchange:sellEx.id,
        buyPrice:avgBuy, sellPrice:avgSell, qty,
        grossSpread, netBeforeTransfer, netPct,
        buyFeeRate:buyFee, sellFeeRate:sellFee,
        buyDepthUsd:cost, sellDepthUsd:proceeds,
        timestamp:Date.now(),
        networkStatus:"UNKNOWN",
        transferFee:null,
        executable:false,
        reason:"Market depth checked; transfer route must be verified."
      });
    }
  }
  opportunities.sort((a,b)=>b.netPct-a.netPct);
  res.json({ opportunities: opportunities.slice(0,250), exchangeErrors: results.filter(x=>x.error).map(x=>({exchange:x.id,error:x.error})), amountUsd, minSpread, disclaimer:"Net estimates include taker trading fees where known (otherwise 0.1% estimate). Transfer fees, network availability, slippage beyond fetched depth, and account restrictions are not confirmed." });
});

app.get("/api/networks/:exchange/:asset", async (req,res) => {
  const id=req.params.exchange.toLowerCase(), asset=req.params.asset.toUpperCase();
  const ex=makeExchange(id);
  if (!ex) return res.status(400).json({error:"Exchange adapter unavailable in this CCXT version."});
  try {
    await ex.loadMarkets();
    if (!ex.has.fetchCurrencies) return res.json({exchange:id,asset,status:"UNKNOWN",networks:[],message:"This exchange adapter does not expose currency/network metadata."});
    const currencies=await ex.fetchCurrencies();
    const c=currencies[asset];
    if (!c) return res.json({exchange:id,asset,status:"UNKNOWN",networks:[],message:"Asset/network metadata not returned."});
    const networks=Object.entries(c.networks||{}).map(([network,n])=>({
      network,
      deposit: n.deposit ?? null,
      withdraw: n.withdraw ?? null,
      fee: n.fee ?? null,
      minWithdraw: n.limits?.withdraw?.min ?? null,
      id: n.id ?? null
    }));
    res.json({exchange:id,asset,deposit:c.deposit??null,withdraw:c.withdraw??null,networks,source:"exchange adapter"});
  } catch(e) {
    res.status(200).json({exchange:id,asset,status:"UNKNOWN",networks:[],message:e.message});
  }
});

app.get("/api/fees/:exchange/:symbol", async (req,res) => {
  const id=req.params.exchange.toLowerCase(), symbol=req.params.symbol.toUpperCase().replace("-","/");
  const ex=makeExchange(id);
  if (!ex) return res.status(400).json({error:"Exchange adapter unavailable."});
  try {
    await ex.loadMarkets();
    const market=ex.market(symbol);
    let trading={maker:market.maker,taker:market.taker,source:"market defaults"};
    if (ex.has.fetchTradingFees && ex.apiKey) {
      try { const all=await ex.fetchTradingFees(); if(all[symbol]) trading={...all[symbol],source:"account fees"}; } catch {}
    }
    res.json({exchange:id,symbol,trading});
  } catch(e) { res.status(400).json({error:e.message}); }
});

app.listen(PORT, () => console.log(`CrossX PRO running on http://localhost:${PORT}`));
