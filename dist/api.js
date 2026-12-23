// Read-only Polymarket market data client (no keys, no trading).
// Endpoints verified live on 2026-12-23 against https://docs.polymarket.com:
//   GET https://gamma-api.polymarket.com/markets?slug=...            (Gamma market metadata incl. feesEnabled, feeSchedule, negRisk)
//   GET https://gamma-api.polymarket.com/public-search?q=...         (Gamma search)
//   GET https://clob.polymarket.com/book?token_id=...                (L2 order book summary)
//   GET https://clob.polymarket.com/clob-markets/{condition_id}      (CLOB market info incl. fd fee details, v: "v2")
//   GET https://clob.polymarket.com/ok , /time
export const GAMMA = "https://gamma-api.polymarket.com";
export const CLOB = "https://clob.polymarket.com";
export const MARKET_WS = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
export class ApiError extends Error {
    status;
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
async function getJson(url, fetchImpl = fetch, timeoutMs = 15000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": "polyv2-mcp/1.0 (+https://github.com/QuiXilver777/polyv2-mcp)" }, signal: ctrl.signal });
        if (!res.ok) {
            let detail = "";
            try {
                detail = (await res.text()).slice(0, 200);
            }
            catch { /* ignore */ }
            throw new ApiError(`HTTP ${res.status} from ${url.split("?")[0]}${detail ? ": " + detail : ""}`, res.status);
        }
        return await res.json();
    }
    finally {
        clearTimeout(t);
    }
}
function parseMaybeJsonArray(v) {
    if (Array.isArray(v))
        return v.map(String);
    if (typeof v === "string") {
        try {
            const a = JSON.parse(v);
            return Array.isArray(a) ? a.map(String) : [];
        }
        catch {
            return [];
        }
    }
    return [];
}
export function summarizeMarket(m) {
    const outcomes = parseMaybeJsonArray(m.outcomes);
    const ids = parseMaybeJsonArray(m.clobTokenIds);
    const num = (x) => (x === undefined || x === null || x === "" ? null : Number(x));
    return {
        question: m.question ?? m.title ?? "",
        slug: m.slug ?? "",
        conditionId: m.conditionId ?? "",
        active: !!m.active, closed: !!m.closed,
        negRisk: !!m.negRisk,
        enableOrderBook: !!m.enableOrderBook,
        outcomes,
        outcomePrices: parseMaybeJsonArray(m.outcomePrices),
        tokens: ids.map((tokenId, i) => ({ outcome: outcomes[i] ?? String(i), tokenId })),
        feesEnabled: m.feesEnabled ?? null,
        feeType: m.feeType ?? null,
        feeSchedule: m.feeSchedule ? { rate: Number(m.feeSchedule.rate), exponent: Number(m.feeSchedule.exponent), takerOnly: !!m.feeSchedule.takerOnly, rebateRate: m.feeSchedule.rebateRate !== undefined ? Number(m.feeSchedule.rebateRate) : undefined } : null,
        bestBid: num(m.bestBid), bestAsk: num(m.bestAsk), spread: num(m.spread),
        liquidity: num(m.liquidityNum ?? m.liquidity), volume24hr: num(m.volume24hr),
        endDate: m.endDate ?? null,
        tickSize: num(m.orderPriceMinTickSize), minOrderSize: num(m.orderMinSize),
    };
}
export async function searchMarkets(query, limit = 10, fetchImpl) {
    const lim = Math.max(1, Math.min(50, Math.floor(limit)));
    if (query && query.trim()) {
        const data = await getJson(`${GAMMA}/public-search?q=${encodeURIComponent(query.trim())}&limit_per_type=${lim}`, fetchImpl);
        const out = [];
        for (const ev of data.events ?? [])
            for (const m of ev.markets ?? []) {
                if (m.closed)
                    continue;
                out.push(summarizeMarket(m));
                if (out.length >= lim)
                    return out;
            }
        return out;
    }
    const data = await getJson(`${GAMMA}/markets?active=true&closed=false&limit=${lim}&order=volume24hr&ascending=false`, fetchImpl);
    return (Array.isArray(data) ? data : []).map(summarizeMarket);
}
export async function getMarketBySlug(slug, fetchImpl) {
    const data = await getJson(`${GAMMA}/markets?slug=${encodeURIComponent(slug)}`, fetchImpl);
    const m = Array.isArray(data) ? data[0] : data;
    return m ? summarizeMarket(m) : null;
}
export async function getMarketByCondition(conditionId, fetchImpl) {
    const data = await getJson(`${GAMMA}/markets?condition_ids=${encodeURIComponent(conditionId)}`, fetchImpl);
    const m = Array.isArray(data) ? data[0] : data;
    return m ? summarizeMarket(m) : null;
}
export async function getBook(tokenId, fetchImpl) {
    if (!/^[0-9]+$/.test(tokenId))
        throw new Error("token_id must be a decimal outcome token ID (see the market's tokens)");
    const b = await getJson(`${CLOB}/book?token_id=${encodeURIComponent(tokenId)}`, fetchImpl);
    const lv = (a) => (a ?? []).map((x) => ({ price: Number(x.price), size: Number(x.size) }));
    return { ...b, bids: lv(b.bids), asks: lv(b.asks) };
}
export function inspectBook(b, depth = 5) {
    const bids = [...b.bids].sort((x, y) => y.price - x.price);
    const asks = [...b.asks].sort((x, y) => x.price - y.price);
    const bestBid = bids.length ? bids[0].price : null;
    const bestAsk = asks.length ? asks[0].price : null;
    return {
        tokenId: b.asset_id, conditionId: b.market, timestamp: b.timestamp,
        bestBid, bestAsk,
        midpoint: bestBid !== null && bestAsk !== null ? (bestBid + bestAsk) / 2 : null,
        spread: bestBid !== null && bestAsk !== null ? bestAsk - bestBid : null,
        bidDepthShares: bids.reduce((s, l) => s + l.size, 0),
        askDepthShares: asks.reduce((s, l) => s + l.size, 0),
        tickSize: b.tick_size ?? null, minOrderSize: b.min_order_size ?? null,
        negRisk: b.neg_risk ?? null, lastTradePrice: b.last_trade_price ?? null,
        topBids: bids.slice(0, depth), topAsks: asks.slice(0, depth),
    };
}
export async function getClobMarketInfo(conditionId, fetchImpl) {
    if (!/^0x[0-9a-fA-F]{64}$/.test(conditionId))
        throw new Error("condition_id must be a 0x-prefixed 32-byte hex string");
    let d;
    let lastErr;
    for (let i = 0; i < 3; i++) {
        try {
            d = await getJson(`${CLOB}/clob-markets/${conditionId}`, fetchImpl);
            lastErr = undefined;
            break;
        }
        catch (e) {
            lastErr = e;
            if (!(e instanceof ApiError) || e.status !== 404)
                throw e;
            await new Promise(r => setTimeout(r, 400 * (i + 1)));
        }
    }
    if (lastErr) {
        // Observed 2026-12-23: /clob-markets intermittently returns 404 "market not found" for valid markets.
        // Fall back to Gamma, which carries the same fee schedule.
        const g = await getJson(`${GAMMA}/markets?condition_ids=${conditionId}`, fetchImpl);
        const m = Array.isArray(g) ? g[0] : g;
        if (!m)
            throw lastErr;
        const fs = m.feesEnabled !== false && m.feeSchedule ? { r: m.feeSchedule.rate, e: m.feeSchedule.exponent, to: m.feeSchedule.takerOnly } : undefined;
        const toks = parseMaybeJsonArray(m.clobTokenIds);
        const outs = parseMaybeJsonArray(m.outcomes);
        d = { c: m.conditionId, t: toks.map((t, i) => ({ t, o: outs[i] ?? String(i) })), mts: m.orderPriceMinTickSize, mos: m.orderMinSize, fd: fs, tbf: m.takerBaseFee, rfqe: m.rfqEnabled, v: "gamma-fallback" };
    }
    const fd = d.fd && d.fd.r !== null && d.fd.r !== undefined ? { rate: Number(d.fd.r), exponent: Number(d.fd.e ?? 0), takerOnly: d.fd.to !== false } : null;
    return {
        conditionId: d.c ?? conditionId,
        tokens: (d.t ?? []).map((x) => ({ tokenId: String(x.t), outcome: String(x.o) })),
        minTickSize: d.mts ?? null, minOrderSize: d.mos ?? null,
        feeDetails: fd, feesEnabled: fd !== null && fd.rate > 0,
        legacyTakerBaseFee: d.tbf, rfqEnabled: d.rfqe, version: d.v, raw: d,
    };
}
export async function clobHealth(fetchImpl) {
    const ok = await getJson(`${CLOB}/ok`, fetchImpl);
    let t = null;
    try {
        t = Number(await getJson(`${CLOB}/time`, fetchImpl));
    }
    catch {
        t = null;
    }
    return { ok: ok === "OK" || ok === true, serverTime: t };
}
