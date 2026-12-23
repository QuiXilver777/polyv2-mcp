// Tool implementations shared by the CLI and the MCP server.
import { searchMarkets, getBook, inspectBook, getClobMarketInfo, getMarketBySlug, clobHealth } from "./api.js";
import { CATEGORY_TAKER_RATES, edgeAnalysis, takerFee, walkBook } from "./fees.js";
import { lintPath } from "./lint.js";
export const KIT_URL = "https://polyv2-checkout.revenue-agent-jw.workers.dev";
async function resolveFee(args, fetchImpl) {
    if (args.feeRate !== undefined) {
        return { fee: { rate: Number(args.feeRate), exponent: args.exponent !== undefined ? Number(args.exponent) : 1, takerOnly: true }, source: "user-supplied" };
    }
    if (args.conditionId) {
        const info = await getClobMarketInfo(args.conditionId, fetchImpl);
        if (!info.feeDetails)
            return { fee: { rate: 0, exponent: 0, takerOnly: true }, source: `clob-markets/${args.conditionId}: no fd (market charges no fees)` };
        return { fee: info.feeDetails, source: `https://clob.polymarket.com/clob-markets/${args.conditionId} fd` };
    }
    if (args.category) {
        const key = args.category.toLowerCase();
        if (!(key in CATEGORY_TAKER_RATES))
            throw new Error("unknown category. Use one of: " + Object.keys(CATEGORY_TAKER_RATES).join(", "));
        return { fee: { rate: CATEGORY_TAKER_RATES[key], exponent: args.exponent !== undefined ? Number(args.exponent) : 1, takerOnly: true }, source: "category table https://docs.polymarket.com/trading/fees" };
    }
    throw new Error("provide conditionId, category, or feeRate");
}
export const TOOLS = [
    {
        name: "search_markets",
        description: "Search live Polymarket markets (Gamma public-search) or list top markets by 24h volume when no query is given. Returns condition IDs, outcome token IDs, negRisk flag and fee schedule.",
        inputSchema: { type: "object", properties: { query: { type: "string", description: "Search text, e.g. 'bitcoin'" }, limit: { type: "number", description: "Max results (1-50, default 10)" } } },
    },
    {
        name: "get_market",
        description: "Get one Polymarket market by Gamma slug, including outcome token IDs and fee schedule.",
        inputSchema: { type: "object", properties: { slug: { type: "string" } }, required: ["slug"] },
    },
    {
        name: "get_orderbook",
        description: "Inspect the live L2 order book for an outcome token ID from the CLOB /book endpoint: best bid/ask, midpoint, spread, depth and top levels.",
        inputSchema: { type: "object", properties: { tokenId: { type: "string", description: "Decimal outcome token ID" }, depth: { type: "number", description: "Top levels to return per side (default 5)" } }, required: ["tokenId"] },
    },
    {
        name: "get_market_fees",
        description: "Read CLOB V2 market parameters from GET /clob-markets/{condition_id}: fee details fd {r, e, to}, tick size, min order size, tokens, version.",
        inputSchema: { type: "object", properties: { conditionId: { type: "string" } }, required: ["conditionId"] },
    },
    {
        name: "calc_fee_edge",
        description: "Compute the Polymarket taker fee fee = C x rate x (p x (1-p))^exponent and the fee-adjusted edge / breakeven probability for holding to resolution. Fee params come from conditionId (live), a category name, or explicit feeRate/exponent. Optionally walks the live book for slippage when tokenId and side are given.",
        inputSchema: {
            type: "object",
            properties: {
                shares: { type: "number", description: "C, number of shares" },
                price: { type: "number", description: "Execution price p (0-1). Optional if tokenId is given (uses book walk average)." },
                fairProb: { type: "number", description: "Your probability estimate q (0-1). Optional; without it only fees are returned." },
                side: { type: "string", enum: ["buy", "sell"], description: "Default buy" },
                role: { type: "string", enum: ["taker", "maker"], description: "Default taker. Makers pay 0 when takerOnly." },
                conditionId: { type: "string" },
                category: { type: "string", description: "One of: " + Object.keys(CATEGORY_TAKER_RATES).join(", ") },
                feeRate: { type: "number" },
                exponent: { type: "number" },
                tokenId: { type: "string", description: "Optional: walk this token's live L2 book for slippage" },
            },
            required: ["shares"],
        },
    },
    {
        name: "lint_v1_to_v2_migration",
        description: "Scan a local file or directory for Polymarket CLOB V1 patterns that break on CLOB V2 (legacy SDKs, feeRateBps, nonce/taker order fields, builder HMAC auth, V1 exchange addresses, pre-cutover host, deprecated /fee-rate).",
        inputSchema: { type: "object", properties: { path: { type: "string", description: "Local file or directory" } }, required: ["path"] },
    },
    {
        name: "clob_health",
        description: "Check that the Polymarket CLOB API is reachable (GET /ok and /time).",
        inputSchema: { type: "object", properties: {} },
    },
];
export async function callTool(name, args = {}, fetchImpl) {
    switch (name) {
        case "search_markets":
            return await searchMarkets(String(args.query ?? ""), Number(args.limit ?? 10), fetchImpl);
        case "get_market": {
            if (!args.slug)
                throw new Error("slug is required");
            const m = await getMarketBySlug(String(args.slug), fetchImpl);
            if (!m)
                throw new Error("market not found");
            return m;
        }
        case "get_orderbook": {
            const b = await getBook(String(args.tokenId ?? ""), fetchImpl);
            return inspectBook(b, Number(args.depth ?? 5));
        }
        case "get_market_fees":
            return (({ raw, ...rest }) => rest)(await getClobMarketInfo(String(args.conditionId ?? ""), fetchImpl));
        case "calc_fee_edge": {
            const shares = Number(args.shares);
            const side = (args.side ?? "buy");
            const role = (args.role ?? "taker");
            let feeSource;
            let conditionId = args.conditionId;
            let walk = undefined;
            let price = args.price !== undefined ? Number(args.price) : undefined;
            if (args.tokenId) {
                const book = await getBook(String(args.tokenId), fetchImpl);
                if (!conditionId && args.feeRate === undefined && !args.category)
                    conditionId = book.market;
                feeSource = await resolveFee({ ...args, conditionId }, fetchImpl);
                walk = walkBook(book, side, shares, feeSource.fee);
                if (price === undefined && walk.avgPrice !== null)
                    price = walk.avgPrice;
            }
            else {
                feeSource = await resolveFee(args, fetchImpl);
            }
            if (price === undefined)
                throw new Error("price is required (or pass tokenId to price from the live book)");
            const feeUsdc = takerFee(shares, price, feeSource.fee, role);
            const base = {
                shares, price, side, role, feeParams: feeSource.fee, feeSource: feeSource.source,
                formula: "fee = C x rate x (p x (1 - p))^exponent, rounded to 5 dp (min 0.00001 USDC)",
                feeUsdc, feePerShare: shares > 0 ? feeUsdc / shares : 0,
            };
            if (args.fairProb !== undefined)
                Object.assign(base, { edge: edgeAnalysis({ shares, price, fairProb: Number(args.fairProb), side, role, fee: feeSource.fee }) });
            if (walk)
                base.bookWalk = walk;
            return base;
        }
        case "lint_v1_to_v2_migration":
            if (!args.path)
                throw new Error("path is required");
            return lintPath(String(args.path));
        case "clob_health":
            return await clobHealth(fetchImpl);
        default:
            throw new Error("unknown tool: " + name);
    }
}
