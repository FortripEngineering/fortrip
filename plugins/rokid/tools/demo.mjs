// Builds dist/demo: the same app on made-up answers, for the browser preview,
// which has no microphone and no model. Nothing in it reaches Fortrip, and
// none of it is in the release.
import { cpSync, rmSync, writeFileSync } from "node:fs";
import { asCall, data, priceList, texts, tools } from "../tests/fixtures.js";

const out = "dist/demo";
rmSync(out, { recursive: true, force: true });
for (const path of ["AGENTS.md", "app.json", "app.js", "lib", "pages"]) cpSync(path, `${out}/${path}`, { recursive: true });
cpSync("tests/server.js", `${out}/lib/server.js`);
writeFileSync(
  `${out}/lib/config.js`,
  `import { createServer } from './server.js';\nexport const CLIENT_ID = 'demo';\nexport const ORDERING = true;\nexport const { request } = createServer(${JSON.stringify({ tools, texts: { ...texts, get_hotel_offers: priceList([205, 191, 212, 185, 226, 176, 240]) }, orders: [data.awaiting, data.confirmed] })});\n`,
);
const stay = { checkIn: "2027-01-20", checkOut: "2027-01-21", rooms: [{ adults: 1, childrenAges: [] }] };
const order = {
  items: [{ offerId: "off_No0x0", hotel: { rooms: [{ guests: [{ firstName: "Wei", lastName: "Zhang" }] }] } }],
  contact: { name: "张伟", email: "kenji@example.com", phone: "+8613800138000" },
};
const script = [
  { calls: [{ name: "search_hotels", input: { destination: { kind: "place_name", name: "Hangzhou", countryCode: "CN" }, stay } }] },
  { calls: [{ name: "get_hotel_offers", input: asCall("get_hotel_offers", { hotelIds: ["htl_No0", "htl_No1"], stay }) }] },
  { text: "入住人叫什么名字？联系电话是多少？" },
  { calls: [{ name: "create_order", input: order }] },
];
writeFileSync(
  `${out}/lib/device.js`,
  `const said = ['杭州靠近西湖，1月20到21号，一个人，200元一晚', '入住人张伟，电话一三八零零一三八零零零'];
const script = ${JSON.stringify(script)};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const listen = async () => { await wait(500); return said.shift() ?? '你好'; };
export const hush = () => {};
export const model = {
  start: async () => ({ prompt: async () => { await wait(500); return { text: '', calls: [], ...(script.shift() ?? { text: '演示到这里结束。' }) }; }, destroy() {} }),
  once: async () => '["张伟"]',
};
export const say = (text) => console.log('[say] ' + text);\n`,
);
console.log(`Demo in ${out}`);
