// V1 -> V2 migration linter for Polymarket client code.
// Every rule maps to a statement in the official guide https://docs.polymarket.com/v2-migration
// (CLOB V2 live since April 28, 2026; V1 SDKs and V1-signed orders are no longer supported on production).
import fs from "node:fs";
import path from "node:path";
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go|json|toml|txt|cfg|ya?ml|env|example|sh|md)$/i;
const SRC = /\.(ts|tsx|js|jsx|mjs|cjs|py|rs|go)$/i;
export const RULES = [
    {
        id: "V1-SDK-TS", severity: "error", files: CODE,
        pattern: /["'`]@polymarket\/clob-client["'`]|from\s+["'`]@polymarket\/clob-client["'`]|require\(\s*["'`]@polymarket\/clob-client["'`]\s*\)/,
        message: "Legacy TypeScript SDK @polymarket/clob-client only works against V1 and no longer works against production CLOB V2.",
        fix: "npm install @polymarket/clob-client-v2 viem",
    },
    {
        id: "V1-SDK-PY", severity: "error", files: CODE,
        pattern: /(^|[^\w-])py[-_]clob[-_]client(?![-_]v2)(?![\w-])/,
        message: "Legacy Python SDK py-clob-client only works against V1 and no longer works against production CLOB V2.",
        fix: "pip install py-clob-client-v2  (import from py_clob_client_v2)",
    },
    {
        id: "V1-SDK-RS", severity: "error", files: CODE,
        pattern: /polymarket[-_]client[-_]sdk(?![-_]v2)(?![\w-])|Polymarket\/rs-clob-client(?!-v2)/,
        message: "Legacy Rust CLOB client; the V2 Rust client is polymarket_client_sdk_v2 (rs-clob-client is archived).",
        fix: "cargo add polymarket_client_sdk_v2 --features clob",
    },
    {
        id: "V1-ORDER-FEE-BPS", severity: "error", files: SRC,
        pattern: /\bfeeRateBps\b|\bfee_rate_bps\b/,
        message: "feeRateBps / fee_rate_bps was removed from the V2 order struct; fees are set by the protocol at match time. (On WebSocket last_trade_price/trade events fee_rate_bps is deprecated and always 0.)",
        fix: "Remove the field. Read fee parameters from getClobMarketInfo(conditionId).fd { r, e, to } or Gamma feeSchedule.",
    },
    {
        id: "V1-ORDER-NONCE", severity: "warning", files: SRC,
        pattern: /\bnonce\s*[:=]/,
        unless: /POLY_|api|auth|Api|Auth|permit|Permit/,
        message: "Possible V1 order nonce. The V2 signed order dropped nonce (and taker, expiration, feeRateBps); uniqueness now comes from timestamp in milliseconds.",
        fix: "Remove nonce from signed orders; use the V2 SDK's order creation.",
    },
    {
        id: "V1-ORDER-TAKER", severity: "warning", files: SRC,
        pattern: /\btaker\s*:\s*["'`]0x0{40}["'`]/,
        message: "The V1 signed order included a taker field; it was removed from the V2 EIP-712 Order type.",
        fix: "Remove taker from the signed order struct.",
    },
    {
        id: "V1-BUILDER-SDK", severity: "error", files: CODE,
        pattern: /builder-signing-sdk|builder_signing_sdk|BuilderApiKeyCreds/,
        message: "builder-signing-sdk HMAC builder auth is gone from V2 order signing; attribution is a single builderCode (bytes32) on the order.",
        fix: "Remove the package; pass builderCode per order or builderConfig: { builderCode } at construction. (Relayer auth still uses the builder API key.)",
    },
    {
        id: "V1-BUILDER-HEADERS", severity: "error", files: CODE,
        pattern: /POLY_BUILDER_(API_KEY|SECRET|PASSPHRASE|SIGNATURE)/,
        message: "POLY_BUILDER_* HMAC headers were removed from CLOB order requests in V2.",
        fix: "Attach builderCode on orders instead. (Relayer requests keep their credentials.)",
    },
    {
        id: "V1-EXCHANGE-ADDRESS", severity: "error", files: SRC,
        pattern: /0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E|0xC5d563A36AE78145C45a50134d48A1215220f80a/i,
        message: "V1 Exchange verifyingContract address. V2 uses 0xE111180000d2663C0091e4f400237545B87B996B (standard) and 0xe2222d279d744050d28e00520010520000310F59 (Neg Risk).",
        fix: "Update raw EIP-712 signing to the V2 Exchange addresses and domain version \"2\".",
    },
    {
        id: "V1-DOMAIN-VERSION", severity: "warning", files: SRC,
        pattern: /Polymarket CTF Exchange/,
        message: "EIP-712 Exchange domain found. In V2 the Exchange domain version is \"2\" (ClobAuthDomain for L1 API auth stays \"1\").",
        fix: "Confirm version: \"2\" and the V2 verifyingContract for raw signers.",
    },
    {
        id: "V2-HOST-PRECUTOVER", severity: "warning", files: CODE,
        pattern: /clob-v2\.polymarket\.com/,
        message: "clob-v2.polymarket.com was the pre-cutover testing host; production CLOB V2 runs at https://clob.polymarket.com.",
        fix: "Point host to https://clob.polymarket.com.",
    },
    {
        id: "V1-CTOR-TICK-TTL", severity: "warning", files: SRC,
        pattern: /\btickSizeTtlMs\b|\bgeoBlockToken\b/,
        message: "tickSizeTtlMs / geoBlockToken are no longer constructor options in the V2 SDK.",
        fix: "Remove them from the client config.",
    },
    {
        id: "V1-CTOR-POSITIONAL", severity: "warning", files: /\.(ts|tsx|js|jsx|mjs|cjs)$/i,
        pattern: /new\s+ClobClient\(\s*(?!\{)/,
        message: "Positional ClobClient constructor is the V1 TypeScript style; V2 takes an options object and renames chainId to chain.",
        fix: "new ClobClient({ host, chain: 137, signer, creds, ... })",
    },
    {
        id: "V1-CTOR-CHAINID", severity: "info", files: /\.(ts|tsx|js|jsx|mjs|cjs)$/i,
        pattern: /new\s+ClobClient\(\s*\{[^}]*\bchainId\b/,
        message: "chainId inside the ClobClient options object: V2 renamed it to chain.",
        fix: "Rename chainId to chain.",
    },
    {
        id: "LEGACY-FEE-ENDPOINT", severity: "warning", files: SRC,
        pattern: /\/fee-rate\b|getFeeRateBps\b|get_fee_rate_bps\b/,
        message: "The /fee-rate endpoint and getFeeRateBps are deprecated legacy base-fee flags (1000 = fees on, 0 = off), not the rate charged.",
        fix: "Use GET /clob-markets/{condition_id} fd { r, e, to } or Gamma feesEnabled / feeSchedule.",
    },
    {
        id: "V1-COLLATERAL-USDCE", severity: "info", files: SRC,
        pattern: /0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174/i,
        message: "USDC.e address referenced. V2 collateral is pUSD; API-only traders wrap USDC.e into pUSD via the Collateral Onramp wrap().",
        fix: "Check allowances/balances target pUSD (see https://docs.polymarket.com/concepts/pusd).",
    },
    {
        id: "ARCHIVED-AGENTS", severity: "info", files: CODE,
        pattern: /Polymarket\/agents|polymarket[-_]agents/,
        message: "Polymarket/agents is archived; its examples target the V1 client.",
        fix: "Port agent code to @polymarket/clob-client-v2 / py-clob-client-v2.",
    },
];
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "out", ".venv", "venv", "__pycache__", "target", ".next", "coverage", ".wrangler"]);
const MAX_BYTES = 2_000_000;
function listFiles(root) {
    const st = fs.statSync(root);
    if (st.isFile())
        return [root];
    const out = [];
    const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
            if (e.isSymbolicLink())
                continue;
            const p = path.join(d, e.name);
            if (e.isDirectory()) {
                if (!SKIP_DIRS.has(e.name))
                    walk(p);
            }
            else if (e.isFile() && (CODE.test(e.name) || e.name === ".env" || e.name.startsWith(".env.")))
                out.push(p);
        }
    };
    walk(root);
    return out;
}
export function lintText(text, file) {
    const findings = [];
    const lines = text.split(/\r?\n/);
    const isManifest = /(^|\/)(package\.json|requirements.*\.txt|pyproject\.toml|Cargo\.toml|Pipfile|setup\.py|setup\.cfg)$/i.test(file);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length > 5000)
            continue;
        for (const r of RULES) {
            if (r.files && !r.files.test(file) && !(isManifest && r.files === CODE))
                continue;
            if (!r.pattern.test(line))
                continue;
            if (r.unless && r.unless.test(line))
                continue;
            // py_clob_client_v2 imports should not trigger the Python V1 rule even on the same line as other text
            if (r.id === "V1-SDK-PY" && /py[-_]clob[-_]client[-_]v2/.test(line) && !/(^|[^\w-])py[-_]clob[-_]client(?![-_]v2)(?![\w-])/.test(line.replace(/py[-_]clob[-_]client[-_]v2/g, "")))
                continue;
            findings.push({ rule: r.id, severity: r.severity, file, line: i + 1, excerpt: line.trim().slice(0, 200), message: r.message, fix: r.fix });
        }
    }
    return findings;
}
export function lintPath(root) {
    const abs = path.resolve(root);
    if (!fs.existsSync(abs))
        throw new Error("path not found: " + root);
    const files = listFiles(abs);
    const base = fs.statSync(abs).isFile() ? path.dirname(abs) : abs;
    const findings = [];
    let v2Detected = false;
    let scanned = 0;
    for (const f of files) {
        let text;
        try {
            if (fs.statSync(f).size > MAX_BYTES)
                continue;
            text = fs.readFileSync(f, "utf8");
        }
        catch {
            continue;
        }
        scanned++;
        if (/@polymarket\/clob-client-v2|py[-_]clob[-_]client[-_]v2|polymarket[-_]client[-_]sdk[-_]v2/.test(text))
            v2Detected = true;
        findings.push(...lintText(text, path.relative(base, f) || path.basename(f)));
    }
    const counts = { error: 0, warning: 0, info: 0 };
    for (const f of findings)
        counts[f.severity]++;
    return { root: abs, filesScanned: scanned, findings, counts, v2Detected };
}
export function formatReport(r) {
    const out = [];
    out.push(`polyv2-mcp migration lint: ${r.root}`);
    out.push(`files scanned: ${r.filesScanned}   errors: ${r.counts.error}   warnings: ${r.counts.warning}   info: ${r.counts.info}   V2 SDK referenced: ${r.v2Detected ? "yes" : "no"}`);
    for (const f of r.findings) {
        out.push(`${f.file}:${f.line}  [${f.severity}] ${f.rule}  ${f.message}`);
        out.push(`    > ${f.excerpt}`);
        out.push(`    fix: ${f.fix}`);
    }
    if (!r.findings.length)
        out.push("No V1 patterns found.");
    out.push("Rules follow https://docs.polymarket.com/v2-migration");
    return out.join("\n");
}
