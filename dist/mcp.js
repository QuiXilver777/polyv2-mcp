// Minimal MCP server over stdio (newline-delimited JSON-RPC 2.0). No SDK dependency.
import readline from "node:readline";
import { TOOLS, callTool } from "./tools.js";
export const SERVER_INFO = { name: "polyv2-mcp", version: "1.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export async function handleMessage(msg, fetchImpl) {
    if (!msg || msg.jsonrpc !== "2.0")
        return { jsonrpc: "2.0", id: msg?.id ?? null, error: { code: -32600, message: "Invalid Request" } };
    const isNotification = msg.id === undefined || msg.id === null;
    const ok = (result) => ({ jsonrpc: "2.0", id: msg.id, result });
    const err = (code, message) => ({ jsonrpc: "2.0", id: msg.id ?? null, error: { code, message } });
    switch (msg.method) {
        case "initialize": {
            const want = msg.params?.protocolVersion;
            return ok({
                protocolVersion: SUPPORTED_PROTOCOLS.includes(want) ? want : SUPPORTED_PROTOCOLS[1],
                capabilities: { tools: { listChanged: false } },
                serverInfo: SERVER_INFO,
                instructions: "Read-only Polymarket CLOB V2 tools: market search, L2 order book inspection, fee details, fee/edge calculator, and a V1->V2 migration linter. No keys or trading.",
            });
        }
        case "notifications/initialized":
        case "notifications/cancelled":
            return null;
        case "ping":
            return isNotification ? null : ok({});
        case "tools/list":
            return ok({ tools: TOOLS });
        case "tools/call": {
            const name = msg.params?.name;
            try {
                const result = await callTool(name, msg.params?.arguments ?? {}, fetchImpl);
                return ok({ content: [{ type: "text", text: JSON.stringify(result, null, 2) }], structuredContent: Array.isArray(result) ? { results: result } : result, isError: false });
            }
            catch (e) {
                return ok({ content: [{ type: "text", text: "Error: " + (e?.message ?? String(e)) }], isError: true });
            }
        }
        default:
            if (isNotification)
                return null;
            return err(-32601, "Method not found: " + msg.method);
    }
}
export function runStdio() {
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    let pending = 0, closed = false;
    const done = () => { if (closed && pending === 0)
        process.exit(0); };
    // Process lines strictly in order so responses never overtake earlier parse errors.
    let chain = Promise.resolve();
    rl.on("line", (line) => {
        const s = line.trim();
        if (!s)
            return;
        pending++;
        chain = chain.then(async () => {
            try {
                let msg;
                try {
                    msg = JSON.parse(s);
                }
                catch {
                    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\n");
                    return;
                }
                const msgs = Array.isArray(msg) ? msg : [msg];
                for (const m of msgs) {
                    const res = await handleMessage(m);
                    if (res)
                        process.stdout.write(JSON.stringify(res) + "\n");
                }
            }
            finally {
                pending--;
                done();
            }
        });
    });
    rl.on("close", () => { closed = true; done(); });
}
