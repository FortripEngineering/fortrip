// Order a hotel and an eSIM together. Nothing is charged until it is paid.
// It can take a couple of minutes. A call that timed out is safe to send again:
// https://docs.fortrip.ai/api#retries
// Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
import process from "node:process";

const token = process.env.FORTRIP_TOKEN;
if (!token) throw new Error("Set FORTRIP_TOKEN to a Fortrip API key or access token");

const body = {
  "contact": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "phone": "+14155550132"
  },
  "items": [
    {
      "offerId": "off_Bz6yN1cD5fGh8JkM2pQs",
      "hotel": {
        "rooms": [
          {
            "guests": [
              {
                "firstName": "Ada",
                "lastName": "Lovelace"
              },
              {
                "firstName": "Charles",
                "lastName": "Babbage"
              }
            ]
          }
        ]
      }
    },
    {
      "offerId": "off_JapanEsim03GB0000000"
    }
  ]
};

const response = await fetch("https://api.fortrip.ai/v1/orders", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(180_000),
});
if (!response.ok) {
  console.error(response.status, await response.text());
  process.exit(1);
}
const result = await response.json();
console.log(JSON.stringify(result, null, 2));
