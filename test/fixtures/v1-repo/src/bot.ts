import { ClobClient, Side } from "@polymarket/clob-client";
const client = new ClobClient("https://clob-v2.polymarket.com", 137, signer, creds);
const order = { tokenID, price: 0.55, size: 100, side: Side.BUY, feeRateBps: 100, nonce: 12345 };
const raw = { taker: "0x0000000000000000000000000000000000000000" };
const exchange = "0x4bFb41d5B3570DeFd03C39a9A4D8dE6Bd8B8982E";
const key = process.env.POLY_BUILDER_API_KEY;
const bps = await client.getFeeRateBps(tokenID);
