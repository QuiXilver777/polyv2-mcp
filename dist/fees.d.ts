export interface FeeParams {
    rate: number;
    exponent: number;
    takerOnly?: boolean;
}
export declare const FEE_DOCS_URL = "https://docs.polymarket.com/trading/fees";
/** Category taker fee rates as listed on https://docs.polymarket.com/trading/fees (makers: 0 everywhere). */
export declare const CATEGORY_TAKER_RATES: Record<string, number>;
export declare function roundFee(fee: number): number;
/** Unrounded taker fee in USDC for C shares at price p. */
export declare function takerFeeRaw(shares: number, price: number, fp: FeeParams): number;
/** Taker fee in USDC, rounded per the docs (5 dp, < 0.00001 rounds to 0). Makers pay 0. */
export declare function takerFee(shares: number, price: number, fp: FeeParams, role?: "taker" | "maker"): number;
/** Fee per share in USDC (unrounded) = rate x (p(1-p))^exponent. */
export declare function feePerShare(price: number, fp: FeeParams): number;
/** Fee as a fraction of notional (fee / (C x p)). */
export declare function effectiveFeeRate(price: number, fp: FeeParams): number;
export interface EdgeInput {
    shares: number;
    price: number;
    fairProb: number;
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
export declare function edgeAnalysis(i: EdgeInput): EdgeResult;
export interface Level {
    price: number;
    size: number;
}
export interface WalkResult {
    side: "buy" | "sell";
    requestedShares: number;
    filledShares: number;
    unfilledShares: number;
    notionalUsdc: number;
    avgPrice: number | null;
    worstPrice: number | null;
    feeUsdc: number;
    levelsUsed: {
        price: number;
        size: number;
        fee: number;
    }[];
}
/**
 * Walk an L2 book as a taker. BUY consumes asks from lowest price up; SELL consumes bids from highest down.
 * Fee is charged per filled level with that level's price (each match happens at the resting order's price).
 */
export declare function walkBook(book: {
    bids: Level[];
    asks: Level[];
}, side: "buy" | "sell", shares: number, fp: FeeParams): WalkResult;
