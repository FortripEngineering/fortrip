// The conversation. The model picks Fortrip's MCP tools by itself, whichever
// the server has. What this adds is what the model can't be trusted with:
// nothing is guessed for the user, nothing changes before they press a key,
// and no price is shown that a tool didn't give.
import { ORDERING } from './config.js';
import { ahead, budgetOf, budgetText, calendarOf, dialled, hasEmail, PARTY, saysDay, saysEmail, saysPhone, shortDay, weighsDays } from './heard.js';
import { amounts, blockerText, itemTitle, madeNotes, statusIn, money, packed, plain, promises, readable, readHotels, readOffers, statusText } from './text.js';

const ROUNDS = 10;
// How often it may say that it will look before it does.
const NUDGES = 3;
// How far from "about 200" a price may be, and the most the search is asked
// for: live prices are mostly below its estimates.
const NEAR = 0.3;
const ABOVE = 1.15;
const NEARBY = /靠近|附近|旁边|周边|周围|离.{1,12}近/;
// Hotels priced at once, so that there are some to pick from.
const PRICED = 10;
// Pages gone through for more of them before giving up.
const PAGES = 3;
// Past this a session is begun anew with the last of what was said.
const SESSION_CHARS = 200_000;
const KEPT = 3;

// Paying is by the link in the email.
const HIDDEN = ['pay_order', ...(ORDERING ? [] : ['create_order'])];
// Tools that change something with one input and only read with another.
const CHANGES = {
  watch_price: ({ offerId, stop }) => Boolean(offerId || stop),
  manage_account: ({ redeem, note }) => Boolean(redeem || note),
};
const STEPS = {
  search_hotels: '搜索酒店', get_hotel: '查看酒店', get_hotel_offers: '查实时房价', search_esims: '查流量卡', manage_esim: '管理 eSIM', request_price_match: '匹配价格',
  get_price_match: '查看价格匹配', watch_price: '降价提醒', create_order: '准备订单', get_order: '读取订单', list_orders: '读取订单', cancel_order: '准备取消', manage_account: '查看优惠券和积分',
};

// A guest's name as a hotel takes it.
const LATIN = /^[A-Za-z][A-Za-z' .-]*$/;
const SAME = /不变|一样|同样|照旧|还是|也是/;
// What an order, or one of its items, reads once cancelled or never to be paid.
const ENDED = ['cancelling', 'cancelled', 'closed', 'expired', 'failed'];
// Errors that may come after the change was made.
const unsure = ({ isError, error }) => isError && ['internal', 'service_unavailable'].includes(error?.code);
// A price check that failed, for all or for the only hotel asked about.
const unread = ({ isError, text }) => isError || /offers (?:could not be fetched this time|couldn't be read)/.test(text);
// One of its hotels may be readable when asked again: not one whose offers came back unreadable.
const missed = ({ isError, text }) => isError || /offers could not be fetched this time/.test(text);
const thrown = ({ isError, error }) => ({ code: error?.code ?? (isError ? 'service_unavailable' : 'unread'), retryAfter: error?.retryAfterSeconds });

const rules = (today) => `你是 Fortrip 的眼镜语音助手，用工具帮用户查酒店、订酒店、管理订单和买旅行流量卡。今天是 ${today}。${calendarOf(today.slice(0, 10))}
- 用户没说的不要猜。没说日期也可以先用 search_hotels 搜，不要填 stay，应用会把酒店列给用户选。查实时价前必须知道入住日期、晚数和人数，缺什么就一次问全，不要问别的。
- 用户没说预算就不要问，也不要填 sort 和价格上限；没说币种就不要填 currency。
- 酒店、价格、条款和订单状态只能来自工具结果。金额和币种照抄，不换算，不自己加减。
- 找酒店时先 search_hotels，再把最合适的 10 家一次交给 get_hotel_offers 查实时价。应用会把结果列成清单给用户选，不用你再念一遍。
- 用户要靠近某个景点、车站或地标时，destination 用 kind 为 point，location 填它的 WGS84 坐标。不知道坐标时，城市放在 destination，地标放在 text。
- 用户说“200元一晚”是要 200 元左右的，不是越便宜越好；说“200元以内”才是上限；说“200到300元”就是这个范围。
- 用户要订时，直接调用 create_order；要取消时，直接调用 cancel_order。应用会让用户按键确认，不要再用话确认。
- 入住人姓名和电话必须由用户说出，没说过就问，不要编。用户说中文姓名就够了，你转成护照拼音，不要让用户拼。
- 不能在眼镜上付款，也不要念链接：下单后，付款链接会马上发到用户邮箱，让用户打开邮箱查看并付款。
- 要查什么就立刻调用工具。不要只说“正在搜索”“请稍等”：不调用工具，就什么都没有发生。
- 用户没问，就不要提他的其他订单、优惠券和历史记录。
- 只有用户要求记住时，才填 note。
- 用中文回答，适合听：先说结论，最多 6 行，列酒店时最多 3 家，每家一行，写名称、星级和总价。不用 Markdown。`;

/** `value` with only the fields `schema` has: the server refuses a call for
 *  one more, and the model adds some, such as a locale. */
function fitted(schema, value) {
  if (Array.isArray(value)) return schema?.items ? value.map((one) => fitted(schema.items, one)) : value;
  if (!schema?.properties || value === null || typeof value !== 'object') return value;
  const kept = Object.entries(value).filter(([key, one]) => one !== null && (key in schema.properties || schema.additionalProperties !== false));
  return Object.fromEntries(kept.map(([key, one]) => [key, fitted(schema.properties[key], one)]));
}

// The app lists one stay's prices at a time, and keeps a call for offers by
// that stay. The server takes it as dates and rooms, or, till its new
// definition is live, as the stay.
const byStay = ({ dates: [dates], rooms, ...rest }) => ({ ...rest, stay: { ...dates, rooms } });
const byDates = ({ stay: { rooms, ...dates }, ...rest }) => ({ ...rest, dates: [dates], rooms });
/** An offers call kept by its stay, as those `tools` take it. */
const asTaken = (tools, input) =>
  input.stay && tools.some(({ name, inputSchema }) => name === 'get_hotel_offers' && inputSchema.properties?.dates) ? byDates(input) : input;

// Stays weighed against each other in one question.
const STAYS = 5;
const DAY = /^\d{4}-\d\d-\d\d$/;
const sameDays = (a, b) => a.checkIn === b.checkIn && a.checkOut === b.checkOut;

// Room types one call may ask for, and the most offers it may ask of a hotel.
const TYPES = 10;
const OFFERS = 30;

export function createAgent({ mcp, api, model, today }) {
  let session = null;
  let said = [];
  // Where in it the trip now spoken of begins, and whether that was priced.
  let tripFrom = 0;
  let settled = false;
  let results = [];
  let turns = [];
  // What the next question has to begin with: things the model did not see.
  let carry = [];
  let offers = new Map();
  // The hotels of the last search, in its order.
  let searched = [];
  // What the last search was for, its next page, and the hotels seen of it, for each stay.
  let search = {};
  let cursor = null;
  let seen = new Set();
  // The call that prices them, until it is made.
  let unpriced = null;
  // Whether the last search failed, and whether a point was asked for.
  let failed = false;
  let pointed = false;
  // The hotels of a search without dates.
  let undated = null;
  // Whether the user picks from those: the one they price next is listed whole.
  let picking = false;
  // The offers this question's tools gave, each with the `query` it answers.
  let fresh = [];
  // The stays this question weighs against each other, once known, and those
  // of them whose prices could not be read.
  let weighed = null;
  let unpricedStays = [];
  // The hotels priced for this question, each with its stay.
  let pricedNow = new Set();
  let me = null;
  // The question or the look-up being worked on. One the user left goes on
  // until its answer comes, and must then touch nothing of the next.
  let asking = null;

  const seenFor = (hotelId, stay) => `${hotelId} ${stay ? `${stay.checkIn} ${stay.checkOut} ${JSON.stringify(stay.rooms)}` : ''}`;
  const see = (hotelIds, stay) => hotelIds.forEach((hotelId) => seen.add(seenFor(hotelId, stay)));
  const pricedFor = (hotelIds, stay) => hotelIds.every((hotelId) => pricedNow.has(seenFor(hotelId, stay)));
  const unseen = (hotelIds, stay) => hotelIds.filter((hotelId) => !seen.has(seenFor(hotelId, stay)));

  /** Runs `work` as the only one. */
  async function alone(work) {
    if (asking) end();
    const mine = {};
    asking = mine;
    try {
      return await work(mine);
    } finally {
      if (asking === mine) asking = null;
    }
  }

  /** What `promise` answers, unless it was left meanwhile for another. */
  async function still(promise) {
    const mine = asking;
    const check = () => {
      if (mine !== asking) throw { code: 'left' };
    };
    const answer = await promise.catch((error) => {
      check();
      throw error;
    });
    check();
    return answer;
  }

  function end() {
    session?.destroy();
    session = null;
  }

  function forget() {
    asking = null;
    end();
    said = [];
    tripFrom = 0;
    settled = false;
    picking = false;
    results = [];
    turns = [];
    carry = [];
    offers = new Map();
    searched = [];
    search = {};
    cursor = null;
    seen = new Set();
    me = null;
  }

  const seenByModel = ({ name, description, inputSchema }) => {
    const { note, ...properties } = inputSchema.properties ?? {};
    // Notes are for the user's other assistants: only where they are kept on purpose.
    const parameters = note && name !== 'manage_account' ? { ...inputSchema, properties } : inputSchema;
    return { name, description, parameters };
  };

  async function begin({ instructions, tools }) {
    if (session && session.chars < SESSION_CHARS) return;
    end();
    if (turns.length) carry = [...turns.slice(-KEPT), ...results.slice(-KEPT).map((text) => `之前的工具结果：\n${text}`), ...carry];
    const mine = asking;
    const started = await model.start({ system: `${rules(today())}\n\nFortrip 的说明：\n${readable(instructions)}`, tools: tools.map(seenByModel) });
    if (mine !== asking) {
      started.destroy();
      throw { code: 'left' };
    }
    session = started;
    session.chars = 0;
    // Its calls are written by these, also once the server has others.
    session.tools = tools;
  }

  /** `ui`: { step(text), locked(text), confirm(screen), alive() }. Answers
   *  { text } to read out, { order } the user just made or cancelled, or what
   *  they can pick from: { hotels } or { esims }. `context` is for the model. */
  const ask = (question, ui, context) => alone(async (mine) => {
    const leave = () => {
      if (mine === asking) end();
    };
    const opened = await still(mcp.open());
    const tools = opened.tools.filter(({ name }) => !HIDDEN.includes(name));
    // New dates after a trip was priced are another trip: who came along on
    // the last one, its price and its place are not this one's.
    if (settled && !context && saysDay(question) && !SAME.test(question)) {
      tripFrom = said.length;
      settled = false;
    }
    // What a key says is the app's words, not the user's.
    if (!context) said.push(question);
    else carry.push(context);
    undated = null;
    fresh = [];
    weighed = null;
    unpricedStays = [];
    pricedNow = new Set();
    unpriced = null;
    failed = false;
    pointed = false;
    let retried = false;
    let widened = false;
    let looked = false;
    let next = question;
    let corrected = false;
    let nudges = 0;
    try {
      for (let round = 0; round < ROUNDS; round++) {
        await begin({ ...opened, tools });
        const input = [...carry.splice(0), next].join('\n\n');
        ui.step('正在思考');
        const { text, calls: asks } = await still(session.prompt(input));
        if (!ui.alive()) return leave();
        session.chars += input.length + text.length;
        // The model often stops at the search's estimates, which nobody can book.
        const calls = !asks.length && unpriced ? [{ name: 'get_hotel_offers', input: asTaken(session.tools, unpriced) }] : asks;
        console.log('[agent]', calls.map(({ name }) => name).join(', ') || (promises(text) ? 'said it would look, but did not' : 'answered'));
        if (!calls.length && promises(text)) {
          if (++nudges > NUDGES) throw { code: 'stuck' };
          // In a talk where it went on like this it does so again: begin anew.
          if (nudges === NUDGES) end();
          next = `你只说了要查，没有调用工具，什么都没有发生。现在直接调用工具，不要先说话。用户说过：${said.slice(-4).map((one) => `“${one}”`).join('')}`;
          continue;
        }
        if (!calls.length && failed && !retried) {
          retried = true;
          next = `刚才的搜索出错了，用户什么都没看到。不要问用户，按错误提示改好参数，再调用一次 search_hotels：“${question}”`;
          continue;
        }
        if (!calls.length) {
          const answer = plain(text);
          if (/已经?(过去|过了|过期)|过去的日期/.test(answer) && !looked && !corrected) {
            corrected = true;
            next = `日期没有过去，用户说的是今天之后最近的那一天。${calendarOf(today().slice(0, 10))}。不要再说日期已过，直接调用工具继续：“${question}”`;
            continue;
          }
          const given = new Set([...results, ...said].flatMap(amounts));
          const wrong = amounts(answer).filter((n) => !given.has(n));
          if (wrong.length && !corrected) {
            corrected = true;
            next = `你的回答里这些金额不在工具结果里：${wrong.join('、')}。只用工具结果里的金额，重新回答用户：“${question}”`;
            continue;
          }
          turns.push(`用户说：${question}\n你答：${answer}`);
          return { text: answer || '没有听懂，请换个说法。', ...(fresh.length && { hotels: hotelsOf(fresh), note: weighing(hotelsOf(fresh)) }), ...(wrong.length && { warning: `注意：${wrong.join('、')} 核对不上，以确认页的价格为准` }) };
        }
        const texts = [];
        const before = fresh.length;
        looked = true;
        for (const { name, input: asked } of calls) {
          const done = await use(session.tools.find((tool) => tool.name === name), name, asked, ui);
          if (!ui.alive()) return leave();
          if (done.order) {
            carry.push(`${done.text}。应用已把结果显示给用户。`);
            turns.push(`用户说：${question}\n结果：${done.text}`);
            return done;
          }
          if (done.declined) {
            carry.push(done.text);
            turns.push(`用户说：${question}\n结果：用户没有确认，没有执行`);
            return { text: '好的，没有执行。' };
          }
          texts.push(`工具 ${name} 的结果：\n${done.text}`);
        }
        const gave = fresh.slice(before);
        const esims = gave.filter(({ isHotel }) => !isHotel);
        const hotels = hotelsOf(gave);
        if (undated?.length) {
          picking = true;
          see(undated.map(({ hotelId }) => hotelId));
          carry.push(...texts, '应用已把这些酒店列给用户选，还没有日期和价格。等用户说下一步。');
          turns.push(`用户说：${question}\n结果：列出了 ${undated.map(({ name }) => name).slice(0, 10).join('、')}`);
          return { hotels: undated };
        }
        const count = new Set(gave.map(({ hotelId }) => hotelId).filter(Boolean)).size;
        const picked = picking && count === 1;
        if (count) picking = false;
        if (picked) {
          carry.push(...texts, '应用已把房型列给用户选。等用户说下一步。');
          turns.push(`用户说：${question}\n结果：列出了 ${gave[0].hotel} 的房型`);
          const [hotel] = lowest(gave);
          // Of several stays priced at once, the rooms are of one.
          fresh = gave.filter(({ brief }) => brief === hotel.brief);
          return { hotel, note: weighing([hotel]), rooms: await allRooms(hotel, texts.join('\n')) };
        }
        const budget = budgetOf(trip());
        const fitting = !budget || hotels.some((hotel) => fits(hotel, budget));
        if (esims.length || (count > 1 && (fitting || widened))) {
          carry.push(...texts, '应用已把上面的结果列给用户选。等用户说下一步。');
          turns.push(`用户说：${question}\n结果：列出了 ${(esims.length ? esims : hotels).map(({ name }) => name).slice(0, 10).join('、')}`);
          return esims.length ? { esims } : { hotels, budget, fitting, note: weighing(hotels) };
        }
        if (count > 1) {
          widened = true;
          texts.push(`这些都不符合用户要的${budgetText(budget)}。换别的酒店再查一次。`);
        }
        next = `${texts.join('\n\n')}\n\n请继续：需要就再调用工具，够了就回答用户：“${question}”`;
      }
      throw { code: 'too_long' };
    } catch (error) {
      // The session may be left between a question and its answer.
      leave();
      if (mine === asking && !context) said.pop();
      throw error;
    }
  });

  const fits = ({ each, currency }, budget) =>
    currency !== budget.currency || (budget.about ? Math.abs(each - budget.amount) <= budget.amount * NEAR : each <= budget.amount && each >= (budget.min ?? 0));

  /** The hotels of `list`, each at its lowest price, with `others`: its lowest
   *  for the same party on other days. */
  function lowest(list) {
    const hotels = new Map();
    const stays = new Map();
    for (const { isHotel, hotelId, hotel, brief, amount, each, per, nights, currency, flags, query } of list) {
      if (isHotel && hotelId) {
        const key = `${hotelId} ${brief}`;
        if (!stays.has(key) || each < stays.get(key).each) stays.set(key, { hotelId, brief, amount, each, nights, query });
      }
      const known = hotels.get(hotelId);
      if (isHotel && hotelId && (!known || each < known.each)) hotels.set(hotelId, { hotelId, name: hotel, brief, amount, each, per, nights, currency, flags, query });
    }
    const party = ({ query }) => JSON.stringify(query?.stay?.rooms);
    return [...hotels.values()].map((hotel) => {
      const others = [...stays.values()].filter((one) => one.hotelId === hotel.hotelId && one.brief !== hotel.brief && party(one) === party(hotel)).sort((a, b) => a.each - b.each);
      return { ...hotel, ...(others.length && { others }) };
    });
  }

  /** Which of the stays weighed is cheaper for `hotels`, and which have no
   *  price. Null when none were weighed. */
  function weighing(hotels) {
    const days = [...hotels, ...hotels.flatMap(({ others = [] }) => others)].map(({ brief }) => brief?.split('，')[0]).filter(Boolean);
    const asked = (weighed ?? []).map(({ checkIn, checkOut }) => `${shortDay(checkIn)}到${shortDay(checkOut)}`);
    const all = [...new Set([...days, ...asked])];
    if (!weighed && !hotels.some(({ others }) => others)) return null;
    // By the first day alone where that tells them apart.
    const short = (one) => (all.filter((other) => other.split('到')[0] === one.split('到')[0]).length > 1 ? one : one.split('到')[0]);
    const wins = new Map();
    let even = 0;
    for (const { brief, each, others: [next] = [] } of hotels) {
      if (!next) continue;
      if (next.each - each < 0.01) even++;
      else wins.set(brief.split('，')[0], (wins.get(brief.split('，')[0]) ?? 0) + 1);
    }
    const said = [...wins].sort((a, b) => b[1] - a[1]);
    const priced = new Set(fresh.map(({ brief }) => brief?.split('，')[0]));
    const without = (weighed ?? []).filter((_, i) => !priced.has(asked[i]));
    const lines = [
      said.length === 1 && !even ? `${short(said[0][0])}${all.length > 2 ? '最' : `比${short(all.find((one) => one !== said[0][0]))}`}便宜` : [...said.map(([one, n]) => `${n} 家${short(one)}便宜`), ...(even ? [`${even} 家一样价`] : [])].join('，'),
      ...without.map((stay) => `${short(asked[weighed.indexOf(stay)])}${unpricedStays.some((other) => sameDays(stay, other)) ? '的价格没有读到' : '没有可订的'}`),
      weighed?.length === 1 && !said.length && !even && `只查了${short(asked[0])}`,
    ].filter(Boolean);
    return lines.join('，') || null;
  }

  /** Those of `lowest` in the user's price, best first; all when none is. */
  function hotelsOf(list) {
    const all = lowest(list);
    const budget = budgetOf(trip());
    if (!budget) return all;
    const good = all.filter((hotel) => fits(hotel, budget));
    const chosen = good.length ? good : all;
    return budget.about ? chosen.sort((a, b) => Math.abs(a.each - budget.amount) - Math.abs(b.each - budget.amount)) : chosen;
  }

  /** The rooms of a hotel the user picked. No model in it. */
  const rooms = (hotel) => alone(async () => {
    fresh = [];
    const answer = await read('get_hotel_offers', { ...hotel.query, hotelIds: [hotel.hotelId], locale: 'zh' });
    if (unread(answer)) throw thrown(answer);
    carry.push(`用户点开了一家酒店，应用列出了它的房型：\n${answer.text}`);
    return allRooms(hotel, answer.text);
  });

  /** The rooms of a hotel whose offers `text` has. It names every room type,
   *  but not each one's offers when there are many: those are asked for. */
  async function allRooms({ hotelId, query }, text) {
    const own = () => fresh.filter((offer) => offer.hotelId === hotelId);
    const had = new Set(own().map(({ roomTypeId }) => roomTypeId));
    const left = [...text.matchAll(/^- Room type (rmt_\w+)/gm)].map(([, id]) => id).filter((id) => !had.has(id));
    for (let at = 0; at < left.length; at += TYPES) {
      const answer = await read('get_hotel_offers', { ...query, hotelIds: [hotelId], roomTypeIds: left.slice(at, at + TYPES), limitPerHotel: OFFERS, locale: 'zh' })
        .catch((error) => {
          if (error.code === 'left') throw error;
          return { isError: true };
        });
      // Those already read can be booked all the same.
      if (answer.isError) break;
      carry.push(`这家酒店的其他房型：\n${answer.text}`);
    }
    return roomsOf(own());
  }

  /** `list` by room type, cheapest first, each with its ways to be booked:
   *  { room, ways }. Types of one name get what differs between them after it. */
  function roomsOf(list) {
    const kinds = new Map();
    for (const offer of [...list].sort((a, b) => a.each - b.each)) {
      const type = offer.roomTypeId ?? offer.room;
      const ways = kinds.get(type) ?? kinds.set(type, []).get(type);
      // Of two on the same terms the cheaper is enough.
      if (!ways.some(({ terms }) => terms === offer.terms)) ways.push(offer);
    }
    const types = [...kinds.values()];
    return types.map((ways) => {
      const [{ room, facts }] = ways;
      const namesakes = types.filter(([one]) => one.room === room);
      return { room: [room, ...facts.filter((fact) => !namesakes.every(([one]) => one.facts.includes(fact)))].join(' '), ways };
    });
  }

  /** The search as the user meant it: the model asks for the cheapest unasked,
   *  and for a year gone by. Where the user said nothing the server decides. */
  function meant(name, input) {
    const next = { ...input };
    if (next.stay) next.stay = ahead(next.stay, today().slice(0, 10), trip());
    // The model often prices two or three of the hotels it found.
    if (name === 'get_hotel_offers' && next.hotelIds?.length > 1 && next.hotelIds.every((id) => searched.includes(id)))
      next.hotelIds = [...new Set([...next.hotelIds, ...searched])].slice(0, Math.max(PRICED, next.hotelIds.length));
    if (name === 'get_hotel_offers' && next.hotelIds?.length === 1) delete next.limitPerHotel;
    const words = trip().join('\n');
    if ((next.sort === 'price_asc' && !/便宜|最低|省钱|低到高/.test(words)) || (next.sort === 'price_desc' && !/最贵|贵一点|豪华|高到低/.test(words))) delete next.sort;
    const budget = budgetOf(trip());
    if (!budget || !next.stay || next.cursor) return next;
    if (name === 'get_hotel_offers') return { ...next, currency: budget.currency };
    if (name !== 'search_hotels') return next;
    const limit = (amount) => ({ amount: String(amount), currency: budget.currency });
    const min = budget.about ? Math.floor(budget.amount * (1 - NEAR)) : budget.min;
    next.currency = budget.currency;
    next.filters = { ...next.filters, price: { maxPerRoomNight: limit(budget.about ? Math.ceil(budget.amount * ABOVE) : budget.amount), ...(min && { minPerRoomNight: limit(min) }) } };
    return next;
  }

  /** Takes a page of the search. */
  function found(text) {
    searched = [...new Set(text.match(/htl_\w+/g) ?? [])];
    cursor = /cursor: "([^"]+)"/.exec(text)?.[1] ?? null;
  }

  const pricing = (hotelIds, { stay, currency, filters } = search) => ({ hotelIds: hotelIds.slice(0, PRICED), stay, limitPerHotel: 1, ...(currency && { currency }), ...(filters && { filters }) });

  /** More hotels of the last search, as `ask` answers them: those not seen of
   *  its page, then of the next, priced as the list they follow was (its
   *  hotels' `query`), or without prices as it was. No model in it. Null when
   *  there are none. */
  const more = (query) => alone(async () => {
    const budget = budgetOf(trip());
    for (let page = 0; page < PAGES; page++) {
      let left = query ? unseen(searched, query.stay) : [];
      if (!left.length) {
        if (!cursor) return null;
        const answer = await read('search_hotels', { cursor });
        if (answer.isError) throw thrown(answer);
        const before = searched;
        found(answer.text);
        if (!query) {
          const fresher = unseen(searched);
          const hotels = readHotels(answer.text).filter(({ hotelId }) => fresher.includes(hotelId));
          see(fresher);
          // Those before have no price yet either.
          searched = [...new Set([...before, ...searched])];
          carry.push(`应用又列出了这些酒店给用户选：\n${answer.text}`);
          return hotels.length ? { hotels } : null;
        }
        left = unseen(searched, query.stay);
        if (!left.length) continue;
      }
      const { hotelIds, ...same } = pricing(left, query);
      fresh = [];
      const answer = await read('get_hotel_offers', { hotelIds, ...same, locale: 'zh' });
      const hotels = hotelsOf(fresh);
      if (!hotels.length && missed(answer)) throw thrown(answer);
      see(hotelIds, query.stay);
      if (hotels.length && (!budget || hotels.some((hotel) => fits(hotel, budget)))) {
        carry.push(`应用又列出了这些酒店给用户选：\n${answer.text}`);
        return { hotels, budget };
      }
    }
    return null;
  });

  const trip = () => said.slice(tripFrom);

  const refuse = (text) => ({ text: `没有执行：${text}` });

  /** Runs one call of the model's, or says why not. */
  async function use(tool, name, asked, ui) {
    if (!tool) return refuse(`没有 ${name} 这个工具。`);
    if (asked === null || typeof asked !== 'object') return refuse('参数不是有效的 JSON 对象，请重新调用。');
    const { note, ...rest } = fitted(tool.inputSchema, asked);
    const properties = tool.inputSchema.properties ?? {};
    let input = { ...rest, ...(name === 'manage_account' && note && { note }), ...(properties.locale && { locale: 'zh' }) };
    // Several stays in one call are priced one by one.
    let listing = [];
    if (name === 'get_hotel_offers' && input.dates?.length) {
      listing = input.dates;
      input = byStay(input);
    }
    const heard = trip().join('\n');
    if (input.stay && !saysDay(heard)) {
      if (name !== 'search_hotels') return refuse('用户还没说入住日期，先问用户哪天入住、住几晚；没说过人数就一起问。');
      // Dates of the model's own: searched without, as the server allows.
      delete input.stay;
    }
    // A next page is of the same search, and takes nothing else.
    if (name === 'search_hotels' && input.cursor) for (const key of Object.keys(input)) if (!['cursor', 'limit'].includes(key)) delete input[key];
    if (name === 'search_hotels' && !input.stay && !input.cursor) {
      for (const key of ['pricing', 'currency']) delete input[key];
      if (/^price/.test(input.sort ?? '')) delete input.sort;
      if (input.filters) {
        const { price, ...filters } = input.filters;
        input.filters = filters;
        if (!Object.keys(filters).length) delete input.filters;
      }
    }
    if ((input.stay || (name === 'search_hotels' && saysDay(heard))) && !PARTY.test(heard)) return refuse('用户还没说这次几个人住。不要沿用上一次的人数，也不要默认 1 人，先问用户。');
    if (name === 'search_hotels' && NEARBY.test(heard) && !input.cursor && input.destination?.kind !== 'point' && !pointed) {
      pointed = true;
      return refuse('用户要的是某个地方附近的酒店。destination 用 kind 为 point，location 填那个地方的 WGS84 坐标（lat、lng），不要填 text，马上重新调用。');
    }
    const changes = CHANGES[name]?.(input) ?? !tool.annotations?.readOnlyHint;
    if (!changes) {
      ui.step(STEPS[name] ?? tool.title ?? name);
      const sent = meant(name, input);
      if (name === 'get_hotel_offers') {
        unpriced = null;
        settled = true;
      }
      if (name === 'get_hotel_offers' && weighed && pricedFor(sent.hotelIds, sent.stay))
        return { text: '这组日期的价格刚才已经一起查过了，看上面的结果。' };
      const answer = await read(name, sent);
      if (name === 'get_hotel_offers' && !answer.isError) {
        const { hotelIds, stay, currency, filters } = sent;
        see(hotelIds, stay);
        hotelIds.forEach((hotelId) => pricedNow.add(seenFor(hotelId, stay)));
        if (unread(answer)) unpricedStays.push(stay);
        if (listing.length > 1 || weighed || weighsDays(trip())) answer.text += await others(sent, listing, ui);
        // The next page is priced for the same stay, and held to what a list was.
        search = { stay, currency, filters: hotelIds.length > 1 ? filters : search.filters };
      }
      if (name === 'search_hotels') failed = answer.isError;
      if (name === 'search_hotels' && !answer.isError) {
        if (!sent.cursor) {
          search = { stay: sent.stay, currency: sent.currency };
          seen = new Set();
        }
        found(answer.text);
        if (!search.stay && !saysDay(heard)) undated = readHotels(answer.text);
        unpriced = search.stay && searched.length ? pricing(searched) : null;
      }
      return answer;
    }
    if (name === 'create_order') return createOrder(input, ui);
    if (name === 'cancel_order') return cancelOrder(input, ui);
    return change(tool, input, ui);
  }

  /** The offers of a call for the other stays the user weighs, as text. The
   *  model often asks for one of them, and the list would come up with it. */
  async function others(sent, listing, ui) {
    if (!weighed || listing.length > 1) {
      const found = listing.length > 1 ? listing : await listed(`用户说过的话：${JSON.stringify(trip())}\n今天是 ${today()}。${calendarOf(today().slice(0, 10))}\n用户在比较几组入住日期。写出用户说的每一组，只回答 JSON 数组，每组一项：{"checkIn":"yyyy-MM-dd","checkOut":"yyyy-MM-dd"}。只说了住几晚，就按晚数算退房日期。用户没说的日期不要加；没有比较，就只写一组。`).catch((error) => {
        if (error.code === 'left') throw error;
        return [];
      });
      const stays = found.map((one) => ahead({ checkIn: one?.checkIn, checkOut: one?.checkOut }, today().slice(0, 10), trip())).filter(({ checkIn, checkOut }) => DAY.test(checkIn ?? '') && DAY.test(checkOut ?? '') && checkIn < checkOut);
      weighed = [sent.stay, ...stays].filter((stay, i, all) => all.findIndex((other) => sameDays(stay, other)) === i).slice(0, STAYS).map(({ checkIn, checkOut }) => ({ checkIn, checkOut }));
    }
    if (!weighed.some((days) => sameDays(days, sent.stay))) weighed.push({ checkIn: sent.stay.checkIn, checkOut: sent.stay.checkOut });
    let text = '';
    for (const days of weighed) {
      const stay = { ...days, rooms: sent.stay.rooms };
      if (pricedFor(sent.hotelIds, stay)) continue;
      ui.step(`查${shortDay(days.checkIn)}入住的房价`);
      const answer = await read('get_hotel_offers', { ...sent, stay }).catch((error) => {
        if (error.code === 'left') throw error;
        return { isError: true, text: '' };
      });
      if (unread(answer)) unpricedStays.push(days);
      if (!answer.isError) see(sent.hotelIds, stay);
      sent.hotelIds.forEach((hotelId) => pricedNow.add(seenFor(hotelId, stay)));
      text += `\n\n${answer.text}`;
    }
    return text;
  }

  const keep = (answer, query) => {
    const text = readable(answer.text);
    results.push(text);
    fresh.push(...readOffers(text, offers).map((offer) => ({ ...offer, query })));
    return { text, isError: answer.isError, error: answer.error };
  };

  async function read(name, asked) {
    const input = name === 'get_hotel_offers' ? asTaken((await still(mcp.open())).tools, asked) : asked;
    // To price another hotel, or all rooms of this one, the same way.
    const { hotelIds, limitPerHotel, roomTypeIds, ...query } = asked;
    try {
      return keep(await still(mcp.call(name, input)), query);
    } catch (error) {
      if (!error.outcomeUnknown) throw error;
      // A read can be asked again.
      return keep(await still(mcp.call(name, input)), query);
    }
  }

  const declined = { declined: true, text: '用户没有确认，没有执行。用户再次要求之前，不要再次调用。' };

  // Changes

  /** Any change without a screen of its own, a new tool's too. */
  async function change(tool, input, ui) {
    const { name } = tool;
    const { locale, ...shown } = input;
    const lines = {
      manage_esim: async () => {
        const order = await still(api.call('get_order', { orderId: input.itemId, locale: 'zh' }));
        const item = order.items.find(({ itemId }) => itemId === input.itemId);
        return [item ? itemTitle(item) : order.reference, input.action === 'pause' ? '暂停流量：如果正用它上网，会马上断网；有效期照常计算' : '恢复流量'];
      },
      watch_price: async () => (input.stop ? ['关闭这个降价提醒'] : [offers.get(input.offerId)?.name ?? '这个报价', '降价时会发邮件给你']),
      request_price_match: async () => [
        offers.get(input.offerId)?.name ?? '这个报价', `对比网站：${input.site}`, ...(input.seenTotal ? [`你看到的价格：${money(input.seenTotal)}`] : []),
      ],
      manage_account: async () => [...(input.redeem ? [`兑换码：${[...input.redeem].join(' ')}`] : []), ...(input.note ? [`记下：${input.note}`, '你的其他助手也能看到'] : [])],
    }[name] ?? (async () => Object.entries(shown).map(([key, value]) => `${key}：${typeof value === 'object' ? JSON.stringify(value) : value}`));
    if (!(await ui.confirm({ title: `${STEPS[name] ?? tool.title ?? name}？`, lines: await lines(), yes: '确认', no: '不要' }))) return declined;
    ui.locked('正在处理');
    try {
      const done = keep(await mcp.call(name, input));
      // Once matched, the price known for the offer is no longer its price.
      if (/price_match/.test(name)) offers.delete(input.offerId);
      return done;
    } catch (error) {
      if (!error.outcomeUnknown) throw error;
      return { text: '网络断了，不知道有没有成功。先用查询类工具查一下现在的状态，再告诉用户。' };
    }
  }

  /** The model's answer to `question` as a list. */
  async function listed(question) {
    const answer = await still(model.once(question));
    try {
      const list = JSON.parse(answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  /** The guests the user named last, in the letters of a passport. */
  async function spelled() {
    const heard = said.join('\n');
    const names = await listed(`用户说过的话：${JSON.stringify(said)}\n找出用户最近一次说的酒店入住人，写出护照拼音。只回答 JSON 数组，每人一项：{"said":"照抄用户原话里的姓名","lastName":"姓的拼音","firstName":"名的拼音，连写"}。ü 写成 YU，例如吕写 LYU。用户没说过入住人就回答 []。`);
    return names
      .filter((one) => typeof one?.said === 'string' && one.said.trim().length > 1 && heard.includes(one.said.trim()) && LATIN.test(one.lastName ?? '') && LATIN.test(one.firstName ?? ''))
      .map(({ firstName, lastName }) => ({ firstName, lastName }));
  }

  /** Whether each guest is someone the user named, by the words they used. */
  async function unnamed(guests) {
    const heard = said.join('\n');
    const rest = guests.filter(({ firstName, lastName }) => {
      const spoken = heard.toLowerCase();
      if (spoken.includes(firstName.toLowerCase()) && spoken.includes(lastName.toLowerCase())) return false;
      const before = results.some((text) => text.includes(`"${firstName} ${lastName}"`));
      return !(before && /上次|之前|以前|同上|一样|还是/.test(heard));
    });
    if (!rest.length) return [];
    const found = await listed(`用户说过的话：${JSON.stringify(said)}\n下面每个拼音姓名，对应用户原话里的哪个姓名？照抄原话里的姓名，没有对应的填 null。只回答 JSON 数组，不要解释。\n姓名：${JSON.stringify(rest.map(({ firstName, lastName }) => `${lastName} ${firstName}`))}`);
    return rest.filter((_, i) => typeof found[i] !== 'string' || found[i].trim().length < 2 || !heard.includes(found[i].trim()));
  }

  async function createOrder(input, ui) {
    let items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) return refuse('没有要订的报价。');
    const chosen = items.map(({ offerId }) => offers.get(offerId));
    if (chosen.includes(undefined)) return refuse('这个报价的内容已经找不到，请重新用 get_hotel_offers 或 search_esims 查价，再用新的 offerId。');
    ui.step('核对订单');
    const guestsOf = () => items.flatMap(({ hotel }) => (hotel?.rooms ?? []).flatMap((room) => room.guests ?? []));
    const complete = chosen.every(({ isHotel, rooms: count }, i) => {
      const rooms = items[i].hotel?.rooms ?? [];
      return !isHotel || (rooms.length === count && rooms.every(({ guests: list }) => list?.length && list.every(({ firstName, lastName }) => LATIN.test(firstName ?? '') && LATIN.test(lastName ?? ''))));
    });
    // Fortrip refuses a name in Chinese, or one that lacks a part, after the
    // user has agreed to the order: they are put right before.
    let strangers = [];
    if (complete) strangers = await unnamed(guestsOf());
    else {
      const names = await spelled();
      if (!names.length) return refuse('还不知道入住人的姓名，问用户入住人叫什么，说中文姓名就行。');
      const most = Math.max(...chosen.map(({ rooms: count }) => count));
      if (names.length < most) return refuse(`一共 ${most} 间房，每间要有一位入住人，用户只说了 ${names.length} 位，问用户其他房间谁住。`);
      items = items.map((item, i) => (chosen[i].isHotel ? { ...item, hotel: { ...item.hotel, rooms: Array.from({ length: chosen[i].rooms }, (_, n) => ({ guests: [names[n]] })) } } : item));
    }
    const guests = guestsOf();
    me ??= await still(api.me());
    if (strangers.length) return refuse(`用户没说过入住人 ${strangers.map(({ firstName, lastName }) => `${lastName} ${firstName}`).join('、')}，先问用户入住人的姓名。`);
    const heard = said.join('\n');
    const contact = { ...input.contact };
    const contacts = results.flatMap((text) => text.split('\n').filter((line) => line.startsWith('Contact:')));
    // One saying at a time: the end of one and the start of the next are no number or address.
    const told = [...said, ...contacts];
    if (contact.phone) {
      if (!told.some((text) => saysPhone(text, contact.phone))) return refuse('这个电话不是用户说的，先问用户的联系电话。');
    } else if (chosen.some(({ isHotel }) => isHotel)) return refuse('酒店订单要有联系电话，先问用户。');
    if (contact.phone) contact.phone = dialled(contact.phone);
    // Another address than the account's only when the user gave it: whoever
    // reads the email can pay the order and see it.
    if (contact.email !== me.email && !(contact.email && told.some((text) => saysEmail(text, contact.email)))) {
      if (contact.email && hasEmail(heard)) return refuse(`邮箱 ${contact.email} 和用户说的对不上，请用户再说一遍${me.email ? `，或者用账号邮箱 ${me.email}` : ''}。`);
      contact.email = me.email;
    }
    if (!contact.email) return refuse('没有邮箱，付款链接发不出去，先问用户的邮箱。');
    contact.name ??= guests[0] ? `${guests[0].firstName} ${guests[0].lastName}` : me.name ?? contact.email;
    const { couponCode, ...rest } = input;
    const order = { ...rest, items, contact, ...(couponCode && { couponCode }) };
    const requests = items.map(({ hotel }) => hotel?.specialRequests).filter(Boolean);
    const agreed = await ui.confirm({
      title: '核对订单',
      lines: [
        ...chosen.flatMap(({ name, lines }, i) => [`${name}${items[i].quantity > 1 ? ` × ${items[i].quantity}` : ''}`, ...packed(lines.filter((line) => !line.startsWith('可得')))]),
        ...(chosen.length > 1 || items.some(({ quantity }) => quantity > 1) ? ['以上是单独下单的价格，优惠券和积分只算一次，总价以订单为准'] : []),
        ...guests.map(({ firstName, lastName }) => `入住人：姓 ${lastName.toUpperCase()}，名 ${firstName.toUpperCase()}（要与护照一致）`),
        ...requests.map((text) => `给酒店的要求：${text}（不保证满足）`),
        ...(input.couponCode ? [`优惠码：${input.couponCode}`] : []),
        ...(contact.phone ? [`联系电话：${contact.phone}`] : []),
        `下单不扣款，下单后付款链接马上发到 ${contact.email}`,
      ],
      say: `${chosen.length > 1 ? `共 ${chosen.length} 项，总价以订单为准` : items[0].quantity > 1 ? `${items[0].quantity} 份，每份 ${chosen[0].total}，总价以订单为准` : `总价 ${chosen[0].total}`}，请核对后按键确认。`,
      yes: '确认下单',
      no: '稍后再订',
      yesFirst: true,
    });
    if (!agreed) return declined;
    for (;;) {
      ui.locked('正在下单，请不要离开');
      let answer = null;
      try {
        answer = await mcp.call('create_order', order);
      } catch (error) {
        if (!error.outcomeUnknown) throw error;
      }
      if (answer && !unsure(answer)) {
        if (answer.isError) {
          console.log('[order]', answer.text.split('\n').slice(0, 2).join(' ').replace(/"[^"]*"/g, '"…"').slice(0, 200));
          return { ...keep(answer), text: `没有下单成功，也没有扣款。Fortrip 说：\n${readable(answer.text)}\n\n先告诉用户没有下单成功和原因。用户说过的信息不要再问。` };
        }
        const notes = madeNotes(answer.text);
        const made = { ...(await orderIn(answer.text)), notes };
        return { order: made, text: [`已创建订单 ${made.reference}（${made.orderId}），${statusText(made.status)}`, ...notes].join('。') };
      }
      const why = answer ? 'Fortrip 出了点问题' : '网络断了';
      // The same request again answers the order it made, never a second one.
      const again = await ui.confirm({ title: '还不知道有没有下单成功', lines: [`${why}。再试一次不会重复下单。`], yes: '再试一次', no: '不试了', yesFirst: true, safe: true });
      if (!again) return { text: `${why}，不知道有没有下单成功。用 list_orders 查一下，再告诉用户。` };
    }
  }

  /** The order a tool's text is about, read whole. */
  async function orderIn(text) {
    const orderId = /ord_\w+/.exec(text)?.[0];
    try {
      return await api.call('get_order', { orderId, locale: 'zh' });
    } catch {
      // It is made all the same: say what its text says.
      const status = statusIn(text);
      return {
        orderId, reference: /reference (\S+)/.exec(text)?.[1] ?? orderId, status,
        unread: status === 'awaiting_payment' ? '订单已创建，付款链接已发送到你的邮箱，稍等片刻就能收到，请打开邮箱查看并付款' : '订单已创建，详情暂时读不到，请稍后在“我的订单”里查看',
      };
    }
  }

  async function cancelOrder(input, ui) {
    ui.step('读取订单');
    // What is agreed to is what the order says now, not what the model says.
    const order = await still(api.call('get_order', { orderId: input.orderId, locale: 'zh' }));
    const some = Array.isArray(input.items) && input.items.length ? order.items.filter(({ itemId }) => input.items.includes(itemId)) : null;
    if (some && some.length !== input.items.length) return refuse('订单里没有要取消的这一项，请重新读取订单。');
    const parts = some ? some.map(({ cancel }) => cancel) : [order.cancel];
    const blocked = parts.find(({ blockedBy, penalty }) => blockedBy !== null || !penalty);
    if (blocked) return refuse(`${blockerText(blocked.blockedBy)}。告诉用户原因。`);
    const { currency } = parts[0].penalty;
    const sum = (key) => {
      const decimals = Math.max(...parts.map((part) => (part[key]?.amount.split('.')[1] ?? '').length));
      return { currency, amount: parts.reduce((n, part) => n + Number(part[key]?.amount ?? 0), 0).toFixed(decimals) };
    };
    const penalty = sum('penalty');
    const used = (some ?? [order]).reduce((n, { points }) => n + (points?.used ?? 0), 0);
    const back = parts.reduce((n, { returnsPoints }, i) => n + (returnsPoints ?? ((some ?? [order])[i].points && returnsPoints === undefined ? NaN : 0)), 0);
    // Points a cancellation doesn't give back are lost as money is.
    const lost = used - back;
    const elsewhere = some && order.items.some((item) => !some.includes(item) && item.discount && !ENDED.includes(item.status));
    const agreed = await ui.confirm({
      title: '确定取消吗？',
      lines: [
        ...(some ?? order.items).map(itemTitle),
        `订单号 ${order.reference}，${statusText(order.status)}`,
        order.status === 'awaiting_payment' ? '还没有付款，取消不收费' : `取消要扣 ${money(penalty)}，${order.payment?.status === 'authorized' ? `其余 ${money(sum('refund'))} 不会扣款` : `退回 ${money(sum('refund'))}`}`,
        ...(used ? [Number.isNaN(back) ? '能退回多少积分，现在还不知道' : lost > 0 ? `用掉的 ${used} 积分退回 ${back}，损失 ${lost}` : `用掉的 ${used} 积分全部退回`] : []),
        ...(parts.some(({ returnsCoupon }) => returnsCoupon) ? ['优惠券会退回'] : parts.some(({ returnsCoupon }) => returnsCoupon === false) && !elsewhere ? ['优惠券不退回'] : []),
      ],
      say: order.status === 'awaiting_payment' ? '取消不收费，确定取消吗？' : `取消要扣 ${money(penalty)}${lost > 0 ? `，损失 ${lost} 积分` : ''}，确定取消吗？`,
      yes: '确定取消',
      no: '不取消',
    });
    if (!agreed) return declined;
    ui.locked('正在取消，请不要离开');
    let answer = null;
    try {
      answer = await mcp.call('cancel_order', { orderId: order.orderId, expectedStatus: order.status, maximumPenalty: penalty, ...(some && { items: input.items }) });
    } catch (error) {
      if (!error.outcomeUnknown) throw error;
    }
    if (answer?.isError && !unsure(answer)) return keep(answer);
    // The order itself says whether it was cancelled.
    try {
      const now = await api.call('get_order', { orderId: order.orderId, locale: 'zh' });
      const over = ({ status }) => ENDED.includes(status);
      const asked = some ? now.items.filter(({ itemId }) => input.items.includes(itemId)) : now.items;
      if ((!answer || answer.isError) && !(!some && over(now)) && !asked.every(over)) {
        const note = '还没有取消成功，请稍后再试';
        return { order: { orderId: now.orderId, reference: now.reference, status: now.status, unread: note }, text: `订单 ${now.reference} ${note}，现在是：${statusText(now.status)}` };
      }
      return { order: now, text: `订单 ${now.reference} 现在是：${statusText(now.status)}` };
    } catch {
      const done = answer && !answer.isError;
      const note = done ? '取消已提交，详情暂时读不到，请稍后在“我的订单”里查看' : '还不知道有没有取消成功，请稍后在“我的订单”里查看';
      return { order: { orderId: order.orderId, reference: order.reference, status: done ? statusIn(answer.text) : undefined, unread: note }, text: `订单 ${order.reference}：${note}` };
    }
  }

  return { ask, more, rooms, forget };
}
