import { type FetchLike } from "./api.js";
export declare const KIT_URL = "https://polyv2-checkout.revenue-agent-jw.workers.dev";
export declare const TOOLS: readonly [{
    readonly name: "search_markets";
    readonly description: "Search live Polymarket markets (Gamma public-search) or list top markets by 24h volume when no query is given. Returns condition IDs, outcome token IDs, negRisk flag and fee schedule.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly query: {
                readonly type: "string";
                readonly description: "Search text, e.g. 'bitcoin'";
            };
            readonly limit: {
                readonly type: "number";
                readonly description: "Max results (1-50, default 10)";
            };
        };
    };
}, {
    readonly name: "get_market";
    readonly description: "Get one Polymarket market by Gamma slug, including outcome token IDs and fee schedule.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly slug: {
                readonly type: "string";
            };
        };
        readonly required: readonly ["slug"];
    };
}, {
    readonly name: "get_orderbook";
    readonly description: "Inspect the live L2 order book for an outcome token ID from the CLOB /book endpoint: best bid/ask, midpoint, spread, depth and top levels.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly tokenId: {
                readonly type: "string";
                readonly description: "Decimal outcome token ID";
            };
            readonly depth: {
                readonly type: "number";
                readonly description: "Top levels to return per side (default 5)";
            };
        };
        readonly required: readonly ["tokenId"];
    };
}, {
    readonly name: "get_market_fees";
    readonly description: "Read CLOB V2 market parameters from GET /clob-markets/{condition_id}: fee details fd {r, e, to}, tick size, min order size, tokens, version.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly conditionId: {
                readonly type: "string";
            };
        };
        readonly required: readonly ["conditionId"];
    };
}, {
    readonly name: "calc_fee_edge";
    readonly description: "Compute the Polymarket taker fee fee = C x rate x (p x (1-p))^exponent and the fee-adjusted edge / breakeven probability for holding to resolution. Fee params come from conditionId (live), a category name, or explicit feeRate/exponent. Optionally walks the live book for slippage when tokenId and side are given.";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly shares: {
                readonly type: "number";
                readonly description: "C, number of shares";
            };
            readonly price: {
                readonly type: "number";
                readonly description: "Execution price p (0-1). Optional if tokenId is given (uses book walk average).";
            };
            readonly fairProb: {
                readonly type: "number";
                readonly description: "Your probability estimate q (0-1). Optional; without it only fees are returned.";
            };
            readonly side: {
                readonly type: "string";
                readonly enum: readonly ["buy", "sell"];
                readonly description: "Default buy";
            };
            readonly role: {
                readonly type: "string";
                readonly enum: readonly ["taker", "maker"];
                readonly description: "Default taker. Makers pay 0 when takerOnly.";
            };
            readonly conditionId: {
                readonly type: "string";
            };
            readonly category: {
                readonly type: "string";
                readonly description: string;
            };
            readonly feeRate: {
                readonly type: "number";
            };
            readonly exponent: {
                readonly type: "number";
            };
            readonly tokenId: {
                readonly type: "string";
                readonly description: "Optional: walk this token's live L2 book for slippage";
            };
        };
        readonly required: readonly ["shares"];
    };
}, {
    readonly name: "lint_v1_to_v2_migration";
    readonly description: "Scan a local file or directory for Polymarket CLOB V1 patterns that break on CLOB V2 (legacy SDKs, feeRateBps, nonce/taker order fields, builder HMAC auth, V1 exchange addresses, pre-cutover host, deprecated /fee-rate).";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {
            readonly path: {
                readonly type: "string";
                readonly description: "Local file or directory";
            };
        };
        readonly required: readonly ["path"];
    };
}, {
    readonly name: "clob_health";
    readonly description: "Check that the Polymarket CLOB API is reachable (GET /ok and /time).";
    readonly inputSchema: {
        readonly type: "object";
        readonly properties: {};
    };
}];
export declare function callTool(name: string, args?: any, fetchImpl?: FetchLike): Promise<any>;
