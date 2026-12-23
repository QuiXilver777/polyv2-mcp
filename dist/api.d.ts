export declare const GAMMA = "https://gamma-api.polymarket.com";
export declare const CLOB = "https://clob.polymarket.com";
export declare const MARKET_WS = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
export type FetchLike = (url: string, init?: any) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<any>;
    text(): Promise<string>;
}>;
export declare class ApiError extends Error {
    status?: number | undefined;
    constructor(message: string, status?: number | undefined);
}
export interface MarketSummary {
    question: string;
    slug: string;
    conditionId: string;
    active: boolean;
    closed: boolean;
    negRisk: boolean;
    enableOrderBook: boolean;
    outcomes: string[];
    outcomePrices: string[];
    tokens: {
        outcome: string;
        tokenId: string;
    }[];
    feesEnabled: boolean | null;
    feeType: string | null;
    feeSchedule: {
        rate: number;
        exponent: number;
        takerOnly: boolean;
        rebateRate?: number;
    } | null;
    bestBid?: number | null;
    bestAsk?: number | null;
    spread?: number | null;
    liquidity?: number | null;
    volume24hr?: number | null;
    endDate?: string | null;
    tickSize?: number | null;
    minOrderSize?: number | null;
}
export declare function summarizeMarket(m: any): MarketSummary;
export declare function searchMarkets(query: string, limit?: number, fetchImpl?: FetchLike): Promise<MarketSummary[]>;
export declare function getMarketBySlug(slug: string, fetchImpl?: FetchLike): Promise<MarketSummary | null>;
export declare function getMarketByCondition(conditionId: string, fetchImpl?: FetchLike): Promise<MarketSummary | null>;
export interface BookLevel {
    price: number;
    size: number;
}
export interface OrderBook {
    market: string;
    asset_id: string;
    timestamp: string;
    hash: string;
    bids: BookLevel[];
    asks: BookLevel[];
    min_order_size?: string;
    tick_size?: string;
    neg_risk?: boolean;
    last_trade_price?: string;
}
export declare function getBook(tokenId: string, fetchImpl?: FetchLike): Promise<OrderBook>;
export interface BookInspection {
    tokenId: string;
    conditionId: string;
    timestamp: string;
    bestBid: number | null;
    bestAsk: number | null;
    midpoint: number | null;
    spread: number | null;
    bidDepthShares: number;
    askDepthShares: number;
    tickSize: string | null;
    minOrderSize: string | null;
    negRisk: boolean | null;
    lastTradePrice: string | null;
    topBids: BookLevel[];
    topAsks: BookLevel[];
}
export declare function inspectBook(b: OrderBook, depth?: number): BookInspection;
export interface ClobMarketInfo {
    conditionId: string;
    tokens: {
        tokenId: string;
        outcome: string;
    }[];
    minTickSize: number | null;
    minOrderSize: number | null;
    feeDetails: {
        rate: number;
        exponent: number;
        takerOnly: boolean;
    } | null;
    feesEnabled: boolean;
    legacyTakerBaseFee?: number;
    rfqEnabled?: boolean;
    version?: string;
    raw: any;
}
export declare function getClobMarketInfo(conditionId: string, fetchImpl?: FetchLike): Promise<ClobMarketInfo>;
export declare function clobHealth(fetchImpl?: FetchLike): Promise<{
    ok: boolean;
    serverTime: number | null;
}>;
