#!/usr/bin/env node
// polyv2-mcp CLI. With no command (or "serve") it runs the MCP server over stdio.
import { callTool, KIT_URL } from "../dist/tools.js";
import { runStdio } from "../dist/mcp.js";
import { formatReport } from "../dist/lint.js";
import { CATEGORY_TAKER_RATES } from "../dist/fees.js";

const HELP = `polyv2-mcp - read-only Polymarket CLOB V2 market inspector, fee/edge calculator and V1->V2 migration linter

Usage:
  polyv2-mcp                          Run the MCP server over stdio (for Claude, Cursor, etc.)
  polyv2-mcp serve                    Same as above
  polyv2-mcp markets [query] [--limit N]
  polyv2-mcp market <slug>
  polyv2-mcp book <token_id> [--depth N]
  polyv2-mcp fees <condition_id>
  polyv2-mcp edge --shares C [--price P] [--prob Q] [--side buy|sell] [--role taker|maker]
                  (--condition <id> | --category NAME | --rate R [--exponent E]) [--token <token_id>]
  polyv2-mcp lint <path> [--json]     Exit code 1 if any error-level V1 pattern is found
  polyv2-mcp health
  polyv2-mcp categories

Categories: ${Object.keys(CATEGORY_TAKER_RATES).join(", ")}

Fee math follows https://docs.polymarket.com/trading/fees and the V2 SDK exponent handling.
PolyV2 Quant Kit (recorder, backtester, neg-risk monitor, V2 execution harness): ${KIT_URL}
`;

function parseArgs(argv) {
  const pos = []; const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2);
      if (v !== undefined) opt[k] = v;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) opt[k] = argv[++i];
      else opt[k] = true;
    } else pos.push(a);
  }
  return { pos, opt };
}

async function main() {
  const { pos, opt } = parseArgs(process.argv.slice(2));
  const cmd = pos[0];
  const out = (x) => process.stdout.write(JSON.stringify(x, null, 2) + "\n");
  if (opt.help || cmd === "help" || cmd === "-h") { process.stdout.write(HELP); return; }
  if (opt.version || cmd === "version") { process.stdout.write("1.0.0\n"); return; }
  try {
    switch (cmd) {
      case undefined:
      case "serve":
      case "mcp":
        runStdio(); return;
      case "markets":
        out(await callTool("search_markets", { query: pos.slice(1).join(" "), limit: opt.limit ? Number(opt.limit) : 10 })); return;
      case "market":
        out(await callTool("get_market", { slug: pos[1] })); return;
      case "book":
        out(await callTool("get_orderbook", { tokenId: pos[1], depth: opt.depth ? Number(opt.depth) : 5 })); return;
      case "fees":
        out(await callTool("get_market_fees", { conditionId: pos[1] })); return;
      case "edge": {
        const r = await callTool("calc_fee_edge", {
          shares: Number(opt.shares ?? 100),
          price: opt.price !== undefined ? Number(opt.price) : undefined,
          fairProb: opt.prob !== undefined ? Number(opt.prob) : undefined,
          side: opt.side, role: opt.role,
          conditionId: opt.condition, category: opt.category,
          feeRate: opt.rate !== undefined ? Number(opt.rate) : undefined,
          exponent: opt.exponent !== undefined ? Number(opt.exponent) : undefined,
          tokenId: opt.token,
        });
        out(r); return;
      }
      case "lint": {
        const r = await callTool("lint_v1_to_v2_migration", { path: pos[1] ?? "." });
        process.stdout.write((opt.json ? JSON.stringify(r, null, 2) : formatReport(r)) + "\n");
        if (r.counts.error > 0) process.exitCode = 1;
        return;
      }
      case "health":
        out(await callTool("clob_health")); return;
      case "categories":
        out(CATEGORY_TAKER_RATES); return;
      default:
        process.stderr.write(`Unknown command: ${cmd}\n\n` + HELP);
        process.exitCode = 2;
    }
  } catch (e) {
    process.stderr.write("Error: " + (e?.message ?? String(e)) + "\n");
    process.exitCode = 2;
  }
}

main();
