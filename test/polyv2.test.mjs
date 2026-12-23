import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { takerFee, takerFeeRaw, roundFee, edgeAnalysis, walkBook, CATEGORY_TAKER_RATES } from "../dist/fees.js";
import { lintPath, lintText } from "../dist/lint.js";
import { summarizeMarket, inspectBook, getClobMarketInfo } from "../dist/api.js";
import { callTool } from "../dist/tools.js";
import { handleMessage } from "../dist/mcp.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, "fixtures");

// ---- Fees: values from the official 100-share tables at https://docs.polymarket.com/trading/fees ----
const TABLE_005= [[0.01, 0.05], [0.05, 0.24], [0.10, 0.45], [0.15, 0.64], [0.20, 0.80], [0.25, 0.94], [0.30, 1.05], [0.35, 1.14], [0.40, 1.20], [0.45, 1.24], [0.50, 1.25], [0.55, 1.24], [0.70, 1.05], [0.90, 0.45], [0.95, 0.24], [0.99, 0.05]];
const TABLE_001= [[0.01, 0.01], [0.05, 0.05], [0.10, 0.09], [0.15, 0.13], [0.20, 0.16], [0.25, 0.19], [0.30, 0.21], [0.35, 0.23], [0.40, 0.24], [0.45, 0.25], [0.50, 0.25], [0.65, 0.23], [0.80, 0.16], [0.99, 0.01]];

test("fee matches official 100-share table for rate 0.05 (2-dp display)", () => {
  for (const [p, expected] of TABLE_005) {
    const raw = takerFeeRaw(100, p, { rate: 0.05, exponent: 1 });
    assert.equal(Math.round(raw * 100) / 100, expected, `p=${p}`);
  }
});

test("fee matches official 100-share table for rate 0.01", () => {
  for (const [p, expected] of TABLE_001) {
    const raw = takerFeeRaw(100, p, { rate: 0.01, exponent: 1 });
    assert.equal(Math.round(raw * 100) / 100, expected, `p=${p}`);
  }
});

test("fee is symmetric around 50%", () => {
  assert.equal(takerFeeRaw(100, 0.3, { rate: 0.05, exponent: 1 }).toFixed(10), takerFeeRaw(100, 0.7, { rate: 0.05, exponent: 1 }).toFixed(10));
});

test("exponent generalises the docs formula (SDK: rate x (p(1-p))^e)", () => {
  assert.equal(takerFeeRaw(10, 0.5, { rate: 0.02, exponent: 2 }), 10 * 0.02 * 0.25 ** 2);
  assert.equal(takerFeeRaw(10, 0.5, { rate: 0.02, exponent: 0 }), 10 * 0.02);
});

test("rounding: 5 dp, below 0.00001 rounds to zero", () => {
  assert.equal(roundFee(0.000004), 0);
  assert.equal(roundFee(0.000006), 0.00001);
  assert.equal(roundFee(0.123456789), 0.12346);
  // 0.01 shares at 0.01 with rate 0.01: 0.00000099 -> rounds to 0
  assert.equal(takerFee(0.01, 0.01, { rate: 0.01, exponent: 1 }), 0);
});

test("makers pay no fee when takerOnly", () => {
  assert.equal(takerFee(100, 0.5, { rate: 0.05, exponent: 1, takerOnly: true }, "maker"), 0);
  assert.equal(takerFee(100, 0.5, { rate: 0.05, exponent: 1 }, "taker"), 1.25);
});

test("rejects invalid inputs", () => {
  assert.throws(() => takerFee(10, 1.5, { rate: 0.05, exponent: 1 }));
  assert.throws(() => takerFee(-1, 0.5, { rate: 0.05, exponent: 1 }));
});

test("category table matches docs", () => {
  assert.equal(CATEGORY_TAKER_RATES.sports, 0.05);
  assert.equal(CATEGORY_TAKER_RATES["crypto-other"], 0.01);
  assert.equal(CATEGORY_TAKER_RATES.geopolitics, 0);
});

test("edge analysis: buy breakeven = p + fee/share", () => {
  const e = edgeAnalysis({ shares: 100, price: 0.5, fairProb: 0.55, side: "buy", fee: { rate: 0.05, exponent: 1 } });
  assert.equal(e.feeUsdc, 1.25);
  assert.equal(e.feePerShare, 0.0125);
  assert.ok(Math.abs(e.breakevenProb - 0.5125) < 1e-12);
  assert.ok(Math.abs(e.netEdgeUsdc - 3.75) < 1e-9);
  assert.equal(e.profitable, true);
  const m = edgeAnalysis({ shares: 100, price: 0.5, fairProb: 0.505, side: "buy", role: "maker", fee: { rate: 0.05, exponent: 1 } });
  assert.equal(m.feeUsdc, 0);
  assert.equal(m.profitable, true);
  const s = edgeAnalysis({ shares: 100, price: 0.6, fairProb: 0.5, side: "sell", fee: { rate: 0.05, exponent: 1 } });
  assert.ok(Math.abs(s.breakevenProb - (0.6 - 0.012)) < 1e-12);
});

test("walkBook consumes best levels first and charges fee per level", () => {
  const book = { bids: [{ price: 0.4, size: 50 }, { price: 0.45, size: 50 }], asks: [{ price: 0.6, size: 30 }, { price: 0.5, size: 40 }] };
  const w = walkBook(book, "buy", 60, { rate: 0.05, exponent: 1 });
  assert.deepEqual(w.levelsUsed.map(l => l.price), [0.5, 0.6]);
  assert.equal(w.filledShares, 60);
  assert.ok(Math.abs(w.avgPrice - (40 * 0.5 + 20 * 0.6) / 60) < 1e-12);
  const expectedFee = 40 * 0.05 * 0.25 + 20 * 0.05 * 0.24;
  assert.ok(Math.abs(w.feeUsdc - expectedFee) < 1e-9);
  const s = walkBook(book, "sell", 200, { rate: 0.05, exponent: 1 });
  assert.equal(s.levelsUsed[0].price, 0.45);
  assert.equal(s.unfilledShares, 100);
});

// ---- API parsing ----
test("summarizeMarket parses Gamma string arrays and fee schedule", () => {
  const m = summarizeMarket({ question: "Q", slug: "q", conditionId: "0xabc", outcomes: '["Yes","No"]', clobTokenIds: '["1","2"]', outcomePrices: '["0.4","0.6"]', feesEnabled: true, feeSchedule: { rate: 0.05, exponent: 1, takerOnly: true, rebateRate: 0.15 }, negRisk: false, active: true });
  assert.deepEqual(m.tokens, [{ outcome: "Yes", tokenId: "1" }, { outcome: "No", tokenId: "2" }]);
  assert.equal(m.feeSchedule.rate, 0.05);
});

test("inspectBook sorts bids desc / asks asc regardless of API order", () => {
  const b = inspectBook({ market: "0x1", asset_id: "9", timestamp: "1", hash: "", bids: [{ price: 0.3, size: 1 }, { price: 0.4, size: 2 }], asks: [{ price: 0.7, size: 1 }, { price: 0.6, size: 3 }] }, 5);
  assert.equal(b.bestBid, 0.4);
  assert.equal(b.bestAsk, 0.6);
  assert.ok(Math.abs(b.midpoint - 0.5) < 1e-12);
  assert.equal(b.bidDepthShares, 3);
});

test("getClobMarketInfo maps fd and handles fee-free markets", async () => {
  const cid = "0x" + "a".repeat(64);
  const fake = (body) => async () => ({ ok: true, status: 200, json: async () => body, text: async () => "" });
  const a = await getClobMarketInfo(cid, fake({ c: cid, t: [{ t: "1", o: "Yes" }], mts: 0.01, mos: 5, fd: { r: 0.05, e: 1, to: true }, v: "v2" }));
  assert.deepEqual(a.feeDetails, { rate: 0.05, exponent: 1, takerOnly: true });
  assert.equal(a.feesEnabled, true);
  const b = await getClobMarketInfo(cid, fake({ c: cid, t: [], mts: 0.01, mos: 5, v: "v2" }));
  assert.equal(b.feeDetails, null);
  assert.equal(b.feesEnabled, false);
  await assert.rejects(() => getClobMarketInfo("bad", fake({})));
});

test("calc_fee_edge tool with explicit rate", async () => {
  const r = await callTool("calc_fee_edge", { shares: 100, price: 0.5, feeRate: 0.05, fairProb: 0.53 });
  assert.equal(r.feeUsdc, 1.25);
  assert.ok(Math.abs(r.edge.breakevenProb - 0.5125) < 1e-12);
  const c = await callTool("calc_fee_edge", { shares: 100, price: 0.3, category: "crypto-other" });
  assert.equal(c.feeUsdc, 0.21);
});

// ---- Linter ----
test("linter flags V1 fixture repo", () => {
  const r = lintPath(path.join(FIX, "v1-repo"));
  const ids = new Set(r.findings.map(f => f.rule));
  for (const id of ["V1-SDK-TS", "V1-SDK-PY", "V1-ORDER-FEE-BPS", "V1-ORDER-NONCE", "V1-ORDER-TAKER", "V1-BUILDER-SDK", "V1-BUILDER-HEADERS", "V1-EXCHANGE-ADDRESS", "V2-HOST-PRECUTOVER", "V1-CTOR-POSITIONAL", "LEGACY-FEE-ENDPOINT"]) {
    assert.ok(ids.has(id), "missing " + id + " in " + [...ids].join(","));
  }
  assert.ok(r.counts.error >= 6);
  assert.equal(r.v2Detected, false);
});

test("linter is clean on V2 fixture repo", () => {
  const r = lintPath(path.join(FIX, "v2-repo"));
  assert.deepEqual(r.findings, [], JSON.stringify(r.findings, null, 1));
  assert.equal(r.v2Detected, true);
});

test("linter does not confuse py-clob-client-v2 with py-clob-client", () => {
  assert.equal(lintText("pip install py-clob-client-v2", "requirements.txt").length, 0);
  assert.equal(lintText("pip install py-clob-client", "requirements.txt")[0].rule, "V1-SDK-PY");
  assert.equal(lintText('npm i @polymarket/clob-client-v2', "package.json").length, 0);
});

// ---- MCP ----
test("MCP initialize, tools/list, tools/call, errors", async () => {
  const init = await handleMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assert.equal(init.result.serverInfo.name, "polyv2-mcp");
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  const list = await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const names = list.result.tools.map((t) => t.name);
  for (const n of ["search_markets", "get_orderbook", "calc_fee_edge", "lint_v1_to_v2_migration"]) assert.ok(names.includes(n));
  const call = await handleMessage({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "calc_fee_edge", arguments: { shares: 100, price: 0.5, feeRate: 0.05 } } });
  assert.equal(call.result.isError, false);
  assert.equal(call.result.structuredContent.feeUsdc, 1.25);
  const lint = await handleMessage({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "lint_v1_to_v2_migration", arguments: { path: path.join(FIX, "v1-repo") } } });
  assert.ok(lint.result.structuredContent.counts.error > 0);
  const bad = await handleMessage({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nope" } });
  assert.equal(bad.result.isError, true);
  const nf = await handleMessage({ jsonrpc: "2.0", id: 6, method: "does/not/exist" });
  assert.equal(nf.error.code, -32601);
});

function rpcSession(lines) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(HERE, "..", "bin", "polyv2-mcp.mjs")], { stdio: ["pipe", "pipe", "inherit"] });
    let buf = "";
    p.stdout.on("data", d => { buf += d.toString(); });
    p.on("exit", () => resolve(buf.split("\n").filter(Boolean).map(l => JSON.parse(l))));
    p.on("error", reject);
    p.stdin.end(lines.join("\n") + "\n");
  });
}

test("MCP stdio transport end-to-end", async () => {
  const res = await rpcSession([
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "t", version: "0" } } }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    "not json",
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "lint_v1_to_v2_migration", arguments: { path: path.join(FIX, "v2-repo") } } }),
  ]);
  assert.equal(res.length, 4);
  const byId = (id) => res.find(r => r.id === id);
  assert.equal(byId(1).result.serverInfo.name, "polyv2-mcp");
  assert.equal(byId(2).result.tools.length, 7);
  assert.equal(res[2].error.code, -32700, "parse error is reported in input order");
  assert.equal(res[3].result.structuredContent.findings.length, 0);
});

test("CLI lint exit codes", async () => {
  const run = (args) => new Promise(resolve => {
    const p = spawn(process.execPath, [path.join(HERE, "..", "bin", "polyv2-mcp.mjs"), ...args], { stdio: "ignore" });
    p.on("exit", c => resolve(c ?? -1));
  });
  assert.equal(await run(["lint", path.join(FIX, "v1-repo")]), 1);
  assert.equal(await run(["lint", path.join(FIX, "v2-repo")]), 0);
});
