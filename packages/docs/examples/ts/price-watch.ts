// Watch a stay's price: Fortrip emails the user a button to pay when it drops.
// Needs FORTRIP_TOKEN, a Fortrip API key or access token (see step 1 above).
import process from "node:process";

const token = process.env.FORTRIP_TOKEN;
if (!token) throw new Error("Set FORTRIP_TOKEN to a Fortrip API key or access token");

const body = {
  "hotelId": "htl_Qm3xK9vT2pLw7Hn4Rb8Z",
  "stay": {
    "checkIn": "2027-03-10",
    "checkOut": "2027-03-12",
    "rooms": [
      {
        "adults": 2,
        "childrenAges": []
      }
    ]
  },
  "filters": {
    "requireFreeCancellation": true
  },
  "rooms": [
    {
      "guests": [
        {
          "firstName": "Ada",
          "lastName": "Lovelace"
        }
      ]
    }
  ],
  "contact": {
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "phone": "+14155550132"
  }
};

const response = await fetch("https://api.fortrip.ai/v1/price-watches", {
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
