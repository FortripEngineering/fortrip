// Cancel only the eSIM in a paid order, accepting no penalty.
// Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
import process from "node:process";

const token = process.env.FORTRIP_TOKEN;
if (!token) throw new Error("Set FORTRIP_TOKEN to a Fortrip API key or access token");

const body = {
  "items": [
    "itm_JapanEsim03GB0000000"
  ],
  "expectedStatus": "confirmed",
  "maximumPenalty": {
    "amount": "0.00",
    "currency": "USD"
  }
};

const response = await fetch("https://api.fortrip.ai/v1/orders/ord_Wr4tY7uI0oPa3SdF6gHj/cancel", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(60_000),
});
if (!response.ok) {
  console.error(response.status, await response.text());
  process.exit(1);
}
const result = await response.json();
console.log(JSON.stringify(result, null, 2));
