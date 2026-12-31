import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createAgent } from '../lib/agent.js';
import { createApi } from '../lib/api.js';
import { createFlow } from '../lib/flow.js';
import { createMcp } from '../lib/mcp.js';
import { ahead, budgetOf, calendarOf, PARTY, saysDay, saysEmail, saysPhone } from '../lib/heard.js';
import { about, amounts, fitTo, heightOf, packed, promises, readable, readOffers, rowsOn, screenfuls } from '../lib/text.js';
import { asCall, byStay, contract, data, dated, offersText, priceList, texts, tools } from './fixtures.js';
import { createServer } from './server.js';

const settle = async (times = 12) => { for (let i = 0; i < times; i++) await new Promise(setImmediate); };

function memory(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
}
const signedIn = (expiresAt = Date.now() + 3_600_000) =>
  memory({ 'fortrip.session': JSON.stringify({ accessToken: 'old', refreshToken: 'rt0', expiresAt }) });

const OFFER = 'off_BundKingBreakfast000';
const STAY = { checkIn: '2026-11-14', checkOut: '2026-11-16', rooms: [{ adults: 2, childrenAges: [] }] };
const call = (name, input = {}) => ({ calls: [{ name, input: asCall(name, input) }] });
const PRICES = call('get_hotel_offers', { hotelIds: ['htl_BundRiverside0000000'], stay: STAY });
const ORDER = {
  items: [{ offerId: OFFER, hotel: { rooms: [{ guests: [{ firstName: 'Wei', lastName: 'Zhang' }] }] } }],
  contact: { name: '张伟', email: 'kenji@example.com', phone: '+8613800138000' },
};
const BOOK = '11月14号住两晚，两个人，入住人张伟，电话一三八零零一三八零零零，订外滩江畔大床房';

/** `script`: what the model answers, turn by turn: { calls } or { text }. */
function app({ storage = signedIn(), said = [], script: turns = [], quotes = ['张伟'], spelled = [{ said: '张伟', lastName: 'ZHANG', firstName: 'WEI' }], extra = [] } = {}) {
  const script = [...turns];
  const server = createServer({ tools: [...tools, ...extra], texts: { ...texts }, orders: [data.confirmed, data.awaiting] });
  const api = createApi({ request: server.request, storage, clientId: 'rokid' });
  const mcp = createMcp({ api, storage });
  const sessions = [];
  const model = {
    start: async (options) => {
      const session = { ...options, prompts: [] };
      sessions.push(session);
      return {
        destroy() { session.destroyed = true; },
        prompt: async (text) => {
          session.prompts.push(text);
          const next = script.shift();
          if (next instanceof Error) throw next;
          return { text: '', calls: [], ...(next ?? { text: '好的' }) };
        },
      };
    },
    once: async (text) => JSON.stringify(/护照拼音/.test(text) ? spelled : quotes),
  };
  let screen;
  const spoken = [];
  const mic = { hushed: 0 };
  const flow = createFlow({
    api, agent: createAgent({ mcp, api, model, today: () => '2026-11-01（周日）' }), open: mcp.open,
    listen: async () => said.shift() ?? '',
    hush: () => mic.hushed++,
    say: (text) => spoken.push(text),
    // What is looked at again now and then is not waited for.
    wait: (ms) => (ms > 5000 ? new Promise(() => {}) : new Promise(setImmediate)),
    render: (next) => {
      assert.ok(next.title && next.items && next.index >= 0, 'a screen the page can draw');
      const { first, count } = rowsOn(next.lines, next.items.map(({ label }) => label), next.index);
      assert.ok(!next.items.length || (count > 0 && first <= next.index && next.index < first + count), `the choice is off the screen: ${next.title}`);
      screen = { ...next, items: next.items.map(({ label }) => label) };
    },
  });
  const pick = async (label) => {
    const index = screen.items.findIndex((item) => item.includes(label));
    assert.notEqual(index, -1, `no "${label}" on "${screen.title}": ${screen.items.join(' | ')}`);
    flow.choose(index);
    await settle();
  };
  /** Every page of the screen, as text, ending on the last. */
  const pages = async () => {
    const all = [...screen.lines];
    while (screen.items.includes('下一页')) {
      await pick('下一页');
      all.push(...screen.lines);
    }
    return all.join('\n');
  };
  const sent = (name) => server.calls.filter((one) => one.name === name).map(({ input }) => byStay(input));
  return { server, api, flow, said, storage, sessions, spoken, mic, pick, pages, sent, screen: () => screen };
}

async function talk(options) {
  const a = app(options);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  return a;
}

test('the model uses the MCP server\'s tools, and its answer is shown and read out', async () => {
  const a = await talk({ said: ['11月14号去上海住两晚，两个人'], script: [call('search_hotels', { destination: { kind: 'place_name', name: 'Shanghai', countryCode: 'CN' }, note: '用户想去上海' }), PRICES, { text: '**外滩江畔酒店**，总价 USD 365.00' }] });
  assert.match(a.screen().lines.join('\n'), /^外滩江畔酒店，总价 USD 365\.00$/);
  assert.match(a.screen().items[0], /选The Bund.*的房型/);
  assert.equal(a.spoken.at(-1), '外滩江畔酒店，总价 USD 365.00');
  const [search] = a.sent('search_hotels');
  assert.equal(search.note, undefined);
  assert.equal(search.locale, 'zh');
  contract.searchHotelsInput.parse(search);
  assert.match(a.sessions[0].prompts[2], /USD 365\.00 total/);
});

test('every tool of the server is offered but paying, and none asks for notes but the account', () => {
  const a = app({ said: ['你好'] });
  a.flow.start();
  return settle().then(() => a.pick('酒店预订')).then(() => {
    const offered = a.sessions[0].tools;
    assert.deepEqual(offered.map(({ name }) => name), tools.map(({ name }) => name).filter((name) => name !== 'pay_order'));
    assert.deepEqual(offered.filter(({ parameters }) => parameters.properties.note).map(({ name }) => name), ['manage_account']);
  });
});

test('a tool the server adds later works at once: reading runs, changing asks first', async () => {
  const inputSchema = { type: 'object', properties: { city: { type: 'string' } } };
  const extra = [
    { name: 'search_trains', title: '查火车', description: '', inputSchema, annotations: { readOnlyHint: true } },
    { name: 'book_train', title: '订火车', description: '', inputSchema, annotations: { readOnlyHint: false } },
  ];
  const a = app({ extra, said: ['去北京的火车'], script: [call('search_trains', { city: '北京' }), call('book_train', { city: '北京' }), { text: '好的' }] });
  Object.assign(a.server.answers, { search_trains: () => 'G1', book_train: () => 'ok' });
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.equal(a.sent('search_trains').length, 1);
  assert.match(a.screen().title, /订火车/);
  assert.equal(a.sent('book_train').length, 0);
  await a.pick('确认');
  assert.equal(a.sent('book_train').length, 1);
});

test('paying is refused even when the model asks for it', async () => {
  const a = await talk({ said: ['付款'], script: [call('pay_order', { orderId: 'ord_1' }), { text: '请查收邮件付款' }] });
  assert.equal(a.sent('pay_order').length, 0);
  assert.match(a.sessions[0].prompts[1], /没有 pay_order/);
});

test('dates and party the user did not say are asked for', async () => {
  const a = await talk({ said: ['郑州二七广场附近的酒店'], script: [PRICES, { text: '哪天入住？' }] });
  assert.equal(a.sent('get_hotel_offers').length, 0);
  assert.match(a.sessions[0].prompts[1], /还没说入住日期/);
  const b = await talk({ said: ['1月20号住郑州'], script: [PRICES, { text: '几位？' }] });
  assert.equal(b.sent('get_hotel_offers').length, 0);
  assert.match(b.sessions[0].prompts[1], /还没说这次几个人住/);
});

test('an order is made only by the key, with what Fortrip said of the offer', async () => {
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  assert.match(a.screen().title, /核对订单/);
  assert.equal(a.sent('create_order').length, 0);
  assert.match(a.spoken.at(-1), /总价 USD 365\.00/);
  const all = await a.pages();
  for (const words of [/The Bund Riverside Hotel · Deluxe King Room/, /2026-11-14（周六）入住，11-16（周一）退房，2 晚，2 成人/, /总价 USD 365\.00/, /含早餐，每间 2 人/, /前免费取消，之后取消扣 USD 182\.50/, /姓 ZHANG，名 WEI/, /\+8613800138000/, /下单不扣款/])
    assert.match(all, words);
  assert.deepEqual(a.screen().items, ['确认下单', '稍后再订']);
  // On top, but not where the cursor is: one press too many orders nothing.
  assert.equal(a.screen().index, 1);
  await a.pick('确认下单');
  contract.createOrderInput.parse(a.sent('create_order')[0]);
  assert.equal(a.screen().title.slice(0, 3), '待付款');
  assert.match(await a.pages(), /付款链接已发送到 kenji\.sato@example\.com\n稍等片刻就能收到，请打开邮箱查看并付款/);
  assert.match(a.spoken.at(-1), /付款链接已发送到你的邮箱，稍等片刻就能收到，请打开邮箱查看并付款/);
});

test('an order as Fortrip words it is checked on one screen', () => {
  const lines = packed(['2027-01-20（周三）入住，01-21（周四）退房，1 晚，1 成人', '1张1.8米大床，20–25 m²，最多住 2 人，有窗', '总价 CNY 199.19（优惠前 CNY 221.32）', '优惠券“首订礼包”减 CNY 22.13', '不含餐', '北京时间2027-01-19 22:00前免费取消，之后取消扣 CNY 199.19', '付款后 10 分钟内由酒店确认', '没有列出到店费用']);
  const all = ['汉庭酒店（杭州西湖湖滨解放路店） · 大床房', ...lines, '入住人：姓 ZHANG，名 WEI（要与护照一致）', '联系电话：+8613800138000', '下单不扣款，下单后付款链接马上发到 someone.name@example.com'];
  assert.equal(screenfuls(all, 2, 0).length, 1);
});

test('saying no, or going back, orders nothing', async () => {
  for (const no of [(a) => a.pick('稍后再订'), async (a) => { a.flow.back(); await settle(); }]) {
    const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER), { text: '好，想换哪家？' }] });
    await a.pages();
    await no(a);
    assert.equal(a.sent('create_order').length, 0);
    // Said by the app: the model is told with the next question.
    assert.equal(a.sessions[0].prompts.length, 2);
    assert.equal(a.screen().lines[0], '好的，没有执行。');
    a.said.push('换一家');
    await a.pick('继续说');
    assert.match(a.sessions[0].prompts[2], /用户没有确认/);
  }
});

test('a guest, a phone number or an offer nobody gave is never ordered', async () => {
  const cases = [
    [{ quotes: [null] }, ORDER, /没说过入住人/],
    [{ quotes: ['李四'] }, ORDER, /没说过入住人/],
    [{}, { ...ORDER, contact: { ...ORDER.contact, phone: '+8613912345678' } }, /电话不是用户说的/],
    [{}, { ...ORDER, contact: { email: 'kenji@example.com' } }, /要有联系电话/],
    [{}, { ...ORDER, items: [{ ...ORDER.items[0], offerId: 'off_MadeUp' }] }, /重新用 get_hotel_offers/],
    [{ spelled: [] }, { ...ORDER, items: [{ offerId: OFFER }] }, /还不知道入住人/],
    [{ spelled: [{ said: '李四', lastName: 'LI', firstName: 'SI' }] }, { ...ORDER, items: [{ offerId: OFFER }] }, /还不知道入住人/],
  ];
  for (const [options, order, why] of cases) {
    const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', order), { text: '请问' }], ...options });
    assert.equal(a.sent('create_order').length, 0);
    assert.match(a.sessions[0].prompts[2], why);
  }
});

test('the coupon and the points that come off are named before ordering', async () => {
  const money = (amount) => ({ amount, currency: 'CNY' });
  const [hotel] = data.offers.hotels;
  const coupon = { couponId: 'cpn_A', name: '新人九折 · 首单', discount: money('22.13'), total: money('199.19'), onlyFor: null };
  const points = { used: 1500, off: money('5.00'), total: money('194.19') };
  const textOf = (extra) => offersText({ ...data.offers, hotels: [{ ...hotel, offers: [{ ...hotel.offers[1], total: money('221.32'), perRoomNight: money('221.32'), ...extra }] }] });
  const linesOf = (extra) => readOffers(textOf(extra), new Map())[0].lines;
  const savedOf = (extra) => linesOf(extra).find((line) => /^优惠券|积分抵/.test(line));
  assert.equal(savedOf({ coupon, points: null }), '优惠券“新人九折 · 首单”减 CNY 22.13');
  assert.match(savedOf({ coupon: null, points }), /^1,?500 积分抵 CNY 5\.00$/);
  assert.match(savedOf({ coupon, points }), /^优惠券“新人九折 · 首单”减 CNY 22\.13，1,?500 积分抵 CNY 5\.00$/);
  assert.doesNotMatch(linesOf({ coupon: null, points: null }).join(), /优惠|积分抵/);
  const a = app({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  a.server.answers.get_hotel_offers = () => textOf({ coupon, points: null });
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.match(a.screen().title, /核对订单/);
  assert.match(await a.pages(), /总价 CNY 199\.19（每晚约 CNY 99\.59，优惠前 CNY 221\.32）[\s\S]*优惠券“新人九折 · 首单”减 CNY 22\.13/);
});

test('a talk begun before the server took offers by dates goes on after', { skip: !dated && 'the contract at hand takes one stay' }, async () => {
  const { stay } = tools.find(({ name }) => name === 'search_hotels').inputSchema.properties;
  const before = tools.map((tool) => {
    if (tool.name !== 'get_hotel_offers') return tool;
    const { dates, rooms, ...properties } = tool.inputSchema.properties;
    return { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...properties, stay } } };
  });
  const storage = signedIn();
  storage.setItem('fortrip.tools', JSON.stringify({ instructions: '', tools: before }));
  // The server's new definition is read behind the first question.
  const { setItem } = storage;
  let arrive;
  storage.setItem = (key, value) => (key === 'fortrip.tools' ? (arrive = () => setItem(key, value)) : setItem(key, value));
  const old = { calls: [{ name: 'get_hotel_offers', input: { hotelIds: ['htl_BundRiverside0000000'], stay: STAY } }] };
  const a = await talk({ storage, said: ['外滩江畔，11月14号住两晚，两个人', '再看一次价格'], script: [old, { text: '好的' }, old, { text: '好的' }] });
  arrive();
  await a.pick('继续说');
  assert.equal(a.sessions.length, 1);
  const [first, second] = a.server.calls.filter(({ name }) => name === 'get_hotel_offers').map(({ input }) => input);
  assert.deepEqual(first.stay, STAY);
  const { rooms, ...dates } = STAY;
  const taken = contract.hotelOffersInput.parse(second);
  assert.deepEqual([taken.dates, taken.rooms], [[dates], rooms]);
});

test('a name in Chinese, in one piece or left out is spelled by the app, not asked for again', async () => {
  const withGuest = (guests) => ({ ...ORDER, couponCode: '', items: [{ offerId: OFFER, ...(guests && { hotel: { specialRequests: '高层', rooms: [{ guests }] } }) }] });
  for (const guests of [[{ firstName: '伟', lastName: '张' }], [{ firstName: '张伟' }], [{ firstName: '张伟', lastName: '' }], [], null]) {
    const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', withGuest(guests))] });
    assert.match(a.screen().title, /核对订单/, JSON.stringify(guests));
    assert.match(await a.pages(), /姓 ZHANG，名 WEI/);
    await a.pick('确认下单');
    const [order] = a.sent('create_order');
    contract.createOrderInput.parse(order);
    assert.deepEqual(order.items[0].hotel.rooms, [{ guests: [{ firstName: 'WEI', lastName: 'ZHANG' }] }]);
    assert.equal(order.items[0].hotel.specialRequests, guests ? '高层' : undefined);
    assert.equal(a.screen().title.slice(0, 3), '待付款');
  }
});

test('fields the server does not know are left out of a call', async () => {
  const extra = { ...ORDER, locale: 'zh', currency: 'CNY', note: '记下', couponCode: null, contact: { ...ORDER.contact, wechat: 'x' }, items: [{ ...ORDER.items[0], hotelId: 'htl_x', hotel: { rooms: [{ guests: [{ firstName: 'Wei', lastName: 'Zhang', title: 'Mr' }], adults: 2 }] } }] };
  const a = await talk({ said: [BOOK], script: [{ calls: [{ name: 'get_hotel_offers', input: { ...PRICES.calls[0].input, sort: 'price_asc' } }] }, call('create_order', extra)] });
  await a.pages();
  await a.pick('确认下单');
  const [order] = a.sent('create_order');
  contract.createOrderInput.parse(order);
  assert.deepEqual(Object.keys(order).sort(), ['contact', 'items']);
  assert.equal(a.screen().title.slice(0, 3), '待付款');
});

test('an order Fortrip refuses is told as not made, with why', async () => {
  const a = app({ said: [BOOK], script: [PRICES, call('create_order', ORDER), { text: '没有下单成功：这个报价已经过期。' }] });
  a.server.answers.create_order = () => ({ error: 'Error offer_expired: this offer has expired.' });
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  await a.pages();
  await a.pick('确认下单');
  assert.match(a.sessions[0].prompts[2], /没有下单成功[\s\S]*offer_expired[\s\S]*不要再问/);
  assert.match(a.screen().lines[0], /没有下单成功/);
});

test('a mainland mobile number gets its country code', async () => {
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', { ...ORDER, contact: { ...ORDER.contact, phone: '138 0013 8000' } })] });
  await a.pages();
  await a.pick('确认下单');
  assert.equal(a.sent('create_order')[0].contact.phone, '+8613800138000');
});

test('an email the user did not give is the account\'s', async () => {
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', { ...ORDER, contact: { ...ORDER.contact, email: 'made@up.com' } })] });
  await a.pages();
  await a.pick('确认下单');
  assert.equal(a.sent('create_order')[0].contact.email, 'kenji@example.com');
});

test('an order whose answer was lost is sent again word for word', async () => {
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  await a.pages();
  const { create_order: answer } = a.server.answers;
  a.server.answers.create_order = () => { throw new Error('offline'); };
  await a.pick('确认下单');
  assert.equal(a.screen().title, '还不知道有没有下单成功');
  a.server.answers.create_order = answer;
  await a.pick('再试一次');
  assert.match(a.screen().title, /待付款/);
  const [first, second] = a.sent('create_order');
  assert.deepEqual(first, second);
});

test('nobody leaves while an order is being made', async () => {
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  await a.pages();
  let answer;
  a.server.answers.create_order = () => new Promise((resolve) => { answer = resolve; });
  await a.pick('确认下单');
  assert.equal(a.flow.back(), true);
  assert.match(a.screen().busy, /正在下单/);
  answer(texts.create_order);
  await settle();
  assert.match(a.screen().title, /待付款/);
});

test('cancelling shows what the order says it costs, and sends that', async () => {
  const { orderId } = data.confirmed;
  const a = await talk({ said: ['取消湖畔花园的订单'], script: [call('cancel_order', { orderId, expectedStatus: 'confirmed', maximumPenalty: { amount: '0.00', currency: 'USD' } })] });
  assert.match(a.screen().lines.join('\n'), /取消要扣 USD 120\.00，退回 USD 246\.00/);
  assert.equal(a.screen().items[a.screen().index], '不取消');
  assert.equal(a.sent('cancel_order').length, 0);
  await a.pick('确定取消');
  const [input] = a.sent('cancel_order');
  assert.deepEqual(input.maximumPenalty, { amount: '120.00', currency: 'USD' });
  contract.cancelOrderInput.parse(input);
});

test('looking at the account or the watches asks nothing, changing them does', async () => {
  const a = await talk({ said: ['我的优惠券'], script: [call('manage_account'), call('watch_price'), { text: '没有优惠券' }] });
  assert.equal(a.sent('manage_account').length + a.sent('watch_price').length, 2);
  const b = await talk({ said: ['兑换 ABC123'], script: [call('manage_account', { redeem: 'ABC123' }), { text: '好的' }] });
  assert.match(b.screen().lines.join('\n'), /A B C 1 2 3/);
  assert.equal(b.sent('manage_account').length, 0);
});

const HANGZHOU = '杭州靠近西湖，酒店价格是200元一晚，一个人，1月20到21号';
const WEST_LAKE = { kind: 'point', location: { lat: 30.24, lng: 120.15 } };
const GONE_BY = { checkIn: '2026-01-20', checkOut: '2026-01-21', rooms: [{ adults: 1, childrenAges: [] }] };
const LOOK = [
  call('search_hotels', { destination: WEST_LAKE, stay: GONE_BY, sort: 'price_asc' }),
  call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1', 'htl_No2'], stay: GONE_BY, limitPerHotel: 1 }),
];

test('a day without a year is the next one, and a price a night is about that price', async () => {
  const a = app({ said: [HANGZHOU], script: LOOK });
  a.server.answers.get_hotel_offers = () => priceList([95, 260, 205]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  const [search] = a.sent('search_hotels');
  contract.searchHotelsInput.parse(search);
  assert.equal(search.stay.checkIn, '2027-01-20');
  assert.equal(search.sort, undefined);
  assert.deepEqual(search.filters.price, { maxPerRoomNight: { amount: '230', currency: 'CNY' }, minPerRoomNight: { amount: '140', currency: 'CNY' } });
  assert.equal(search.destination.radiusMeters, undefined);
  const [offers] = a.sent('get_hotel_offers');
  contract.hotelOffersInput.parse(asCall('get_hotel_offers', offers));
  assert.equal(offers.stay.checkOut, '2027-01-21');
  assert.equal(offers.currency, 'CNY');
  // The nearest to 200 first, the cheapest not at all, and no waiting for the model.
  assert.equal(a.screen().title, '选一家酒店');
  assert.deepEqual(a.screen().items, ['205元 湖边2号酒店', '260元 湖边1号酒店', '再找几家', '换个要求']);
  assert.match(a.screen().lines[0], /1月20日到1月21日，1 晚，1 成人，每晚约 200 元/);
  assert.equal(a.sessions[0].prompts.length, 2);
});

test('saying that the day has gone by is no answer', async () => {
  const a = app({ said: [HANGZHOU], script: [{ text: '1月20日已经过去了，请重新选择日期。' }, ...LOOK] });
  a.server.answers.get_hotel_offers = () => priceList([190, 205]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.match(a.sessions[0].prompts[1], /日期没有过去[\s\S]*1月=2027年/);
  assert.equal(a.screen().title, '选一家酒店');
});

test('a hotel, a room and the order are picked with keys', async () => {
  const a = app({ said: [HANGZHOU, '入住人张伟，电话13800138000'], script: [...LOOK, { text: '入住人叫什么？联系电话是多少？' }, call('create_order', { ...ORDER, items: [{ ...ORDER.items[0], offerId: 'off_No0x1' }] })] });
  a.server.answers.get_hotel_offers = ({ hotelIds }) => priceList(hotelIds.length > 1 ? [205, 230] : [205]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  await a.pick('湖边0号');
  const rooms = a.sent('get_hotel_offers')[1];
  contract.hotelOffersInput.parse(asCall('get_hotel_offers', rooms));
  assert.deepEqual(rooms.hotelIds, ['htl_No0']);
  assert.equal(rooms.stay.checkIn, '2027-01-20');
  assert.equal(rooms.limitPerHotel, undefined);
  assert.match(a.screen().items[0], /^205元 Deluxe King Room 含早 可免费取消/);
  assert.match(a.screen().items[1], /^235元/);
  // Back leads to the list again, and from there home.
  a.flow.back();
  assert.equal(a.screen().title, '选一家酒店');
  await a.pick('湖边0号');
  await a.pick('235元');
  assert.match(await a.pages(), /湖边0号酒店[\s\S]*总价 CNY 235\.00/);
  await a.pick('预订');
  assert.match(a.sessions[0].prompts.at(-1), /用户选中了报价 off_No0x1/);
  assert.match(a.screen().lines[0], /入住人叫什么/);
  assert.equal(a.sent('create_order').length, 0);
  await a.pick('继续说');
  assert.match(a.screen().title, /核对订单/);
  assert.match(await a.pages(), /总价 CNY 235\.00[\s\S]*姓 ZHANG，名 WEI/);
  await a.pick('确认下单');
  assert.equal(a.sent('create_order')[0].items[0].offerId, 'off_No0x1');
});

test('the hotels found are all priced, and a room is listed once with its ways to book', async () => {
  const a = app({ said: [HANGZHOU], script: [LOOK[0], call('get_hotel_offers', { hotelIds: ['htl_BundRiverside0000000', 'htl_JinganCourt000000000'], stay: GONE_BY })] });
  const text = (hotelIds) => priceList(hotelIds.length > 1 ? [205, 191] : [205]);
  // The same room four times: twice alike, and once on other terms.
  const same = (one) => one
    .replace(/^(1\. Offer off_No0x0.*)$/m, (line) => [line, line.replace('x0', 'x7').replace('205.00', '209.00'), line.replace('x0', 'x8').replace(/free cancellation[^·]*/, 'non-refundable ')].join('\n'));
  a.server.answers.get_hotel_offers = ({ hotelIds }) => same(text(hotelIds));
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.equal(a.sent('get_hotel_offers')[0].hotelIds.length, data.search.data.length);
  await a.pick('湖边0号');
  assert.equal(a.screen().items.filter((one) => /Deluxe King/.test(one)).length, 1);
  await a.pick('Deluxe King');
  assert.equal(a.screen().items.length, 2);
  assert.ok(a.screen().items.some((one) => /不可退/.test(one)));
  a.flow.back();
  assert.match(a.screen().title, /湖边0号/);
});

test('hotels the model only gave estimates of are priced all the same, and can be picked', async () => {
  const a = app({ said: [HANGZHOU], script: [LOOK[0], { text: '找到几家，估价209元，您想看哪家？' }] });
  a.server.answers.get_hotel_offers = () => priceList([205, 191]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  const [offers] = a.sent('get_hotel_offers');
  contract.hotelOffersInput.parse(asCall('get_hotel_offers', offers));
  assert.equal(offers.stay.checkIn, '2027-01-20');
  assert.equal(offers.currency, 'CNY');
  assert.equal(a.screen().title, '选一家酒店');
  assert.match(a.screen().items[0], /^205元/);
});

test('near a place is searched around its point, and a search that failed is made again without asking', async () => {
  const named = call('search_hotels', { destination: { kind: 'place_name', name: 'Hangzhou', countryCode: 'CN' }, text: '西湖', stay: GONE_BY });
  const a = app({ said: [HANGZHOU], script: [named, LOOK[0], { text: '请问您指的是西湖吗？' }, LOOK[0], LOOK[1]] });
  let searches = 0;
  const found = a.server.answers.search_hotels;
  a.server.answers.search_hotels = (input) => (searches++ ? found(input) : { error: 'Error destination_not_found' });
  a.server.answers.get_hotel_offers = () => priceList([205, 191]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.ok(a.sent('search_hotels').every(({ destination }) => destination.kind === 'point'));
  assert.equal(a.sent('search_hotels').length, 2);
  assert.equal(a.screen().title, '选一家酒店');
});

test('hotels far from the price asked for are looked for again, once', async () => {
  const a = app({ said: [HANGZHOU], script: [...LOOK, LOOK[1]] });
  a.server.answers.get_hotel_offers = () => priceList([90, 95]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.equal(a.sent('get_hotel_offers').length, 2);
  assert.match(a.sessions[0].prompts[2], /都不符合用户要的每晚约 200/);
  assert.match(a.screen().lines.join(''), /没有找到这个价位的/);
});

test('five hotels are on a narrow screen with their choices, and the rest a key away', async () => {
  fitTo(360, 480);
  try {
    const a = app({ said: [HANGZHOU], script: LOOK });
    a.server.answers.get_hotel_offers = () => priceList([200, 201, 202, 203, 204, 205, 206]);
    a.flow.start();
    await settle();
    const whole = () => rowsOn(a.screen().lines, a.screen().items, 0).count === a.screen().items.length;
    assert.ok(whole(), 'the home page');
    await a.pick('酒店预订');
    assert.equal(a.screen().items.length, 7);
    assert.ok(whole(), 'the hotels');
    await a.pick('更多酒店');
    assert.match(a.screen().items[0], /^205元/);
    a.flow.back();
    assert.match(a.screen().items[0], /^200元/);
  } finally {
    fitTo(480, 352);
  }
});

test('eSIMs are picked the same way', async () => {
  const a = await talk({ said: ['日本7天的流量卡'], script: [call('search_esims', { countries: ['JP'], days: 7 })] });
  assert.deepEqual(a.screen().items, ['USD 7.00 Japan 5 GB']);
  await a.pick('Japan');
  assert.match(a.screen().lines.join('\n'), /总价 USD 7\.00/);
});

test('the price asked for, as people say it', () => {
  const cases = {
    '酒店价格是200元一晚': [200, true], '200左右': [200, true], '两百块一晚': [200, true], '两百五左右': [250, true], '三百元以内': [300, false], '不超过500': [500, false],
    '一千二百元一晚': [1200, true], '100美元左右': [100, true, 'USD'],
  };
  for (const [text, [amount, about, currency = 'CNY']] of Object.entries(cases)) assert.deepEqual(budgetOf([text]), { amount, about, currency }, text);
  for (const text of ['1月20到21号，一个人', '3公里以内', '总共500元', '电话13800138000', '五星级以上']) assert.equal(budgetOf([text]), null, text);
  assert.equal(budgetOf(['200元一晚', '一个人', '换成300元左右']).amount, 300);
});

test('another trip is not priced for the party of the last one', async () => {
  const BEIJING = '北京酒店，日期2027年1月15号到16号，价格400人民币一晚';
  const stay = (adults) => ({ checkIn: '2027-01-15', checkOut: '2027-01-16', rooms: [{ adults, childrenAges: [] }] });
  const place = { kind: 'place_name', name: 'Beijing', countryCode: 'CN' };
  const a = app({
    said: [HANGZHOU, BEIJING, '两个', '还是这些日期，1月15号，换成500元左右'],
    script: [
      ...LOOK,
      call('search_hotels', { destination: place, stay: stay(1) }), call('search_hotels', { destination: place }), { text: '这次几位入住？' },
      call('search_hotels', { destination: place, stay: stay(2) }), call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay: stay(2) }),
      call('search_hotels', { destination: place, stay: stay(2) }), call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay: stay(2) }),
    ],
  });
  a.server.answers.get_hotel_offers = () => priceList([205, 195, 400, 480]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.equal(a.sent('search_hotels').length, 1);
  await a.pick('换个要求');
  assert.equal(a.sent('search_hotels').length, 1);
  assert.match(a.screen().lines[0], /几位入住/);
  await a.pick('继续说');
  const search = a.sent('search_hotels')[1];
  assert.equal(search.stay.rooms[0].adults, 2);
  // Nor is it held to be near the last one's lake.
  assert.equal(search.destination.kind, 'place_name');
  assert.equal(search.filters.price.maxPerRoomNight.amount, '460');
  assert.match(a.screen().items[0], /^400元/);
  // The same trip at another price does not ask again.
  await a.pick('换个要求');
  assert.equal(a.sent('search_hotels')[2].filters.price.maxPerRoomNight.amount, '575');
});

test('without dates the hotels are listed, and the one picked is priced once they are said', async () => {
  const party = { checkIn: '2027-01-15', checkOut: '2027-01-16', rooms: [{ adults: 2, childrenAges: [] }] };
  const place = { kind: 'place_name', name: 'Shanghai', countryCode: 'CN' };
  const a = app({
    said: ['上海的酒店，300元左右', '1月15号住一晚，两个人'],
    script: [
      call('search_hotels', { destination: place, stay: party, sort: 'price_asc', filters: { price: { maxPerRoomNight: { amount: '300', currency: 'CNY' } } } }),
      { text: '请问哪天入住，住几晚，几个人？' },
      call('get_hotel_offers', { hotelIds: ['htl_BundRiverside0000000'], stay: party, limitPerHotel: 1 }),
    ],
  });
  a.server.answers.get_hotel_offers = () => priceList([280]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  // The dates were the model's own: none are sent, nor what needs them.
  const [search] = a.sent('search_hotels');
  contract.searchHotelsInput.parse(search);
  assert.deepEqual([search.stay, search.sort, search.filters], [undefined, undefined, undefined]);
  assert.equal(a.screen().title, '选一家酒店');
  assert.match(a.screen().items[0], /^5星 The Bund/);
  assert.equal(a.sent('get_hotel_offers').length, 0);
  await a.pick('The Bund');
  assert.match(a.sessions[0].prompts[1], /用户选中了酒店 htl_BundRiverside0000000/);
  await a.pick('继续说');
  const [offers] = a.sent('get_hotel_offers');
  contract.hotelOffersInput.parse(asCall('get_hotel_offers', offers));
  assert.equal(offers.limitPerHotel, undefined);
  assert.equal(a.sent('get_hotel_offers').length, 1);
  assert.equal(a.screen().title, '湖边0号酒店');
  assert.match(a.screen().items[0], /^280元/);
});

test('without a budget the server sorts, and picks the currency', async () => {
  const a = app({ said: ['杭州，1月20到21号，一个人'], script: [call('search_hotels', { destination: { kind: 'place_name', name: 'Hangzhou', countryCode: 'CN' }, stay: GONE_BY, sort: 'price_asc' }), LOOK[1]] });
  a.server.answers.get_hotel_offers = () => priceList([95, 260]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  const [search] = a.sent('search_hotels');
  assert.deepEqual([search.sort, search.filters, search.currency, a.sent('get_hotel_offers')[0].currency], [undefined, undefined, undefined, undefined]);
  assert.deepEqual(a.screen().items.slice(0, 2), ['95元 湖边0号酒店', '260元 湖边1号酒店']);
});

test('more hotels are those left of the page, then of the next, without the model', async () => {
  const page = (from, next) => [...Array.from({ length: 12 }, (_, i) => `${i + 1}. Hotel: "店${from + i}" · 3★ · htl_No${from + i}`), ...(next ? [`Next page: call again with { cursor: "${next}" }. Only limit and note can go with it.`] : [])].join('\n');
  const a = app({ said: ['杭州，1月20到21号，一个人，200元左右'], script: [call('search_hotels', { destination: { kind: 'place_name', name: 'Hangzhou', countryCode: 'CN' }, stay: GONE_BY }), LOOK[1]] });
  a.server.answers.search_hotels = ({ cursor }) => (cursor ? page(12) : page(0, 'c_two'));
  // The rest of the first page is far from the price: the next is read at once.
  a.server.answers.get_hotel_offers = ({ hotelIds }) => priceList(hotelIds.includes('htl_No10') ? [90, 95] : [205, 190]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  const prompts = a.sessions[0].prompts.length;
  await a.pick('再找几家');
  assert.equal(a.screen().title, '选一家酒店');
  assert.equal(a.sessions[0].prompts.length, prompts);
  assert.deepEqual(a.sent('search_hotels')[1], { cursor: 'c_two' });
  const [, rest, second] = a.sent('get_hotel_offers');
  contract.hotelOffersInput.parse(asCall('get_hotel_offers', second));
  assert.deepEqual(rest.hotelIds, ['htl_No10', 'htl_No11']);
  assert.equal(second.hotelIds[0], 'htl_No12');
  assert.equal(second.stay.checkIn, '2027-01-20');
  assert.equal(second.currency, 'CNY');
  await a.pick('再找几家');
  assert.equal(a.screen().title, '选一家酒店');
  await a.pick('再找几家');
  assert.equal(a.screen().title, '没有更多了');
});

test('a range of prices', async () => {
  const a = app({ said: ['杭州靠近西湖，200到300元一晚，一个人，1月20到21号'.replace('元一晚', '元')], script: LOOK });
  a.server.answers.get_hotel_offers = () => priceList([310, 290, 210, 180]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  const [search] = a.sent('search_hotels');
  contract.searchHotelsInput.parse(search);
  assert.deepEqual(search.filters.price, { maxPerRoomNight: { amount: '300', currency: 'CNY' }, minPerRoomNight: { amount: '200', currency: 'CNY' } });
  assert.equal(search.sort, undefined);
  assert.deepEqual(a.screen().items.slice(0, 2), ['290元 湖边1号酒店', '210元 湖边2号酒店']);
  assert.match(a.screen().lines[0], /每晚 200 到 300 元/);
  for (const text of ['200到300元一晚', '200-300块', '两百到三百左右', '两到三百元', '200元至300元']) assert.deepEqual(budgetOf([text]), { amount: 300, min: 200, currency: 'CNY', about: false }, text);
  assert.equal(budgetOf(['1月20到21号，200元一晚']).min, undefined);
  assert.equal(budgetOf(['200到300元', '换成400元左右']).amount, 400);
});

test('at most a price sends no lowest one', async () => {
  const a = app({ said: ['杭州靠近西湖，200元以内，一个人，1月20到21号'], script: LOOK });
  a.server.answers.get_hotel_offers = () => priceList([95, 190]);
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.deepEqual(a.sent('search_hotels')[0].filters.price, { maxPerRoomNight: { amount: '200', currency: 'CNY' } });
});

test('leaving while an order or a cancellation is being read never brings its confirmation back', async () => {
  for (const [said, script, slow] of [
    [BOOK, [PRICES, call('create_order', ORDER)], 'me'],
    ['取消订单', [call('cancel_order', { orderId: data.confirmed.orderId })], 'get_order_json'],
  ]) {
    const a = app({ said: [said], script });
    const real = a.server.answers[slow];
    let answer;
    a.server.answers[slow] = (path) => new Promise((resolve) => { answer = () => resolve(real(path)); });
    a.flow.start();
    await settle();
    await a.pick('酒店预订');
    assert.ok(answer, slow);
    a.flow.back();
    await settle();
    const { title } = a.screen();
    answer();
    await settle();
    assert.equal(a.screen().title, title);
    assert.doesNotMatch(a.screen().items.join(), /确认下单|确定取消/);
    assert.equal(a.sent('create_order').length + a.sent('cancel_order').length, 0);
  }
});

test('offers of a room that differ in their terms are all there to pick, told apart; of two alike, the cheaper', async () => {
  const [hotel] = data.offers.hotels;
  const base = hotel.offers[1];
  const price = (amount) => ({ amount, currency: 'CNY' });
  const offer = (n, amount, until) => ({
    ...base, offerId: `off_Way${n}`, total: price(amount), perRoomNight: price(amount),
    cancellation: { ...base.cancellation, ...until },
  });
  const text = offersText({ ...data.offers, hotels: [{ ...hotel, offers: [offer(1, '200.00'), offer(2, '210.00'), offer(3, '220.00')] }] });
  // The third may be cancelled a week later, and each costs its own price once it may not.
  let n = 0;
  const words = text.replace(/free cancellation until (\S+ \S+ UTC), then cancelling costs [A-Z]{3} [\d.]+/g, () => `free cancellation until ${++n === 3 ? '2026-11-12' : '2026-11-05'} 14:00 UTC, then cancelling costs CNY ${['200.00', '210.00', '220.00'][n - 1]}`);
  assert.equal(n, 3);
  const a = app({ said: [BOOK], script: [PRICES, { text: '有房。' }] });
  a.server.answers.get_hotel_offers = () => words;
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  await a.pick(a.screen().items.find((label) => /房型/.test(label)));
  await a.pick(a.screen().items[0]);
  const ways = a.screen().items;
  assert.equal(ways.length, 2, ways.join());
  assert.match(ways[0], /11月5日22:00前可免费取消/);
  assert.match(ways[1], /11月12日22:00前可免费取消/);
});

test('an order made but not read back says the status the server gave, and no payment where none is due', async () => {
  for (const [status, title, paying] of [['confirmed', '已确认', false], ['needs_attention', '需人工处理', false], [null, '待付款', true]]) {
    const a = app({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
    if (status) a.server.answers.create_order = () => contract.renderToolResult('create_order', { ...data.confirmed, status }, 'mcp', {});
    a.server.answers.get_order_json = () => ({ status: 503, body: { error: { code: 'service_unavailable' } } });
    a.flow.start();
    await settle();
    await a.pick('酒店预订');
    await a.pages();
    await a.pick('确认下单');
    assert.equal(a.screen().title, title);
    assert.equal(/付款/.test(a.screen().lines.join()), paying, a.screen().lines.join());
  }
});

test('who stays and when, as people say it', () => {
  for (const text of ['一个人', '2个人', '两个', '2', '三位', '2大1小', '一家三口', '我和老婆', '就我', '两个大人']) assert.match(text, PARTY, text);
  for (const text of ['400人民币一晚', '看看其他几家酒店', '一个晚上', '两个房间', '1月15号到16号', '位置好一点', '北京酒店']) assert.doesNotMatch(text, PARTY, text);
  for (const text of ['周五', '下周', '1月15号', '明天', '10号住两晚', '1.20到1.22', '2027-01-20', '1月2个人', '1月20号，3个人，200元', '十五号']) assert.equal(saysDay(text), true, text);
  for (const text of ['西湖周边', '周围安静', '地铁2号线附近', '十号线', '三里屯10号附近', '评分4.5以上', '4.8分', '2-3个人', '1.5公里以内', '3号航站楼']) assert.equal(saysDay(text), false, text);
});

test('the year of a day', () => {
  const stay = { checkIn: '2026-01-20', checkOut: '2026-01-21' };
  assert.deepEqual(ahead(stay, '2026-12-30', ['1月20号']), { checkIn: '2027-01-20', checkOut: '2027-01-21' });
  assert.deepEqual(ahead({ checkIn: '2025-12-31', checkOut: '2026-01-02' }, '2026-12-30', ['12月31号']), { checkIn: '2026-12-31', checkOut: '2027-01-02' });
  assert.equal(ahead(stay, '2026-12-30', ['2026年1月20号']), stay);
  assert.match(calendarOf('2026-12-30'), /1月=2027年.*12月=2026年.*下周五=2027-01-08/);
});

test('saying that it will look is no answer: it is made to look', async () => {
  const promise = { text: '好的，1位成人。正在为您搜索郑州1月20日至21日可免费取消的酒店。' };
  const a = await talk({ said: ['1月20号郑州住一晚，一位成人'], script: [promise, PRICES, { text: '有 3 家' }] });
  assert.equal(a.sent('get_hotel_offers').length, 1);
  assert.equal(a.screen().lines[0], '有 3 家');
  assert.match(a.sessions[0].prompts[1], /没有调用工具[\s\S]*1月20号郑州/);
  // One that keeps on is begun anew, and then told of, never shown as an answer.
  const b = await talk({ said: ['1月20号郑州住一晚，一位成人'], script: [promise, promise, promise, promise] });
  assert.equal(b.sessions.length, 2);
  assert.equal(b.screen().title, '没有完成');
  assert.match(b.screen().lines[0], /换个说法/);
});

test('what is a promise and what is an answer', () => {
  for (const text of ['请稍等，马上为您查询。', '我来帮您查一下郑州的酒店', '好的，现在查询实时房价。']) assert.ok(promises(text), text);
  for (const text of ['几位成人入住？', '请问需要我帮您搜索哪天的酒店？', '锦江之星，2 星，总价 CNY 163.18，可免费取消', '订单正在取消吗？', '好的，不订了。']) assert.ok(!promises(text), text);
});

test('a price no tool gave is corrected, or marked', async () => {
  const a = await talk({ said: ['11月14号上海两个人'], script: [PRICES, { text: '总价 USD 99.00' }, { text: '总价 USD 365.00' }] });
  assert.match(a.sessions[0].prompts[2], /不在工具结果里：99/);
  assert.equal(a.screen().lines[0], '总价 USD 365.00');
  const b = await talk({ said: ['11月14号上海两个人'], script: [PRICES, { text: '总价 USD 99.00' }, { text: '总价 USD 99.00' }] });
  assert.match(b.screen().lines.join('\n'), /99 核对不上/);
});

test('after a failure the talk goes on where it was', async () => {
  const a = await talk({ said: ['你好', '11月14号上海两个人'], script: [{ text: '你好，去哪里？' }, Object.assign(new Error('x'), { code: 'no_model' }), { text: '好的' }] });
  await a.pick('继续说');
  assert.equal(a.screen().title, '没有完成');
  await a.pick('重试');
  assert.equal(a.sessions.length, 2);
  assert.match(a.sessions[1].prompts[0], /你答：你好，去哪里？[\s\S]*11月14号/);
});

test('an answer that comes after the user left is not shown, and orders nothing', async () => {
  const a = app({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  let answer;
  a.server.answers.get_hotel_offers = () => new Promise((resolve) => { answer = resolve; });
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  assert.match(a.screen().busy, /实时房价/);
  a.flow.back();
  assert.equal(a.screen().title, 'Fortrip');
  answer(texts.get_hotel_offers);
  await settle();
  assert.equal(a.screen().title, 'Fortrip');
  assert.equal(a.screen().busy, null);
  assert.equal(a.sent('create_order').length, 0);
});

test('signing in waits for the browser, and a code that ran out is replaced', async () => {
  const a = app({ storage: memory() });
  const { token, device } = a.server.answers;
  let polls = 0;
  let codes = 0;
  a.server.answers.device = () => ({ ...device(), user_code: `CODE-000${++codes}` });
  a.server.answers.token = () => {
    polls++;
    return polls === 1 ? { status: 400, body: { error: 'expired_token' } } : polls < 4 ? { status: 400, body: { error: 'authorization_pending' } } : token();
  };
  a.flow.start();
  await settle(60);
  assert.equal(codes, 2);
  assert.equal(a.screen().title, 'Fortrip');
  assert.equal(a.sent('token')[0].client_id, 'rokid');
});

test('an expired token is refreshed once for calls made together, and only a refusal signs out', async () => {
  const a = app({ storage: signedIn(Date.now()) });
  await Promise.all([a.api.me(), a.api.call('get_order', { orderId: data.confirmed.orderId })]);
  assert.equal(a.sent('token').length, 1);
  const down = app({ storage: signedIn(0) });
  down.server.answers.token = () => ({ status: 503, body: {} });
  await assert.rejects(down.api.me(), { code: 'service_unavailable' });
  assert.equal(down.api.signedIn(), true);
  const refused = app({ storage: signedIn(0) });
  refused.server.answers.token = () => ({ status: 400, body: { error: 'invalid_grant' } });
  await assert.rejects(refused.api.me(), { code: 'unauthenticated' });
  assert.equal(refused.api.signedIn(), false);
});

test('every offer of a tool\'s text is read with its price', () => {
  const offers = new Map();
  readOffers(readable(texts.get_hotel_offers), offers);
  readOffers(readable(texts.search_esims), offers);
  assert.deepEqual([...offers.keys()], [...data.offers.hotels.flatMap((hotel) => hotel.offers.map(({ offerId }) => offerId)), 'off_Esim0000000000000000']);
  assert.equal(offers.get('off_Esim0000000000000000').total, 'USD 7.00');
  assert.match(offers.get('off_Esim0000000000000000').lines.join('\n'), /优惠前 USD 9\.00/);
});

test('an eSIM is read whatever its price is worded like', () => {
  const [esim] = data.esims.offers;
  for (const [change, words] of [
    [{ coupon: null }, /首次联网后 7 天[\s\S]*总价 USD 9\.00/],
    [{ coupon: null, dataPer: 'day', slowsToKbps: 512, refundable: false, earns: { points: 5, on: null } }, /每天 5 GB，用完后当天降到 512 kbps[\s\S]*不可退款[\s\S]*可得 5 积分/],
  ]) {
    const offers = new Map();
    readOffers(readable(contract.renderToolResult('search_esims', { ...data.esims, offers: [{ ...esim, ...change }] }, 'mcp', {})), offers);
    assert.match(offers.get(esim.offerId).lines.join('\n'), words);
  }
});

test('what the model reads has no way to pay, and times on the user\'s clock', () => {
  const text = readable(texts.create_order);
  assert.doesNotMatch(text, /pay_order|\/pay\/|\d UTC/);
  assert.match(text, /北京时间/);
});

test('a size no glasses have does not hide the choices', () => {
  const home = ['酒店预订', '我的订单', '优惠券和积分', '退出登录'];
  for (const [width, tall] of [[480, 352], [480, 0], [480, 120], [0, 0], [undefined, undefined], [480, 640]]) {
    fitTo(width, tall);
    assert.equal(rowsOn(['酒店和价格由 Fortrip 提供'], home, 0).count, home.length, `${width} by ${tall}`);
  }
  fitTo(480, 352);
});

test('a narrow screen gets shorter pages', () => {
  fitTo(360, 480);
  try {
    const pages = screenfuls(['长'.repeat(400)]);
    assert.ok(pages.length > 1);
    assert.ok(rowsOn(pages[0], ['下一页', '上一页', '继续说', '回到首页'], 0).count === 4);
    assert.equal(heightOf('长'.repeat(24)), 2);
  } finally {
    fitTo(480, 352);
  }
});

test('a deadline is told by Beijing\'s clock, whatever the runtime makes of local time', () => {
  assert.equal(readable('free cancellation until 2027-01-18 20:30 UTC'), 'free cancellation until 北京时间2027-01-19 04:30');
  assert.doesNotMatch(readFileSync(new URL('../lib/text.js', import.meta.url), 'utf8') + readFileSync(new URL('../lib/heard.js', import.meta.url), 'utf8'), /\.get(FullYear|Month|Date|Hours|Minutes)\(/);
});

test('amounts and screenfuls', () => {
  assert.deepEqual(amounts('CNY 1,234.50，200元，3 晚，JPY 12000'), [1234.5, 200, 12000]);
  const pages = screenfuls(['长'.repeat(700), '短']);
  assert.ok(pages.every((lines) => rowsOn(lines, ['下一页', '上一页', '继续说', '回到首页'], 0).count === 4));
  assert.equal(pages.flat().join(''), `${'长'.repeat(700)}短`);
});

const failing = (code) => ({ error: `Error ${code}: x`, code });
const begun = async (a) => {
  a.flow.start();
  await settle();
  await a.pick('酒店预订');
  return a;
};
const LAKE = '杭州靠近西湖，200元一晚，一个人，1月20到21号';

test('an order Fortrip failed on may be made: it is sent again word for word, never told as not made', async () => {
  for (const code of ['internal', 'service_unavailable']) {
    const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER), { text: '好的' }] });
    const { create_order: answer } = a.server.answers;
    a.server.answers.create_order = () => failing(code);
    await a.pages();
    await a.pick('确认下单');
    assert.equal(a.screen().title, '还不知道有没有下单成功', code);
    assert.equal(a.screen().items[a.screen().index], '再试一次');
    a.server.answers.create_order = answer;
    await a.pick('再试一次');
    assert.match(a.screen().title, /待付款/);
    const [first, second] = a.sent('create_order');
    assert.deepEqual(first, second);
  }
  const b = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER), { text: '订不了' }] });
  b.server.answers.create_order = () => failing('offer_unavailable');
  await b.pages();
  await b.pick('确认下单');
  assert.match(b.sessions[0].prompts.at(-1), /没有下单成功/);
});

test('a cancellation whose order can\'t be read back says what is known of it', async () => {
  for (const [answer, title, words] of [
    [null, '正在取消', /取消已提交/],
    [() => failing('internal'), '状态未知', /还不知道有没有取消成功/],
    [() => { throw new Error('offline'); }, '状态未知', /还不知道有没有取消成功/],
  ]) {
    const a = await talk({ said: ['取消订单'], script: [call('cancel_order', { orderId: data.confirmed.orderId })] });
    if (answer) a.server.answers.cancel_order = answer;
    a.server.answers.get_order_json = () => ({ status: 503, body: { error: { code: 'service_unavailable' } } });
    await a.pages();
    await a.pick('确定取消');
    assert.equal(a.screen().title, title);
    assert.match(a.screen().lines.join(), words);
    assert.equal(a.sent('cancel_order').length, 1);
  }
});

test('a cancellation that did not go through is told as such, not as an order just made', async () => {
  const lost = () => { throw new Error('offline'); };
  for (const order of [data.confirmed, data.awaiting]) for (const answer of [() => failing('service_unavailable'), lost]) {
    const a = app({ said: ['取消订单'], script: [call('cancel_order', { orderId: order.orderId })] });
    a.server.answers.get_order_json = () => order;
    a.server.answers.cancel_order = answer;
    await begun(a);
    await a.pages();
    await a.pick('确定取消');
    assert.match(a.screen().lines.join(), /还没有取消成功/);
    assert.match(a.spoken.at(-1), /^还没有取消成功/);
    assert.doesNotMatch(a.screen().lines.join(), /付款链接/);
  }
  // Of one item, by that item: the rest of the order stands.
  const [item] = data.confirmed.items;
  const other = { ...item, itemId: 'itm_Other00000000000000' };
  for (const [status, told] of [['cancelled', false], ['confirmed', true]]) {
    const a = app({ said: ['取消第二个'], script: [call('cancel_order', { orderId: data.confirmed.orderId, items: [other.itemId] })] });
    let reads = 0;
    a.server.answers.get_order_json = () => ({ ...data.confirmed, items: [item, { ...other, status: reads++ ? status : 'confirmed' }] });
    a.server.answers.cancel_order = () => failing('internal');
    await begun(a);
    await a.pages();
    await a.pick('确定取消');
    assert.equal(/还没有取消成功/.test(await a.pages()), told, status);
  }
});

test('a cancellation Fortrip refuses, or one of an order that can\'t be cancelled, is not told as done', async () => {
  const a = await talk({ said: ['取消订单'], script: [call('cancel_order', { orderId: data.confirmed.orderId }), { text: '取消不了' }] });
  a.server.answers.cancel_order = () => failing('order_not_cancellable');
  await a.pages();
  await a.pick('确定取消');
  assert.match(a.sessions[0].prompts.at(-1), /order_not_cancellable/);
  const b = app({ said: ['取消订单'], script: [call('cancel_order', { orderId: data.confirmed.orderId }), { text: '取消不了' }] });
  b.server.answers.get_order_json = () => ({ ...data.confirmed, cancel: { ...data.confirmed.cancel, blockedBy: 'cancellation_not_allowed', penalty: null } });
  await begun(b);
  assert.match(b.sessions[0].prompts.at(-1), /条款不允许取消/);
  assert.equal(b.sent('cancel_order').length, 0);
});

test('one item of an order is cancelled for what that item costs', async () => {
  const [item] = data.confirmed.items;
  const other = { ...item, itemId: 'itm_Other00000000000000', cancel: { ...item.cancel, penalty: { amount: '10.00', currency: 'USD' }, refund: { amount: '90.00', currency: 'USD' } } };
  const a = app({ said: ['取消第二个'], script: [call('cancel_order', { orderId: data.confirmed.orderId, items: [other.itemId] })] });
  a.server.answers.get_order_json = () => ({ ...data.confirmed, items: [item, other] });
  await begun(a);
  assert.match(await a.pages(), /取消要扣 USD 10\.00，退回 USD 90\.00/);
  await a.pick('确定取消');
  const [input] = a.sent('cancel_order');
  assert.deepEqual([input.items, input.maximumPenalty.amount], [[other.itemId], '10.00']);
});

test('rooms that could not be read are not told as sold out', async () => {
  const failures = [
    () => ({ ...failing('rate_limited'), wait: 120 }),
    ...['temporarily_unavailable', 'offers_unreadable'].map((reason) => () => offersText({
      ...data.offers, hotels: [], unavailable: [{ hotelId: 'htl_No0', name: '湖边0号酒店', localName: null, reason, omitted: null, fromTotal: null, roomTypes: null }],
    })),
  ];
  for (const failure of failures) {
    const a = app({ said: [LAKE], script: LOOK });
    a.server.answers.get_hotel_offers = () => priceList([205, 195]);
    await begun(a);
    a.server.answers.get_hotel_offers = failure;
    await a.pick('205元');
    assert.equal(a.screen().title, '没有完成');
    assert.match(a.screen().lines[0], failure === failures[0] ? /2 分钟后再试/ : /房价没有读到，不代表没有房/);
    // The other hotels are still there to pick from.
    await a.pick('返回');
    assert.equal(a.screen().title, '选一家酒店');
    await a.pick('205元');
    a.server.answers.get_hotel_offers = () => priceList([205]);
    await a.pick('重试');
    assert.match(a.screen().items[0], /^205元/);
  }
});

test('more hotels that could not be priced can be asked for again', async () => {
  const a = app({ said: [LAKE], script: LOOK });
  a.server.answers.search_hotels = () => Array.from({ length: 14 }, (_, i) => `${i + 1}. Hotel: "店${i}" · 3★ · htl_No${i}`).join('\n');
  a.server.answers.get_hotel_offers = () => priceList([205, 195]);
  await begun(a);
  a.server.answers.get_hotel_offers = () => failing('service_unavailable');
  await a.pick('再找几家');
  assert.equal(a.screen().title, '没有完成');
  await a.pick('返回');
  await a.pick('再找几家');
  a.server.answers.get_hotel_offers = () => priceList([210, 215]);
  await a.pick('重试');
  assert.equal(a.screen().title, '选一家酒店');
  const asked = a.sent('get_hotel_offers');
  assert.deepEqual(asked.at(-1).hotelIds, asked.at(-2).hotelIds);
});

test('a next page that could not be read can be asked for again', async () => {
  const page = (from, next) => [...Array.from({ length: 10 }, (_, i) => `${i + 1}. Hotel: "店${from + i}" · 3★ · htl_No${from + i}`), ...(next ? [`Next page: call again with { cursor: "${next}" }. Only limit and note can go with it.`] : [])].join('\n');
  const a = app({ said: [LAKE], script: LOOK });
  a.server.answers.search_hotels = () => page(0, 'c_two');
  a.server.answers.get_hotel_offers = () => priceList([205, 195]);
  await begun(a);
  a.server.answers.search_hotels = () => failing('service_unavailable');
  await a.pick('再找几家');
  assert.equal(a.screen().title, '没有完成');
  a.server.answers.search_hotels = () => page(10);
  await a.pick('重试');
  assert.equal(a.screen().title, '选一家酒店');
  assert.deepEqual(a.sent('search_hotels').slice(1), [{ cursor: 'c_two' }, { cursor: 'c_two' }]);
});

test('a read that was lost is asked once more', async () => {
  const a = app({ said: [LAKE], script: LOOK });
  let tries = 0;
  a.server.answers.get_hotel_offers = () => {
    if (!tries++) throw new Error('offline');
    return priceList([205, 195]);
  };
  await begun(a);
  assert.equal(a.screen().title, '选一家酒店');
  assert.equal(tries, 2);
});

test('a token the server no longer takes is refreshed, and the call made again', async () => {
  const a = app();
  const { me } = a.server.answers;
  a.server.answers.me = () => (a.sent('token').length ? me() : { status: 401, body: { error: { code: 'unauthenticated' } } });
  assert.equal((await a.api.me()).userId, 'user_1');
  assert.equal(a.sent('token').length, 1);
  assert.deepEqual(a.server.calls.filter(({ name }) => name === 'me').map(({ headers }) => headers.Authorization), ['Bearer old', 'Bearer at']);
});

/** An agent on its own, whose model answers when the test says. */
function slow() {
  const storage = signedIn();
  const server = createServer({ tools, texts: { ...texts }, orders: [data.confirmed] });
  const api = createApi({ request: server.request, storage, clientId: 'rokid' });
  const sessions = [];
  const names = {};
  const model = {
    start: async () => {
      const one = { destroyed: false, answers: [] };
      sessions.push(one);
      return { destroy() { one.destroyed = true; }, prompt: () => new Promise((resolve) => one.answers.push(resolve)) };
    },
    once: async () => {
      await names.wait;
      return '["张伟"]';
    },
  };
  const agent = createAgent({ mcp: createMcp({ api, storage }), api, model, today: () => '2026-11-01（周日）' });
  const ask = (text) => {
    const ui = { live: true, step() {}, locked() {}, confirm: async () => false, alive: () => ui.live };
    return { ui, done: agent.ask(text, ui).then((value) => value, (error) => ({ error })) };
  };
  return { agent, server, sessions, names, ask };
}

test('a question left for another touches nothing of it', async () => {
  const { sessions, ask, server } = slow();
  const old = ask('第一个问题');
  await settle();
  old.ui.live = false;
  const next = ask('第二个问题');
  await settle();
  assert.equal(sessions.length, 2);
  assert.equal(sessions[0].destroyed, true);
  sessions[0].answers[0]({ text: '', calls: [PRICES.calls[0]] });
  await settle();
  assert.equal(server.calls.length, 0);
  sessions[1].answers[0]({ text: '新回答', calls: [] });
  assert.deepEqual(await next.done, { text: '新回答' });
  assert.equal(sessions[1].destroyed, false);
});

test('a question left while anything of it is read touches nothing of the next', async () => {
  const order = call('create_order', ORDER).calls[0];
  for (const [name, turns, hold] of [
    ['the order to cancel', [call('cancel_order', { orderId: data.confirmed.orderId }).calls[0]], 'get_order_json'],
    ['the account', [PRICES.calls[0], order], 'me'],
    ['the prices, lost and asked for again', [PRICES.calls[0]], 'get_hotel_offers'],
    ['the names', [PRICES.calls[0], order], 'names'],
  ]) {
    const { sessions, ask, server, names } = slow();
    let release;
    const real = server.answers[hold];
    const old = ask(BOOK);
    await settle();
    for (const [i, one] of turns.entries()) {
      if (i === turns.length - 1) {
        if (hold === 'names') names.wait = new Promise((resolve) => { release = resolve; });
        else server.answers[hold] = (path) => new Promise((resolve, reject) => { release = () => (hold === 'get_hotel_offers' ? reject(new Error('offline')) : resolve(real(path))); });
      }
      sessions[0].answers[i]({ text: '', calls: [one] });
      await settle();
    }
    old.ui.live = false;
    const next = ask('第二个问题');
    await settle();
    const asked = server.calls.length;
    release();
    await settle();
    assert.equal(server.calls.length, asked, name);
    assert.equal(sessions[1].destroyed, false, name);
    sessions[1].answers[0]({ text: '新回答', calls: [] });
    assert.deepEqual(await next.done, { text: '新回答' }, name);
  }
});

test('signing out while a question is asked leaves nothing of it to the next account', async () => {
  const { agent, sessions, ask, server } = slow();
  let answer;
  server.answers.get_hotel_offers = () => new Promise((resolve) => { answer = resolve; });
  const old = ask(BOOK);
  await settle();
  sessions[0].answers[0]({ text: '', calls: [PRICES.calls[0]] });
  await settle();
  old.ui.live = false;
  agent.forget();
  answer(texts.get_hotel_offers);
  await old.done;
  const next = ask(BOOK);
  await settle();
  sessions[1].answers[0]({ text: '', calls: [call('create_order', ORDER).calls[0]] });
  await settle();
  sessions[1].answers[1]({ text: '好的', calls: [] });
  assert.equal((await next.done).text, '好的');
  assert.equal(server.calls.filter(({ name }) => name === 'create_order').length, 0);
});

test('the first screen stays as it is after a talk, which goes on from there', async () => {
  const a = await talk({ said: ['你好', '再见'], script: [{ text: '你好' }, { text: '再见' }] });
  a.flow.back();
  assert.deepEqual(a.screen().items, ['酒店预订', '我的订单', '优惠券和积分', '退出登录']);
  await a.pick('酒店预订');
  assert.equal(a.sessions.length, 1);
  assert.equal(a.sessions[0].prompts.length, 2);
});

test('signing out forgets the sign-in here, and the talk', async () => {
  const a = await talk({ said: ['你好'], script: [{ text: '你好' }] });
  a.flow.back();
  a.server.answers.token = () => ({ status: 400, body: { error: 'authorization_pending' } });
  a.server.answers.device = () => new Promise(() => {});
  await a.pick('退出登录');
  assert.equal(a.api.signedIn(), false);
  assert.equal(a.sent('revoke').length, 1);
  assert.equal(a.sessions[0].destroyed, true);
});

test('leaving while it listens lets go of the microphone', async () => {
  const a = app();
  a.flow.start();
  await settle();
  const before = a.mic.hushed;
  a.said.push(new Promise(() => {}));
  await a.pick('酒店预订');
  assert.equal(a.mic.hushed, before);
  a.flow.back();
  assert.equal(a.mic.hushed, before + 1);
  a.flow.stop();
  assert.equal(a.mic.hushed, before + 2);
});

test('several of one eSIM are not read out at the price of one', async () => {
  const item = { offerId: 'off_Esim0000000000000000', quantity: 3 };
  const b = await talk({ said: ['日本流量卡', '订三张'], script: [call('search_esims', { countries: ['JP'] }), call('create_order', { items: [item], contact: { name: 'x', email: 'kenji@example.com' } })] });
  await b.pick(b.screen().items[0]);
  await b.pick('预订');
  assert.match(b.screen().title, /核对订单/);
  assert.match(b.spoken.at(-1), /^3 份，每份 USD 7\.00，总价以订单为准/);
});

test('a phone number and an address are the user\'s to the last character', async () => {
  for (const [said, phone, yes] of [
    ['电话13800138000', '+8613800138000', true], ['电话13800138000', '+8613900138000', false], ['电话一三八 零零一三，八零零零', '13800138000', true],
    ['电话13800138000，2个人', '+86 138 0013 8000', true], ['090 1234 5678', '+81 90 1234 5678', true], ['090 1234 5678', '+81 80 1234 5678', false],
    ['351 912 345 678', '+351912345678', true], ['415 555 0123', '+14155550123', true], ['415 555 0123', '+14155550124', false],
    ['电话090，1234，5678，2个人', '+81 90 1234 5678', true], ['1月20号，415，555，0123', '+1 415 555 0123', true], ['1234，5678', '+81 90 1234 5678', false], ['1月20到21号', '+8613800138000', false],
  ]) assert.equal(saysPhone(said, phone), yes, `${said} ${phone}`);
  for (const [said, email, yes] of [
    ['发到 a.b@example.com', 'A.b@example.com', true], ['邮箱是 zhang 艾特 example 点 com', 'zhang@example.com', true], ['邮箱是一二三艾特qq点com', '123@qq.com', true],
    ['邮箱是 zhang.wei@example.com', 'zhang.wei@example.com', true], ['邮箱是 zhang.wei@example.com', 'wei@example.com', false], ['a@example.com.cn', 'a@example.com', false],
    ['邮箱 zhang下划线wei艾特example点com，谢谢', 'zhang_wei@example.com', true], ['邮箱 zhang杠wei艾特example点com', 'zhang-wei@example.com', true],
    ['付款邮件记得发', 'made.up@example.com', false], ['发到我邮箱', 'made.up@example.com', false],
  ]) assert.equal(saysEmail(said, email), yes, `${said} ${email}`);
  for (const [extra, email, sent] of [['，付款邮件记得发', 'made.up@example.com', 'kenji@example.com'], ['，邮箱是 zhang 艾特 example 点 com', 'zhang@example.com', 'zhang@example.com']]) {
    const a = await talk({ said: [BOOK + extra], script: [PRICES, call('create_order', { ...ORDER, contact: { ...ORDER.contact, email } })] });
    assert.ok((await a.pages()).includes(`发到 ${sent}`), email);
  }
  const b = await talk({ said: [`${BOOK}，邮箱是 zhang 艾特 example 点 com`], script: [PRICES, call('create_order', { ...ORDER, contact: { ...ORDER.contact, email: 'zheng@example.com' } }), { text: '请再说一遍邮箱' }] });
  assert.match(b.sessions[0].prompts.at(-1), /和用户说的对不上/);
});

test('a phone number and an address said one after the other are each the user\'s', async () => {
  const mail = 'zhang@example.com';
  const TRIP = '11月14号住两晚，两个人，入住人张伟，订外滩江畔大床房';
  for (const [said, phone, email] of [
    [[TRIP, '13800138000', mail], '+8613800138000', mail],
    [[TRIP, `邮箱${mail}`, '13800138000'], '+8613800138000', mail],
    [[TRIP, '13800138000', mail, mail], '+8613800138000', mail],
    [['11月14号住两晚，入住人张伟，订外滩江畔大床房', '2', '090 1234 5678'], '+819012345678', 'kenji@example.com'],
    [[TRIP, '415 555 0123', '2'], '+14155550123', 'kenji@example.com'],
  ]) {
    const order = { ...ORDER, contact: { ...ORDER.contact, phone, email } };
    const a = await talk({ said: [...said], script: [...said.slice(1).map(() => ({ text: '还有呢？' })), PRICES, call('create_order', order), { text: '请再说一遍' }] });
    for (const _ of said.slice(1)) await a.pick('继续说');
    assert.match(a.screen().title, /核对订单/, said.join(' | '));
    const all = await a.pages();
    assert.ok(all.includes(phone) && all.includes(email), all);
  }
});

/** `prices` a night, of hotels for a stay, as the server words them. */
function stayPrices(prices, stay, coupon) {
  const [hotel] = data.offers.hotels;
  const nights = (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
  const money = (n) => ({ amount: n.toFixed(2), currency: 'CNY' });
  return offersText({
    ...data.offers, stay, unavailable: [],
    hotels: prices.map((price, i) => {
      const total = price * nights * stay.rooms.length;
      return {
        ...hotel, hotelId: `htl_No${i}`, name: `湖边${i}号酒店`, localName: null,
        offers: [{
          ...hotel.offers[1], offerId: `off_No${i}x0`, hotelId: `htl_No${i}`, roomCount: stay.rooms.length, total: money(total), perRoomNight: money(price),
          ...(coupon && { coupon: { couponId: 'cpn_A', name: '首单礼', discount: money(coupon), total: money(total - coupon), onlyFor: null } }),
        }],
      };
    }),
  });
}

test('a price is of the whole stay, with what a night comes to beside it', async () => {
  const room = { adults: 1, childrenAges: [] };
  const week = { checkIn: '2027-01-20', checkOut: '2027-01-27', rooms: [room] };
  const look = (stay) => [call('search_hotels', { destination: WEST_LAKE, stay }), call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay })];
  const a = app({ said: ['杭州靠近西湖，200元一晚，一个人，1月20到27号'], script: look(week) });
  a.server.answers.get_hotel_offers = () => stayPrices([200, 210], week);
  await begun(a);
  assert.deepEqual(a.screen().items.slice(0, 2), ['1400元（每晚200） 湖边0号酒店', '1470元（每晚210） 湖边1号酒店']);
  assert.match(a.spoken.at(-1), /湖边0号酒店，7 晚共 1400元，每晚约 200元/);
  await a.pick('湖边0号酒店');
  assert.match(a.screen().lines[0], /7 晚，1 成人，总价$/);
  assert.match(a.screen().items[0], /^1400元（每晚200） Deluxe King Room/);
  await a.pick('1400元');
  assert.match(await a.pages(), /总价 CNY 1400\.00（每晚约 CNY 200\.00）/);

  const lineOf = (stay, coupon) => readOffers(stayPrices([200], stay, coupon), new Map())[0];
  assert.ok(lineOf(week, 70).lines.includes('总价 CNY 1330.00（每晚约 CNY 190.00，优惠前 CNY 1400.00）'));
  // One night is its own total; two rooms are both in it.
  const night = { ...week, checkOut: '2027-01-21' };
  assert.ok(lineOf(night).lines.includes('总价 CNY 200.00'));
  assert.equal(about(lineOf(night)), '200元');
  assert.equal(about(lineOf({ ...week, rooms: [room, room] })), '2800元（每间每晚200）');
  assert.equal(about(lineOf({ ...night, rooms: [room, room] }), '起'), '400元起（每间200）');
});

test('rooms of one name are told apart by their type, and what the server says of a room is shown', async () => {
  const [hotel] = data.offers.hotels;
  const text = offersText({ ...data.offers, unavailable: [], hotels: [{ ...hotel, offers: [hotel.offers[1]] }] });
  const line = text.split('\n').find((one) => / Offer off_/.test(one));
  const facts = /1 room: .*? · room type rmt_\w+/;
  assert.match(line, facts);
  const offer = (id, type, room, price) => line.replace(/off_\w+/, `off_${id}`).replace(facts, `1 room: ${room} · room type rmt_${type}`)
    .replace(/[A-Z]{3} [\d.]+ total \(average [A-Z]{3} [\d.]+/, `CNY ${price}.00 total (average CNY ${price / 2}.00`);
  const TWIN = '"标准房", beds: "2张单人床", 20 m², max 2 guests, no window';
  const KING = '"标准房", beds: "1张大床", 30–35 m², max 2 guests, window';
  const a = app({ said: [BOOK], script: [PRICES, { text: '有房。' }] });
  a.server.answers.get_hotel_offers = () => text.replace(line, [
    offer('Twin', 'Twin', TWIN, 200), offer('TwinDear', 'Twin', TWIN, 220), offer('King', 'King', KING, 260),
    offer('Suite', 'Suite', '"套房", beds not listed, size not stated, max occupancy not listed, window not listed', 400),
    offer('NoName', 'NoName', 'room name not listed, beds: "1张圆床", size not stated, max 1 guest, window in some rooms', 500),
  ].join('\n'));
  await begun(a);
  await a.pick(a.screen().items.find((label) => /房型/.test(label)));
  const rooms = a.screen().items;
  assert.equal(rooms.length, 4, rooms.join());
  assert.match(rooms[0], /^200元.* 标准房 2张单人床/);
  assert.match(rooms[1], /^260元.* 标准房 1张大床/);
  assert.match(rooms[2], /^400元.* 套房 含早/);
  assert.match(rooms[3], /^500元.* 房型未注明/);
  await a.pick(rooms[1]);
  assert.match(await a.pages(), /1张大床，30–35 m²，最多住 2 人，有窗/);

  const lines = (room) => readOffers(text.replace(line, offer('One', 'One', room, 200)), new Map())[0].lines.join('\n');
  assert.match(lines(TWIN), /2张单人床，20 m²，最多住 2 人，无窗/);
  for (const [beds, said] of [['1 queen bed', '1 张大床'], ['1 queen bed + 1 single bed', '1 张大床加 1 张单人床'], ['2 single beds', '2 张单人床'], ['1 king bed or 2 twin beds', '1 king bed or 2 twin beds'], ['1 round bed + 1 single bed', '1 round bed + 1 single bed']])
    assert.ok(lines(`"房", beds: "${beds}", 20 m², max 2 guests, window`).includes(`\n${said}，20 m²`), beds);
  assert.match(lines('"房", beds not listed, size not stated, max 1 guest, window in some rooms'), /\n最多住 1 人，部分房间有窗\n/);
  assert.doesNotMatch(lines('"房", beds not listed, size not stated, max occupancy not listed, window not listed'), /listed|stated|窗|最多住/);
});

test('more hotels, and their rooms, are held to what the user requires of an offer', async () => {
  const filters = { requireBreakfast: true, requireFreeCancellation: true };
  const [search, offers] = LOOK;
  const a = app({ said: [`${LAKE}，要含早餐，能免费取消`], script: [search, call('get_hotel_offers', { ...offers.calls[0].input, filters })] });
  a.server.answers.search_hotels = () => Array.from({ length: 14 }, (_, i) => `${i + 1}. Hotel: "店${i}" · 3★ · htl_No${i}`).join('\n');
  a.server.answers.get_hotel_offers = () => priceList([205, 195]);
  await begun(a);
  await a.pick('再找几家');
  assert.equal(a.screen().title, '选一家酒店');
  await a.pick(a.screen().items[0]);
  const asked = a.sent('get_hotel_offers');
  assert.equal(asked.length, 3);
  for (const input of asked) {
    contract.hotelOffersInput.parse(asCall('get_hotel_offers', input));
    assert.deepEqual(input.filters, filters);
  }
});

const NOV_14 = { checkIn: '2026-11-14', checkOut: '2026-11-16', rooms: [{ adults: 2, childrenAges: [] }] };
const NOV_21 = { ...NOV_14, checkIn: '2026-11-21', checkOut: '2026-11-23' };
/** The hotels asked for, at 200 a night or, from the 21st, 260 for another room. */
const byDate = (input) => {
  const { hotelIds, stay } = byStay(input);
  const later = stay.checkIn === NOV_21.checkIn;
  const text = stayPrices(hotelIds.map(() => (later ? 260 : 200)), stay).replace(/(htl|off)_No(\d+)/g, (_, kind, i) => `${kind}_No${hotelIds[i].slice(6)}${kind === 'off' && later ? 'Later' : ''}`)
    .replace(/湖边(\d+)号/g, (_, i) => `湖边${hotelIds[i].slice(6)}号`);
  return later ? text.replace(/rmt_\w+/g, 'rmt_Later').replace(/1 room: "[^"]*"/g, '1 room: "晚来房"') : text;
};
const priced = (hotelId, stay) => call('get_hotel_offers', { hotelIds: [hotelId], stay }).calls[0];

test('a hotel priced for two stays is opened for the one its price is of', async () => {
  const a = app({ said: ['湖边0号酒店，11月14号或者21号住两晚，两个人，哪个便宜'], script: [{ calls: [priced('htl_No0', NOV_14)] }, { calls: [priced('htl_No0', NOV_21)] }, { text: '14号便宜。' }] });
  a.server.answers.get_hotel_offers = byDate;
  await begun(a);
  await a.pick('选湖边0号酒店的房型');
  assert.deepEqual(a.sent('get_hotel_offers')[2].stay, NOV_14);
  assert.match(a.screen().lines[0], /^11月14日到11月16日/);
  await a.pick('400元');
  assert.match(await a.pages(), /2026-11-14（周六）入住/);
});

test('the rooms of a hotel priced for two stays at once are of one of them', async () => {
  const a = app({
    said: ['上海的酒店', '11月14号或者21号住两晚，两个人'],
    script: [call('search_hotels', { destination: { kind: 'place_name', name: 'Shanghai', countryCode: 'CN' } }), { text: '哪天入住？' }, { calls: [priced('htl_No0', NOV_14), priced('htl_No0', NOV_21)] }],
  });
  a.server.answers.get_hotel_offers = byDate;
  await begun(a);
  await a.pick('The Bund');
  await a.pick('继续说');
  assert.match(a.screen().lines[0], /^11月14日到11月16日/);
  assert.deepEqual(a.screen().items.map((label) => label.split(' ')[0]), ['400元（每晚200）']);
});

test('hotels priced for dates of their own are each listed with them', async () => {
  const a = app({ said: ['湖边0号酒店11月14号住两晚，湖边1号酒店11月21号住两晚，两个人'], script: [{ calls: [priced('htl_No0', NOV_14), priced('htl_No1', NOV_21)] }] });
  a.server.answers.get_hotel_offers = byDate;
  await begun(a);
  assert.equal(a.screen().title, '选一家酒店');
  assert.doesNotMatch(a.screen().lines.join(), /11月/);
  assert.deepEqual(a.screen().items.slice(0, 2), ['11月14日到11月16日 400元（每晚200） 湖边0号酒店', '11月21日到11月23日 520元（每晚260） 湖边1号酒店']);
  await a.pick('湖边1号酒店');
  assert.match(a.screen().lines[0], /^11月21日到11月23日/);
  assert.deepEqual(a.sent('get_hotel_offers')[2].stay, NOV_21);
});

test('more hotels are priced for the dates of the list, also when the search had none or others', async () => {
  const place = { kind: 'place_name', name: 'Hangzhou', countryCode: 'CN' };
  const page = (from, next) => [...Array.from({ length: 12 }, (_, i) => `${i + 1}. Hotel: "店${from + i}" · 3★ · htl_No${from + i}`), ...(next ? [`Next page: call again with { cursor: "${next}" }. Only limit and note can go with it.`] : [])].join('\n');
  const together = call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay: NOV_21 });
  const apart = { calls: [priced('htl_No0', NOV_21), priced('htl_No1', NOV_21)] };
  for (const [stay, prices] of [[undefined, together], [NOV_14, together], [NOV_14, apart]]) {
    const a = app({ said: ['杭州，11月21号住两晚，两个人，260元左右'], script: [call('search_hotels', { destination: place, ...(stay && { stay }) }), prices] });
    a.server.answers.search_hotels = ({ cursor }) => (cursor ? page(12) : page(0, 'c_two'));
    // Of those asked for, two have a room.
    a.server.answers.get_hotel_offers = (input) => byDate({ ...input, hotelIds: input.hotelIds.slice(0, 2) });
    await begun(a);
    assert.match(a.screen().lines[0], /^11月21日到11月23日/);
    // The rest of the page, then the next.
    for (const pages of [1, 2]) {
      await a.pick('再找几家');
      assert.equal(a.sent('search_hotels').length, pages);
      const asked = a.sent('get_hotel_offers').at(-1);
      assert.deepEqual([asked.stay, asked.currency], [NOV_21, 'CNY']);
      contract.hotelOffersInput.parse(asCall('get_hotel_offers', asked));
      assert.match(a.screen().lines[0], /^11月21日到11月23日/);
    }
  }
});

const HANGZHOU_CITY = { kind: 'place_name', name: 'Hangzhou', countryCode: 'CN' };
const pageOf = (from, n, next) => [...Array.from({ length: n }, (_, i) => `${i + 1}. Hotel: "店${from + i}" · 3★ · htl_No${from + i}`), ...(next ? [`Next page: call again with { cursor: "${next}" }. Only limit and note can go with it.`] : [])].join('\n');
const lastPage = async (a) => {
  while (a.screen().items.includes('更多酒店')) await a.pick('更多酒店');
};

test('more hotels are priced for the stay the list shows, not the one priced last', async () => {
  const ids = ['htl_No0', 'htl_No1'];
  const a = app({
    said: ['杭州，11月14号或者21号住两晚，两个人，哪个便宜'],
    script: [call('search_hotels', { destination: HANGZHOU_CITY, stay: NOV_14 }), { calls: [NOV_14, NOV_21].map((stay) => call('get_hotel_offers', { hotelIds: ids, stay }).calls[0]) }],
  });
  a.server.answers.search_hotels = ({ cursor }) => (cursor ? pageOf(14, 4) : pageOf(0, 14, 'c_two'));
  a.server.answers.get_hotel_offers = byDate;
  await begun(a);
  // The rest of the page, then the next.
  for (const first of ['htl_No10', 'htl_No14']) {
    assert.match(a.screen().lines[0], /^11月14日到11月16日/);
    await lastPage(a);
    await a.pick('再找几家');
    const asked = a.sent('get_hotel_offers').at(-1);
    assert.deepEqual([asked.hotelIds[0], asked.stay], [first, NOV_14]);
  }
  assert.match(a.screen().lines[0], /^11月14日到11月16日/);
});

test('a hotel whose offers are unreadable does not keep the next ones away, one not reached can be asked again', async () => {
  for (const reason of ['offers_unreadable', 'temporarily_unavailable']) {
    const a = app({ said: ['杭州，11月14号住两晚，两个人'], script: [call('search_hotels', { destination: HANGZHOU_CITY, stay: NOV_14 }), call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay: NOV_14 })] });
    a.server.answers.search_hotels = ({ cursor }) => (cursor ? pageOf(12, 4) : pageOf(0, 12, 'c_two'));
    let down = true;
    a.server.answers.get_hotel_offers = (input) => (down && input.hotelIds.includes('htl_No10')
      ? offersText({ ...data.offers, hotels: [], unavailable: input.hotelIds.map((hotelId, i) => ({ hotelId, name: '店', localName: null, reason: i ? 'sold_out' : reason, omitted: null, fromTotal: null, roomTypes: null })) })
      : byDate(input));
    await begun(a);
    await lastPage(a);
    await a.pick('再找几家');
    if (reason === 'temporarily_unavailable') {
      assert.match(a.screen().lines[0], /房价没有读到/);
      down = false;
      await a.pick('重试');
      assert.match(a.screen().items[0], /湖边10号酒店/);
    } else assert.match(a.screen().items[0], /湖边12号酒店/);
  }
});

test('hotels listed before there were dates are still to be priced', async () => {
  for (const paged of [false, true]) {
    const a = app({ said: ['杭州的酒店', '11月14号住两晚，两个人'], script: [call('search_hotels', { destination: HANGZHOU_CITY }), call('get_hotel_offers', { hotelIds: ['htl_No0', 'htl_No1'], stay: NOV_14 })] });
    a.server.answers.search_hotels = ({ cursor }) => (cursor ? pageOf(14, 2) : pageOf(0, 14, 'c_two'));
    a.server.answers.get_hotel_offers = byDate;
    await begun(a);
    assert.match(a.screen().lines[0], /还没有日期/);
    if (paged) {
      await lastPage(a);
      await a.pick('再找几家');
      assert.deepEqual(a.screen().items.slice(0, 2), ['3星 店14', '3星 店15']);
    }
    await a.pick('换个要求');
    assert.match(a.screen().lines[0], /^11月14日到11月16日/);
    await lastPage(a);
    await a.pick('再找几家');
    const left = ['htl_No10', 'htl_No11', 'htl_No12', 'htl_No13'];
    assert.deepEqual(a.sent('get_hotel_offers').at(-1).hotelIds, paged ? [...left, 'htl_No14', 'htl_No15'] : left);
  }
});

test('hotels priced for parties of their own are each listed with them', async () => {
  const four = { ...NOV_14, rooms: [{ adults: 4, childrenAges: [] }] };
  const list = async (stays) => {
    const a = app({ said: ['湖边0号酒店和湖边1号酒店，11月14号或者21号住两晚，两个人或者四个人'], script: [{ calls: stays.map((stay, i) => priced(`htl_No${i}`, stay)) }] });
    a.server.answers.get_hotel_offers = byDate;
    await begun(a);
    return a;
  };
  const a = await list([NOV_14, four]);
  assert.match(a.screen().lines[0], /^11月14日到11月16日，2 晚，各家人数不同/);
  assert.deepEqual(a.screen().items.slice(0, 2), ['2 成人 400元（每晚200） 湖边0号酒店', '4 成人 400元（每晚200） 湖边1号酒店']);
  const b = await list([NOV_14, { ...NOV_21, rooms: four.rooms }]);
  assert.deepEqual(b.screen().items.slice(0, 2), ['11月14日到11月16日 2 成人 400元（每晚200） 湖边0号酒店', '11月21日到11月23日 4 成人 520元（每晚260） 湖边1号酒店']);
});

/** Live offers of several dates in one answer. `price`: a night there, by day and hotel id; null for no room. */
const severalText = ({ hotelIds, dates, rooms }, price, reason = 'sold_out') => {
  const [hotel] = data.offers.hotels;
  const { stay, hotels, unavailable, ...rest } = data.offers;
  const money = (n) => ({ amount: n.toFixed(2), currency: 'CNY' });
  return contract.renderToolResult('get_hotel_offers', {
    ...rest, rooms,
    dates: dates.map((days) => {
      const nights = (Date.parse(days.checkOut) - Date.parse(days.checkIn)) / 86_400_000;
      const day = Number(days.checkIn.slice(8));
      const at = hotelIds.map((hotelId) => ({ hotelId, each: price(day, hotelId) }));
      return {
        ...days,
        hotels: at.filter(({ each }) => each).map(({ hotelId, each }) => ({
          ...hotel, hotelId, name: `店${hotelId.slice(6)}`, localName: null,
          offers: [{ ...hotel.offers[1], offerId: `off_${hotelId.slice(4)}d${day}`, hotelId, total: money(each * nights), perRoomNight: money(each) }],
        })),
        unavailable: at.filter(({ each }) => !each).map(({ hotelId }) => ({ hotelId, name: `店${hotelId.slice(6)}`, localName: null, reason, omitted: null, fromTotal: null, roomTypes: null })),
      };
    }),
  }, 'mcp', {});
};
const several = (hotelIds, stays, more = {}) => ({ calls: [{ name: 'get_hotel_offers', input: { hotelIds, dates: stays.map(({ checkIn, checkOut }) => ({ checkIn, checkOut })), rooms: stays[0].rooms, ...more } }] });
const onServer = { skip: !dated && 'the contract at hand takes one stay' };

test('dates the user chooses between go to the server in one call, and the model compares them', onServer, async () => {
  const ids = ['htl_No0', 'htl_No1', 'htl_No2'];
  // 店2 has a room on the 21st alone, and 店0 is dearer then.
  const price = (day, id) => (id === 'htl_No2' && day === 14 ? null : day === 14 ? 200 : id === 'htl_No0' ? 260 : 150);
  const words = '店1最便宜的是11月21日，300元。店2 11月14日没房。';
  const a = app({ said: ['杭州，11月14号或者21号住两晚，两个人，哪个便宜'], script: [several(ids, [NOV_14, NOV_21]), { text: words }] });
  a.server.answers.get_hotel_offers = (input) => (input.dates.length > 1 ? severalText(input, price) : byDate(input));
  await begun(a);
  const [asked] = a.server.calls.filter(({ name }) => name === 'get_hotel_offers').map(({ input }) => input);
  contract.hotelOffersInput.parse(asked);
  assert.deepEqual(asked.dates.map(({ checkIn }) => checkIn), ['2026-11-14', '2026-11-21']);
  assert.match(a.sessions[0].prompts[1], /which is the cheapest and which has no room/);
  assert.equal(a.screen().lines[0], words);
  assert.equal(a.spoken.at(-1), words);

  await a.pick('选日期');
  assert.deepEqual(a.screen().items, ['11月14日到11月16日 2 家，400元起（每晚200）', '11月21日到11月23日 3 家，300元起（每晚150）']);
  assert.match(a.screen().lines[0], /没算优惠券和积分/);
  await a.pick('11月21日');
  assert.match(a.screen().lines[0], /^11月21日到11月23日，2 晚，2 成人/);
  assert.deepEqual(a.screen().items.slice(0, 3), ['520元（每晚260） 店0', '300元（每晚150） 店1', '300元（每晚150） 店2']);
  // Its rooms are asked for that date alone, for the terms and what comes off.
  await a.pick('店0');
  assert.deepEqual(a.sent('get_hotel_offers').at(-1).stay, NOV_21);
  assert.equal(a.server.calls.at(-1).input.dates.length, 1);
  a.flow.back();
  a.flow.back();
  assert.equal(a.screen().title, '选日期');
  a.flow.back();
  assert.equal(a.screen().lines[0], words);
});

test('one hotel on several dates is opened for the date picked, and ordered from that date\'s own offers', onServer, async () => {
  const order = { ...ORDER, items: [{ ...ORDER.items[0], offerId: 'off_No0d14' }] };
  const a = app({ said: ['湖边0号酒店，11月14号或者21号住两晚，两个人，入住人张伟，电话13800138000，哪天便宜就订哪天'], script: [several(['htl_No0'], [NOV_14, NOV_21]), call('create_order', order), { text: '14号便宜。' }] });
  a.server.answers.get_hotel_offers = (input) => (input.dates.length > 1 ? severalText(input, (day) => (day === 14 ? 200 : 260)) : byDate(input));
  await begun(a);
  // What cancelling costs isn't in an answer of several dates: nothing is ordered from it.
  assert.match(a.sessions[0].prompts[2], /重新用 get_hotel_offers/);
  await a.pick('选日期');
  assert.deepEqual(a.screen().items, ['11月14日到11月16日 400元（每晚200）', '11月21日到11月23日 520元（每晚260）']);
  await a.pick('11月14日');
  assert.match(a.screen().lines[0], /^11月14日到11月16日/);
  assert.deepEqual(a.sent('get_hotel_offers').at(-1).stay, NOV_14);
});

test('a call of several dates keeps within what the server prices at once, and to the years to come', onServer, async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `htl_No${i}`);
  const gone = [NOV_14, NOV_21].map((stay) => ({ ...stay, checkIn: stay.checkIn.replace('2026', '2025'), checkOut: stay.checkOut.replace('2026', '2025') }));
  const a = app({ said: ['杭州，11月14号或者21号住两晚，两个人，要含早餐，哪个便宜'], script: [several(ids, gone, { filters: { requireBreakfast: true } }), { text: '都没房。' }] });
  a.server.answers.get_hotel_offers = (input) => severalText(input, () => null);
  await begun(a);
  const { input } = a.server.calls.find(({ name }) => name === 'get_hotel_offers');
  contract.hotelOffersInput.parse(input);
  assert.deepEqual(input.hotelIds, ids.slice(0, 7));
  assert.deepEqual(input.dates.map(({ checkIn }) => checkIn), ['2026-11-14', '2026-11-21']);
  assert.deepEqual(input.filters, { requireBreakfast: true });
  assert.deepEqual(a.screen().items, ['继续说', '回到首页']);
});

test('the same days of two years are two dates to pick from', onServer, async () => {
  const later = { ...NOV_14, checkIn: '2027-11-14', checkOut: '2027-11-16' };
  const a = app({ said: ['杭州，2026年或者2027年的11月14号住两晚，两个人，哪个便宜'], script: [several(['htl_No0', 'htl_No1'], [NOV_14, later]), { text: '一样。' }] });
  a.server.answers.get_hotel_offers = (input) => (input.dates.length > 1 ? severalText(input, () => 200) : byDate(input));
  await begun(a);
  await a.pick('选日期');
  assert.deepEqual(a.screen().items.map((label) => label.split(' ')[0]), ['2026年11月14日到11月16日', '2027年11月14日到11月16日']);
  await a.pick('2027年');
  assert.match(a.screen().lines[0], /^2027年11月14日到11月16日/);
  await a.pick('店0');
  assert.deepEqual(a.sent('get_hotel_offers').at(-1).stay, later);
});

test('of several dates only those with a room are there to pick', onServer, async () => {
  const a = app({ said: ['杭州，11月14号或者21号住两晚，两个人，哪个便宜'], script: [several(['htl_No0', 'htl_No1'], [NOV_14, NOV_21]), { text: '只有21号有房。' }] });
  a.server.answers.get_hotel_offers = (input) => severalText(input, (day) => (day === 14 ? null : 150));
  await begun(a);
  await a.pick('选酒店');
  assert.match(a.screen().lines[0], /^11月21日到11月23日/);
});

test('room types whose offers were left out of an answer are asked for and listed', async () => {
  const [hotel] = data.offers.hotels;
  const text = offersText({ ...data.offers, unavailable: [], hotels: [{ ...hotel, offers: [hotel.offers[1]] }] });
  const line = text.split('\n').find((one) => / Offer off_/.test(one));
  const offer = (n) => line.replace(/off_\w+/, `off_Type${n}`).replace(/rmt_\w+/, `rmt_Type${n}`).replace(/1 room: "[^"]*"/, `1 room: "房型${n}"`).replace(/[A-Z]{3} [\d.]+ total/, `CNY ${200 + n * 10}.00 total`);
  const types = Array.from({ length: 13 }, (_, n) => `- Room type rmt_Type${n} · "房型${n}" · from CNY ${200 + n * 10}.00 · 1 offer`);
  const first = [text.replace(line, offer(0)), ...types].join('\n');
  for (const down of [false, true]) {
    const a = app({ said: [BOOK], script: [PRICES, { text: '有房。' }] });
    a.server.answers.get_hotel_offers = ({ roomTypeIds }) => {
      if (!roomTypeIds) return first;
      return down ? failing('rate_limited') : text.replace(line, roomTypeIds.map((id) => offer(Number(id.slice(8)))).join('\n'));
    };
    await begun(a);
    await a.pick(a.screen().items.find((label) => /房型/.test(label)));
    const asked = a.sent('get_hotel_offers').filter(({ roomTypeIds }) => roomTypeIds);
    for (const input of asked) contract.hotelOffersInput.parse(asCall('get_hotel_offers', input));
    if (down) {
      // Those that were read can still be booked.
      assert.equal(a.screen().items.length, 1);
      continue;
    }
    assert.deepEqual(asked.map(({ roomTypeIds }) => roomTypeIds.length), [10, 2]);
    const listed = [...a.screen().items];
    while (a.screen().items.includes('更多房型')) {
      await a.pick('更多房型');
      listed.push(...a.screen().items);
    }
    assert.equal(listed.filter((label) => /房型\d/.test(label)).length, 13);
  }
});

test('a token refreshed while the user signs out does not sign them in again', async () => {
  for (const refused of [false, true]) {
    const storage = signedIn(0);
    const a = app({ storage });
    const { token } = a.server.answers;
    let answer;
    a.server.answers.token = () => new Promise((resolve) => { answer = () => resolve(refused ? { status: 400, body: { error: 'invalid_grant' } } : token()); });
    const asked = a.api.me().catch(({ code }) => code);
    await settle();
    await a.api.logout();
    assert.equal(a.api.signedIn(), false);
    // Someone signs in before the old answer comes: it leaves them alone.
    const other = signedIn().getItem('fortrip.session').replace('old', 'other').replace('rt0', 'rt-other');
    if (refused) storage.setItem('fortrip.session', other);
    answer();
    assert.equal(await asked, 'unauthenticated');
    assert.equal(storage.getItem('fortrip.session'), refused ? other : null);
  }
});

test('an eSIM says what cannot be undone and what happens when a day\'s data is used up', async () => {
  const [esim] = data.esims.offers;
  const linesOf = (offer, addsTo = null) => readOffers(contract.renderToolResult('search_esims', { ...data.esims, addsTo, offers: [{ ...esim, ...offer }] }, 'mcp', {}), new Map())[0].lines.join('\n');
  const day = { dataGb: 3, dataPer: 'day' };
  assert.match(linesOf({ ...day, slowsToKbps: null }), /每天 3 GB，用完后当天不能上网/);
  assert.match(linesOf({ ...day, slowsToKbps: 512 }), /每天 3 GB，用完后当天降到 512 kbps/);
  assert.match(linesOf({ ...day, slowsToKbps: 1000 }), /每天 3 GB，用完后当天降到 1 Mbps/);
  const added = { itemId: 'itm_JapanEsim10000000000', title: 'Japan 10 GB' };
  const topUp = { installWithinDays: null, coupon: null };
  assert.match(linesOf(topUp, added), /立即生效，不能取消，也不能退款/);
  assert.doesNotMatch(linesOf(topUp, added), /全额退款|支持 eSIM/);
  assert.match(linesOf({}), /安装前可全额退款，装好或过了安装期限就不能退/);
  assert.match(linesOf({}), /手机要支持 eSIM、没有锁运营商；只有流量，没有号码、电话和短信/);
  assert.doesNotMatch(linesOf({}), /不能取消/);
  assert.match(linesOf({ refundable: false }), /付款后不可退款/);
  assert.doesNotMatch(linesOf({ refundable: false }), /全额退款/);
  const plan = await talk({ said: ['日本流量卡', '订一张'], script: [call('search_esims', { countries: ['JP'] }), call('create_order', { items: [{ offerId: esim.offerId }], contact: { name: 'x', email: 'kenji@example.com' } })] });
  await plan.pick(plan.screen().items[0]);
  assert.match(await plan.pages(), /安装前可全额退款/);
  await plan.pick('预订');
  assert.match(plan.screen().title, /核对订单/);
  assert.match(await plan.pages(), /安装前可全额退款/);
  const a = app({ said: ['给流量卡加 5GB'], script: [call('search_esims', { addTo: added.itemId }), call('create_order', { items: [{ offerId: esim.offerId, addTo: added.itemId }], contact: { name: 'x', email: 'kenji@example.com' } })] });
  a.server.answers.search_esims = () => contract.renderToolResult('search_esims', { ...data.esims, addsTo: added, offers: [{ ...esim, ...topUp }] }, 'mcp', {});
  await begun(a);
  await a.pick(a.screen().items[0]);
  assert.match(await a.pages(), /不能取消，也不能退款/);
  await a.pick('预订');
  assert.match(a.screen().title, /核对订单/);
  assert.match(await a.pages(), /不能取消，也不能退款/);
});

test('what only the answer that made an order says is told: a code not applied, a higher total', async () => {
  const money = (amount) => ({ amount, currency: 'USD' });
  const made = (extra) => contract.renderToolResult('create_order', { ...data.awaiting, ...extra }, 'mcp', {});
  for (const [extra, words] of [
    [{ couponRefused: { code: 'SAVE10', reason: 'below_min_spend' } }, /优惠码 SAVE10 没有用上：没到最低消费/],
    [{ couponRefused: { code: 'SAVE10', reason: 'something_new' } }, /优惠码 SAVE10 没有用上/],
    [{ moreThanOffered: { by: money('12.00'), offered: money('353.00'), held: [] } }, /总价比刚才看到的 USD 353\.00 多 USD 12\.00/],
  ]) for (const down of [false, true]) {
    const text = made(extra);
    assert.match(text, /Tell the user/);
    const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
    a.server.answers.create_order = () => text;
    if (down) a.server.answers.get_order_json = () => ({ status: 503, body: {} });
    await a.pages();
    await a.pick('确认下单');
    assert.match(a.spoken.at(-1), words);
    assert.match(a.spoken.at(-1), /付款链接/);
    assert.match(await a.pages(), words);
  }
  const plain = await talk({ said: [BOOK], script: [PRICES, call('create_order', ORDER)] });
  await plain.pages();
  await plain.pick('确认下单');
  assert.match(plain.spoken.at(-1), /^订单已创建/);
});

test('a sign-in left for another code, or signed out of, is not stored', async () => {
  for (const leave of [(api) => api.startLogin(), (api) => api.logout()]) {
    const storage = memory();
    const a = app({ storage });
    const { token } = a.server.answers;
    const started = await a.api.startLogin();
    let answer;
    a.server.answers.token = () => new Promise((resolve) => { answer = () => resolve(token()); });
    const polled = a.api.pollLogin(started);
    await settle();
    await leave(a.api);
    answer();
    assert.notEqual(await polled, 'done');
    assert.equal(a.api.signedIn(), false);
  }
});

test('cancelling says what becomes of the points, the coupon and money only held', async () => {
  const { confirmed } = data;
  const [item] = confirmed.items;
  const points = (used) => ({ used, off: { amount: '150.00', currency: 'USD' } });
  const shown = async (order, items) => {
    const a = app({ said: ['取消订单'], script: [call('cancel_order', { orderId: confirmed.orderId, ...(items && { items }) })] });
    a.server.answers.get_order_json = () => order;
    await begun(a);
    assert.equal(a.sent('cancel_order').length, 0);
    return { all: await a.pages(), spoken: a.spoken.at(-1) };
  };
  const whole = (cancel, extra) => ({ ...confirmed, points: points(15000), ...extra, cancel: { ...confirmed.cancel, ...cancel } });
  const lost = await shown(whole({ returnsPoints: 10000, returnsCoupon: false }));
  assert.match(lost.all, /用掉的 15000 积分退回 10000，损失 5000/);
  assert.match(lost.all, /优惠券不退回/);
  assert.match(lost.spoken, /损失 5000 积分/);
  assert.match((await shown(whole({ returnsPoints: 0 }))).all, /用掉的 15000 积分退回 0，损失 15000/);
  const free = await shown(whole({ returnsPoints: 15000, returnsCoupon: true }));
  assert.match(free.all, /用掉的 15000 积分全部退回/);
  assert.match(free.all, /优惠券会退回/);
  assert.doesNotMatch(free.spoken, /积分/);
  assert.match((await shown(whole({ returnsPoints: undefined }))).all, /能退回多少积分，现在还不知道/);
  assert.doesNotMatch((await shown({ ...confirmed, points: null })).all, /积分/);
  assert.match((await shown(whole({}, { points: null, payment: { ...confirmed.payment, status: 'authorized' } }))).all, /取消要扣 USD 120\.00，其余 USD 246\.00 不会扣款/);
  // One item: its own share, and a coupon the other still uses isn't lost.
  const other = { ...item, itemId: 'itm_Other00000000000000', points: points(6000), discount: { amount: '5.00', currency: 'USD' }, cancel: { ...item.cancel, returnsPoints: 2000, returnsCoupon: false } };
  const order = { ...confirmed, points: points(15000), items: [{ ...item, discount: { amount: '5.00', currency: 'USD' } }, other] };
  const one = await shown(order, [other.itemId]);
  assert.match(one.all, /用掉的 6000 积分退回 2000，损失 4000/);
  assert.doesNotMatch(one.all, /优惠券/);
});

test('no to any other change does not make it', async () => {
  for (const [tool, input] of [['manage_account', { redeem: 'ABC123' }], ['watch_price', { offerId: OFFER }], ['request_price_match', { offerId: OFFER, site: 'example.com' }]]) {
    for (const no of [(a) => a.pick('不要'), async (a) => { a.flow.back(); await settle(); }]) {
      const a = await talk({ said: ['好'], script: [call(tool, input)] });
      assert.ok(a.screen().items.includes('确认'), tool);
      assert.equal(a.screen().items[a.screen().index], '不要');
      await no(a);
      assert.equal(a.sent(tool).length, 0, tool);
    }
  }
});

test('what is confirmed is read to its last page first', async () => {
  const rooms = ORDER.items[0].hotel.rooms;
  const a = await talk({ said: [BOOK], script: [PRICES, call('create_order', { ...ORDER, items: [{ ...ORDER.items[0], hotel: { rooms, specialRequests: '要安静的高层房间，远离电梯。'.repeat(20) } }] })] });
  assert.match(a.screen().title, /（1\//);
  assert.ok(a.screen().items.includes('下一页'));
  while (a.screen().items.includes('下一页')) {
    assert.ok(!a.screen().items.includes('确认下单'));
    await a.pick('下一页');
  }
  assert.deepEqual(a.screen().items, ['确认下单', '稍后再订']);
});
