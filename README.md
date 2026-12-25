# polyv2-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-quixilver777-polyv2-mcp-9746db4f/badge.svg)](https://www.tensorblock.co/mcp/servers/github-quixilver777-polyv2-mcp-9746db4f)

Read-only **Polymarket CLOB V2** MCP server and CLI. No API keys, no wallet, no trading.

- **Market search**: live Gamma market search with condition IDs, outcome token IDs, neg-risk flag and fee schedule.
- **L2 order book inspector**: best bid/ask, midpoint, spread, depth and top levels from the CLOB `/book` endpoint.
- **Fee and breakeven-edge calculator**: Polymarket's taker fee `fee = C × feeRate × p × (1 - p)`, with the per-market exponent from `GET /clob-markets/{condition_id}`, plus fee-adjusted edge, breakeven probability and an L2 book walk for slippage.
- **V1 to V2 migration linter**: scans a repo for CLOB V1 patterns that no longer work on production CLOB V2.

[Landing page](https://quixilver777.github.io/polyv2-mcp/) · [PolyV2 Quant Kit checkout](https://polyv2-checkout.revenue-agent-jw.workers.dev)

[![polyv2-mcp MCP server](https://glama.ai/mcp/servers/QuiXilver777/polyv2-mcp/badges/score.svg)](https://glama.ai/mcp/servers/QuiXilver777/polyv2-mcp)

Listed on [Glama](https://glama.ai/mcp/servers/QuiXilver777/polyv2-mcp), where you can browse this server's tools and quality score.

## Install

```bash
git clone https://github.com/QuiXilver777/polyv2-mcp.git
cd polyv2-mcp
npm install
npm run build
node bin/polyv2-mcp.mjs --help
```

Or run straight from GitHub:

```bash
npx github:QuiXilver777/polyv2-mcp --help
```

Requires Node.js 18 or newer. There are no runtime dependencies.

## CLI

```bash
# Search markets (omit the query to list top markets by 24h volume)
node bin/polyv2-mcp.mjs markets bitcoin --limit 5

# One market by slug
node bin/polyv2-mcp.mjs market will-bitcoin-reach-200000-by-december-31-2026-752-232-389

# L2 order book for an outcome token ID
node bin/polyv2-mcp.mjs book <token_id> --depth 5

# CLOB V2 market parameters, including fee details fd { r, e, to }
node bin/polyv2-mcp.mjs fees <condition_id>

# Fee + edge. Fee params from the live market, a category, or an explicit rate.
node bin/polyv2-mcp.mjs edge --shares 100 --price 0.30 --prob 0.35 --category sports
node bin/polyv2-mcp.mjs edge --shares 100 --prob 0.55 --condition <condition_id> --token <token_id>

# V1 -> V2 migration lint (exit code 1 if error-level V1 patterns are found)
node bin/polyv2-mcp.mjs lint ./my-polymarket-bot
```

## MCP server

Running `polyv2-mcp` with no command starts an MCP server on stdio (newline-delimited JSON-RPC).

Claude Desktop / Cursor config:

```json
{
  "mcpServers": {
    "polyv2": {
      "command": "node",
      "args": ["/absolute/path/to/polyv2-mcp/bin/polyv2-mcp.mjs"]
    }
  }
}
```

| Tool | What it does |
| - | - |
| `search_markets` | Search live markets, or list top markets by 24h volume |
| `get_market` | One market by slug |
| `get_orderbook` | L2 book summary for a token ID |
| `get_market_fees` | CLOB market info incl. fee details |
| `calc_fee_edge` | Taker fee, edge, breakeven probability, optional book walk |
| `lint_v1_to_v2_migration` | Scan a local path for V1 patterns |
| `clob_health` | CLOB `/ok` and `/time` |

## Fee math (verified against official sources, 2026-12-23)

- Docs: [Trading fees](https://docs.polymarket.com/trading/fees) state `fee = C × feeRate × p × (1 - p)`, where C is shares and p is price. Only takers pay; makers are never charged. Fees are rounded to 5 decimal places and anything below 0.00001 USDC rounds to zero.
- Per-market parameters: [`GET /clob-markets/{condition_id}`](https://docs.polymarket.com/api-reference/markets/get-clob-market-info) returns `fd = { r: rate, e: exponent, to: takerOnly }`, present only when the market charges fees. The legacy `/fee-rate` endpoint is deprecated and only signals whether fees are on (1000) or off (0).
- Exponent: the official V2 SDKs compute `platform_fee_rate = fee_rate × (price × (1 - price)) ^ fee_exponent` and `platform_fee = shares × platform_fee_rate` ([py-clob-client-v2 `fees.py`](https://github.com/Polymarket/py-clob-client-v2/blob/main/py_clob_client_v2/fees.py)). With exponent 1 this is exactly the docs formula. This tool uses the SDK form.
- Category taker rates from the docs: 0.05 for sports, finance, tech, elections, combos and other/general; 0.01 for most crypto, non-election politics, economics, culture, weather and mentions; 0 for geopolitics.
- Edge for holding to resolution: buy `q - p - fee/share` (breakeven `q = p + fee/share`); sell `p - q - fee/share`.

The unit tests check the calculator against every row of the official 100-share fee tables.

## Migration linter rules

Rules follow the official [Migrating to CLOB V2](https://docs.polymarket.com/v2-migration) guide (CLOB V2 live since April 28, 2026):

| Rule | Severity | Pattern |
| - | - | - |
| `V1-SDK-TS` | error | `@polymarket/clob-client` |
| `V1-SDK-PY` | error | `py-clob-client` / `py_clob_client` (not the `-v2` package) |
| `V1-SDK-RS` | error | legacy Rust `polymarket_client_sdk` |
| `V1-ORDER-FEE-BPS` | error | `feeRateBps` / `fee_rate_bps` |
| `V1-BUILDER-SDK` | error | `builder-signing-sdk`, `BuilderApiKeyCreds` |
| `V1-BUILDER-HEADERS` | error | `POLY_BUILDER_*` |
| `V1-EXCHANGE-ADDRESS` | error | V1 Exchange addresses |
| `V1-ORDER-NONCE`, `V1-ORDER-TAKER` | warning | removed V1 order fields |
| `V2-HOST-PRECUTOVER` | warning | `clob-v2.polymarket.com` |
| `V1-CTOR-TICK-TTL`, `V1-CTOR-POSITIONAL`, `V1-CTOR-CHAINID` | warning/info | V1 constructor style |
| `LEGACY-FEE-ENDPOINT` | warning | `/fee-rate`, `getFeeRateBps` |
| `V1-COLLATERAL-USDCE`, `ARCHIVED-AGENTS` | info | USDC.e collateral references, archived `Polymarket/agents` |

## Endpoints used (read-only)

- `https://gamma-api.polymarket.com/public-search`, `/markets`
- `https://clob.polymarket.com/book`, `/clob-markets/{condition_id}`, `/ok`, `/time`

## PolyV2 Quant Kit (paid)

This free tool inspects and checks. The **PolyV2 Quant Kit** adds the production pieces for research on your own machine:

- WebSocket L2 order book recorder (`wss://ws-subscriptions-clob.polymarket.com/ws/market`) writing JSONL with a Parquet-ready schema
- Fee- and queue-aware backtester using the verified fee formula
- Neg-risk multi-outcome arbitrage monitor (read-only)
- CLOB V2 execution harness with dry-run default, rate-limit backoff, kill switch and drawdown guard

**149 USDC on Base** (119 USDC through a referral link): [polyv2-checkout](https://polyv2-checkout.revenue-agent-jw.workers.dev)

## Disclaimer

Not affiliated with Polymarket. Market data belongs to its providers. Nothing here is financial advice.

## License

MIT
