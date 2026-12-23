// Polymarket platform (taker) fee math.
//
// Official docs (https://docs.polymarket.com/trading/fees):
//     fee = C x feeRate x p x (1 - p)
//   C = number of shares traded, p = share price. Makers are never charged fees.
//   Fees are rounded to 5 decimal places; the smallest fee charged is 0.00001 USDC,
//   anything smaller rounds to zero.
//
// Per-market parameters come from GET https://clob.polymarket.com/clob-markets/{condition_id}
// as fd = { r: rate, e: exponent, to: takerOnly } (fd is present only when the market charges fees).
// The official SDKs apply the exponent to the price component:
//   py-clob-client-v2  py_clob_client_v2/fees.py:
//       platform_fee_rate = fee_rate * (price * (1 - price)) ** fee_exponent
//       platform_fee      = (amount / price) * platform_fee_rate      (amount = USDC, so amount/price = shares)
//   @polymarket/ts-sdk packages/client/src/actions/orders/market.ts: same formula.
// With exponent = 1 this is exactly the docs formula. Every live market sampled on 2026-12-23 had exponent 1.

export interface FeeParams {
  rate: number;
  exponent: number;
  takerOnly?: boolean;
}

export const FEE_DOCS_URL = "https://docs.polymarket.com/trading/fees";

/** Category taker fee rates as listed on https://docs.polymarket.com/trading/fees (makers: 0 everywhere). */
export const CATEGORY_TAKER_RATES: Record<string, number> = {
  "crypto-btc-5m-15m": 0.05,
  "crypto-other": 0.01,
  sports: 0.05,
  finance: 0.05,
  tech: 0.05,
  "politics-elections": 0.05,
  "politics-other": 0.01,
  economics: 0.01,
  culture: 0.01,
  weather: 0.01,
  mentions: 0.01,
  geopolitics: 0,
  combos: 0.05,
  other: 0.05,
};

export function roundFee(fee: number): number {
  const r = Math.round((fee + Number.EPSILON) * 1e5) / 1e5;
  return r < 0.00001 ? 0 : r;
}

function checkInputs(shares: number, price: number, fp: FeeParams) {
  if (!Number.isFinite(shares) || shares < 0) throw new Error("shares must be a non-negative number");
  if (!Number.isFinite(price) || price < 0 || price > 1) throw new Error("price must be between 0 and 1");
  if (!Number.isFinite(fp.rate) || fp.rate < 0) throw new Error("fee rate must be a non-negative number");
  if (!Number.isFinite(fp.exponent) || fp.exponent < 0) throw new Error("fee exponent must be a non-negative number");
}

/** Unrounded taker fee in USDC for C shares at price p. */
export function takerFeeRaw(shares: number, price: number, fp: FeeParams): number {
  checkInputs(shares, price, fp);
  return shares * fp.rate * Math.pow(price * (1 - price), fp.exponent);
}

/** Taker fee in USDC, rounded per the docs (5 dp, < 0.00001 rounds to 0). Makers pay 0. */
export function takerFee(shares: number, price: number, fp: FeeParams, role: "taker" | "maker" = "taker"): number {
  if (role === "maker" && fp.takerOnly !== false) { checkInputs(shares, price, fp); return 0; }
  return roundFee(takerFeeRaw(shares, price, fp));
}

/** Fee per share in USDC (unrounded) = rate x (p(1-p))^exponent. */
export function feePerShare(price: number, fp: FeeParams): number {
  return takerFeeRaw(1, price, fp);
}

/** Fee as a fraction of notional (fee / (C x p)). */
export function effectiveFeeRate(price: number, fp: FeeParams): number {
  if (price <= 0) return 0;
  return feePerShare(price, fp) / price;
}

export interface EdgeInput {
  shares: number;
  price: number; // execution price p
  fairProb: number; // your estimated probability q that the share pays $1
  side: "buy" | "sell";
  role?: "taker" | "maker";
  fee: FeeParams;
}

export interface EdgeResult {
  shares: number;
  price: number;
  fairProb: number;
  side: "buy" | "sell";
  role: "taker" | "maker";
  feeUsdc: number;
  feePerShare: number;
  grossEdgePerShare: number;
  netEdgePerShare: number;
  netEdgeUsdc: number;
  breakevenProb: number;
  effectiveFeeRateOnNotional: number;
  profitable: boolean;
}

/**
 * Edge for holding to resolution (share pays $1 if the outcome happens, else $0).
 *  buy : net edge/share = q - p - fee/share ; breakeven q = p + fee/share
 *  sell: net edge/share = p - q - fee/share ; breakeven q = p - fee/share
 */
export function edgeAnalysis(i: EdgeInput): EdgeResult {
  const role = i.role ?? "taker";
  if (!Number.isFinite(i.fairProb) || i.fairProb < 0 || i.fairProb > 1) throw new Error("fairProb must be between 0 and 1");
  if (i.side !== "buy" && i.side !== "sell") throw new Error("side must be buy or sell");
  const feeUsdc = takerFee(i.shares, i.price, i.fee, role);
  const fps = i.shares > 0 ? feeUsdc / i.shares : (role === "maker" && i.fee.takerOnly !== false ? 0 : feePerShare(i.price, i.fee));
  const gross = i.side === "buy" ? i.fairProb - i.price : i.price - i.fairProb;
  const net = gross - fps;
  return {
    shares: i.shares, price: i.price, fairProb: i.fairProb, side: i.side, role,
    feeUsdc, feePerShare: fps,
    grossEdgePerShare: gross, netEdgePerShare: net, netEdgeUsdc: net * i.shares,
    breakevenProb: i.side === "buy" ? i.price + fps : i.price - fps,
    effectiveFeeRateOnNotional: effectiveFeeRate(i.price, i.fee),
    profitable: net > 0,
  };
}

export interface Level { price: number; size: number }

export interface WalkResult {
  side: "buy" | "sell";
  requestedShares: number;
  filledShares: number;
  unfilledShares: number;
  notionalUsdc: number;
  avgPrice: number | null;
  worstPrice: number | null;
  feeUsdc: number;
  levelsUsed: { price: number; size: number; fee: number }[];
}

/**
 * Walk an L2 book as a taker. BUY consumes asks from lowest price up; SELL consumes bids from highest down.
 * Fee is charged per filled level with that level's price (each match happens at the resting order's price).
 */
export function walkBook(book: { bids: Level[]; asks: Level[] }, side: "buy" | "sell", shares: number, fp: FeeParams): WalkResult {
  if (!Number.isFinite(shares) || shares <= 0) throw new Error("shares must be a positive number");
  const levels = side === "buy"
    ? [...book.asks].sort((a, b) => a.price - b.price)
    : [...book.bids].sort((a, b) => b.price - a.price);
  let remaining = shares, notional = 0, fee = 0;
  const used: WalkResult["levelsUsed"] = [];
  for (const lv of levels) {
    if (remaining <= 1e-12) break;
    if (!(lv.size > 0)) continue;
    const take = Math.min(remaining, lv.size);
    const f = takerFeeRaw(take, lv.price, fp);
    used.push({ price: lv.price, size: take, fee: roundFee(f) });
    notional += take * lv.price;
    fee += f;
    remaining -= take;
  }
  const filled = shares - remaining;
  return {
    side, requestedShares: shares, filledShares: filled, unfilledShares: Math.max(0, remaining),
    notionalUsdc: notional, avgPrice: filled > 0 ? notional / filled : null,
    worstPrice: used.length ? used[used.length - 1].price : null,
    feeUsdc: roundFee(fee), levelsUsed: used,
  };
}
