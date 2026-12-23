import { ClobClient, Side } from "@polymarket/clob-client-v2";
const client = new ClobClient({ host: "https://clob.polymarket.com", chain: 137, signer, creds });
const order = { tokenID, price: 0.55, size: 100, side: Side.BUY, builderCode };
const info = await client.getClobMarketInfo(conditionID);
const exchange = "0xE111180000d2663C0091e4f400237545B87B996B";
const authNonce = { nonce: 0 }; // api auth nonce, not an order field
