// Words on the screen. What an order costs and holds is worded here, from
// Fortrip's own answer, never by the model.
import { inBeijing, shortDay } from './heard.js';

export const weekday = (date) => '日一二三四五六'[new Date(`${date}T00:00:00Z`).getUTCDay()];
export const money = ({ currency, amount }) => `${currency} ${amount}`;

/** An instant, by Beijing's clock. */
export function when(instant) {
  const { date, time } = inBeijing(instant);
  return `北京时间${shortDay(date)} ${time}`;
}

/** A tool's text as the model and the user may read it: times by Beijing's
 *  clock, and neither links nor a word on paying here, which is by email. */
export const readable = (text) => text
  .split('\n')
  .filter((line) => !/pay_order|^Payment link|^Manage: /.test(line))
  .join('\n')
  .replace(/ · photo https:\S+/g, '')
  .replace(/https:\/\/fortrip\.ai\/pay\/\S+/g, '（付款链接会发到邮箱）')
  .replace(/(\d{4}-\d\d-\d\d) (\d\d:\d\d) UTC/g, (_, date, time) => {
    const there = inBeijing(`${date}T${time}:00Z`);
    return `北京时间${there.date} ${there.time}`;
  });

/** Markdown the glasses don't draw. */
export const plain = (text) => text.replace(/\*\*|__|`|^#+\s*/gm, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();

/** Whether the model only says that it is about to look something up. */
export const promises = (text) =>
  !/[？?]/.test(text) && /正在|稍等|稍候|请等|马上|这就|(我来|我将|我会|让我|接下来|现在|开始)[^。，]{0,8}(查|搜|找|看|订|取消)|[为帮][您你][^。，]{0,6}(查|搜|找)/.test(text) && text.length < 120;

// Offers, out of a tool's text

/** The parts of a line, which " · " divides, but not inside a quoted name. */
const partsOf = (line) => (line.match(/(?:"(?:\\.|[^"\\])*"|[^"])+?(?= · |$)/g) ?? []).map((part) => part.replace(/^ · /, '').trim());
const unquoted = (text) => /"((?:\\.|[^"\\])*)"/.exec(text)?.[1].replace(/\\(.)/g, '$1');

const TERMS = [
  [/^room only/, () => '不含餐'],
  [/^breakfast for (\d+) guests? per room/, (m) => `含早餐，每间 ${m[1]} 人`],
  [/^breakfast/, () => '含早餐'],
  [/^meals not stated/, () => '餐食未注明'],
  [/^non-refundable/, () => '不可退款：取消不退钱'],
  [/^free cancellation until (.+?), then cancelling costs (.+)$/, (m) => `${m[1]}前免费取消，之后取消扣 ${m[2]}`],
  [/^free cancellation until (.+)$/, (m) => `${m[1]}前免费取消`],
  [/^partial penalty now: cancelling costs (.+)$/, (m) => `取消要扣 ${m[1]}`],
  [/^cancellation terms unknown/, () => '取消政策未知，可能不能免费取消'],
  [/^instant confirmation/, () => '付款后立即确认'],
  [/^confirmation on request, within (\d+) min/, (m) => `付款后 ${m[1]} 分钟内由酒店确认`],
  [/^confirmation/, () => '付款后等酒店确认'],
  [/^no fees at the property listed/, () => '没有列出到店费用'],
  [/^fees not in the total: (.+)$/, (m) => `到店另付：${m[1]}`],
  [/^earns (\d+) points?/, (m) => `可得 ${m[1]} 积分`],
  [/^install within (\d+) days/, (m) => `购买后 ${m[1]} 天内安装`],
  [/^no refund once paid/, () => '付款后不可退款'],
  [/^data left can't be shown/, () => '不能查看剩余流量'],
  [/^([\d.]+) GB a day, then no data until the next day$/, (m) => `每天 ${m[1]} GB，用完后当天不能上网`],
  [/^([\d.]+) GB a day, then ([\d.,]+ [kM]bps) until the next day$/, (m) => `每天 ${m[1]} GB，用完后当天降到 ${m[2]}`],
  [/^(\d+) days? from the first connection/, (m) => `首次联网后 ${m[1]} 天`],
  [/^(\d+) days? from (?:the )?installation/, (m) => `安装后 ${m[1]} 天`],
  [/^(\d+) more days?/, (m) => `增加 ${m[1]} 天`],
  [/^networks not stated/, () => '网络未注明'],
];
const term = (part) => {
  for (const [pattern, words] of TERMS) {
    const found = pattern.exec(part);
    if (found) return words(found);
  }
  return part;
};

const BEDS = { single: '单人床', twin: '单人床', double: '双人床', queen: '大床', king: '特大床', bunk: '上下铺', sofa: '沙发床' };
/** Beds in Chinese, as the catalogue has most in English: 1 queen bed + 1
 *  single bed. In its own words when any of it isn't known. */
function bedsText(text) {
  const beds = text.split(/ \+ /).map((one) => /^(\d+) (\w+) beds?$/i.exec(one.trim()));
  return beds.every((bed) => bed && BEDS[bed[2].toLowerCase()]) ? beds.map(([, n, kind]) => `${n} 张${BEDS[kind.toLowerCase()]}`).join('加 ') : text;
}

/** What the server says of a room besides its name: beds, size, how many
 *  sleep in it, its window. What isn't listed is left out. */
function factsOf(part) {
  const [, facts] = /^\d+ rooms?: (?:"(?:\\.|[^"\\])*"|[^,]*), (.+)$/.exec(part) ?? [];
  if (!facts) return [];
  const rest = facts.replace(/"(?:\\.|[^"\\])*"/, '');
  const most = /max (\d+) guests?/.exec(rest)?.[1];
  return [
    /^beds: "/.test(facts) && bedsText(unquoted(facts)),
    /[\d.–]+ m²/.exec(rest)?.[0],
    most && `最多住 ${most} 人`,
    { window: '有窗', 'no window': '无窗', 'window in some rooms': '部分房间有窗' }[/[^,]+$/.exec(rest)?.[0].trim()],
  ].filter(Boolean);
}

/** What the server says of eSIMs under its list, not on each offer. */
const esimRules = (parts) => (parts.some((part) => /^\d+ more days?$/.test(part))
  ? ['加到流量卡上立即生效，不能取消，也不能退款']
  : [!parts.includes('no refund once paid') && '安装前可全额退款，装好或过了安装期限就不能退', '手机要支持 eSIM、没有锁运营商；只有流量，没有号码、电话和短信']);

/** What came off a price by itself, and by how much; '' for nothing. */
function savedText(price) {
  const [, word, name, off] = /(coupon|discount) ("(?:\\.|[^"\\])*") \(-([A-Z]{3} [\d.,]+)\)/.exec(price) ?? [];
  const [, used, worth] = /(\d[\d,]*) points? \(-([A-Z]{3} [\d.,]+)\)/.exec(price) ?? [];
  return [off && `${word === 'coupon' ? '优惠券' : '优惠'}“${unquoted(name)}”减 ${off}`, worth && `${used} 积分抵 ${worth}`].filter(Boolean).join('，');
}

/** Adds the offers in `text` to `offers`, each with what it is and costs, and
 *  answers those it added. One whose price can't be read is left out, so it
 *  can't be ordered either. */
export function readOffers(text, offers) {
  const added = [];
  let stay = {};
  let hotel = {};
  for (const line of text.split('\n')) {
    const dates = /^Live offers · (\d{4}-\d\d-\d\d) → (\d{4}-\d\d-\d\d) \((\d+) nights?\) · (.+)$/.exec(line);
    if (dates) {
      const party = partyText(dates[4]);
      stay = {
        full: `${dates[1]}（周${weekday(dates[1])}）入住，${dates[2].slice(5)}（周${weekday(dates[2])}）退房，${dates[3]} 晚，${party.replace(/^1 间房，/, '')}`,
        brief: `${shortDay(dates[1])}到${shortDay(dates[2])}，${dates[3]} 晚，${party.replace(/^1 间房，/, '')}`,
        nights: Number(dates[3]),
        roomNights: Number(dates[3]) * (Number(/^\d+/.exec(dates[4])?.[0]) || 1),
      };
      continue;
    }
    if (line.startsWith('Hotel: ')) hotel = { name: unquoted(line) ?? '', id: / · (htl_\w+)/.exec(line)?.[1] };
    const id = /^(?:\d+\.|-) Offer (off_\w+)/.exec(line)?.[1];
    if (!id) continue;
    const parts = partsOf(line);
    // An eSIM's price without a coupon is the amount alone.
    const price = /^([A-Z]{3} [\d.,]+)(?: total|$)/;
    const at = parts.findIndex((part) => price.test(part));
    if (at < 0) continue;
    const [, total] = price.exec(parts[at]);
    const before = /, ([A-Z]{3} [\d.,]+) before/.exec(parts[at])?.[1];
    const isHotel = /^\d+ rooms?:/.test(parts[1]);
    const room = isHotel ? (/^\d+ rooms?: "/.test(parts[1]) ? unquoted(parts[1]) : '房型未注明') : unquoted(parts[1]) ?? parts[1];
    const facts = isHotel ? factsOf(parts[1]) : [];
    const [currency, amount] = [total.slice(0, 3), Number(total.slice(4).replace(/,/g, ''))];
    const terms = parts.slice(at + 1);
    const until = /^free cancellation until \D*(\d{4}-\d\d-\d\d) (\d\d:\d\d)/.exec(terms.find((part) => part.startsWith('free cancellation')) ?? '');
    const each = isHotel ? amount / stay.roomNights : amount;
    const per = isHotel ? `${stay.roomNights > stay.nights ? '每间' : ''}${stay.nights > 1 ? '每晚' : ''}` : '';
    const beside = [per && `${per}约 ${currency} ${each.toFixed(2)}`, before && `优惠前 ${before}`].filter(Boolean).join('，');
    const offer = {
      id,
      isHotel,
      ...(isHotel && { hotelId: hotel.id, hotel: hotel.name, brief: stay.brief, roomTypeId: / · room type (rmt_\w+)/.exec(line)?.[1], facts }),
      room,
      rooms: Number(/^(\d+) rooms?:/.exec(parts[1])?.[1] ?? 0),
      name: isHotel ? `${hotel.name} · ${room}` : room,
      total,
      currency,
      amount,
      // What one room costs a night, or one eSIM.
      each,
      ...(isHotel && { nights: stay.nights, per }),
      ...(until && { until: `${shortDay(until[1])}${until[2]}` }),
      // What sets it apart from another of its room: not its price, nor a
      // penalty of all of it, nor how soon it is confirmed.
      terms: terms.filter((part) => !/^earns|confirmation/.test(part)).map((part) => term(part).replace(total, '全款')).join(),
      flags: terms.map((part) => (/^breakfast/.test(part) ? '含早' : /^free cancellation/.test(part) ? '可免费取消' : /^non-refundable/.test(part) ? '不可退' : '')).filter(Boolean),
      lines: [
        ...(isHotel ? [stay.full, facts.join('，')] : [parts.slice(2, at).map(term).join('，')]),
        `总价 ${total}${beside && `（${beside}）`}`,
        savedText(parts[at]),
        ...terms.map(term),
        ...(isHotel ? [] : esimRules(parts)),
      ].filter(Boolean),
    };
    offers.set(id, offer);
    added.push(offer);
  }
  return added;
}

/** The hotels a search found, for a list before there are dates and prices. */
export const readHotels = (text) => text.split('\n').filter((line) => /^\d+\. Hotel: /.test(line)).map((line) => ({
  hotelId: /htl_\w+/.exec(line)?.[0],
  name: unquoted(line) ?? '',
  stars: / · ([\d.]+)★/.exec(line)?.[1],
})).filter(({ hotelId, name }) => hotelId && name);

const round = (currency, n) => (currency === 'CNY' ? String(Math.round(n)) : n.toFixed(2));
const rounded = (currency, n) => (currency === 'CNY' ? `${round(currency, n)}元` : `${currency} ${round(currency, n)}`);
/** 198元, for a list: the cents are on the next pages. A price is of the whole
 *  stay and every room, as the server gives it: 1400元（每晚200）. */
export const about = ({ currency, amount, each, per }, from = '') => `${rounded(currency, amount)}${from}${per ? `（${per}${round(currency, each)}）` : ''}`;
/** What `offer` costs for another of the stays it was priced for, beside what it does for this one. */
export function versus({ currency, amount, each, nights }, other) {
  const whole = nights === other.nights;
  const more = whole ? other.amount - amount : other.each - each;
  const by = rounded(currency, Math.abs(more));
  return /^\D*0(?:\.00)?\D*$/.test(by) ? '一样价' : `${more > 0 ? '贵' : '便宜'} ${whole ? '' : '每晚'}${by}`;
}
/** The same to be read out. */
export const aboutSaid = ({ currency, amount, each, per, nights }) => (per ? `${nights} 晚共 ${rounded(currency, amount)}，${per}约 ${rounded(currency, each)}` : `每晚 ${rounded(currency, amount)}`);

const partyText = (party) => party
  .replace(/(\d+) rooms?/, '$1 间房').replace(/(\d+) adults?/g, '$1 成人').replace(/(\d+) (?:children|child)/g, '$1 儿童')
  .replace(/\(ages? ([^)]+)\)/g, '（$1 岁）').replace(/ and /g, '、').replace(/: /g, '，').replace(/, each/g, '，每间');

/** Every amount of money in `text`, as numbers. */
export const amounts = (text) => [...text.matchAll(/(?:[A-Z]{3}|[¥￥$€£])\s?(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s?(?:元|块|美元|美金|日元|欧元|英镑|港币)/g)]
  .map((m) => Number((m[1] ?? m[2]).replace(/,/g, '')));

// Orders

const STATUSES = {
  awaiting_payment: '待付款', expired: '已过期，未扣款', closed: '已关闭，未扣款', confirming: '等待确认', confirmed: '已确认', failed: '预订失败',
  cancelling: '正在取消', cancelled: '已取消', needs_attention: '需人工处理', partial: '部分完成',
};
/** The status in the first line of an order's text; undefined for one not known here. */
export const statusIn = (text) => {
  const words = / · reference \S+ · ([^·\n]+)/.exec(text)?.[1] ?? '';
  return Object.keys(STATUSES).find((status) => words.startsWith(status.replace(/_/g, ' ')));
};
export const statusText = (status) => STATUSES[status] ?? '状态未知';

const BLOCKERS = {
  payment_in_progress: '付款处理中，暂时不能取消', order_status: '现在的状态不能取消', service_started: '已经开始，不能取消', service_ended: '已经结束，不能取消',
  cancellation_not_allowed: '条款不允许取消', cancellation_refused: '酒店拒绝了取消', terms_unknown: '取消条款不明，要联系客服', support_only: '要由 Fortrip 客服取消',
};
export const blockerText = (blocker) => BLOCKERS[blocker] ?? BLOCKERS.order_status;

export const itemTitle = ({ display }) => [display.title, display.subtitle, display.startsAt].filter(Boolean).join(' · ');

const REFUSALS = [
  [/no code like this/, '没有这个码'], [/has passed/, '已过期'], [/no longer offered/, '已停用'], [/as many times/, '已被领完'], [/redeemed this code before/, '你已经用过'],
  [/another unpaid order/, '被你另一笔待付款订单占用'], [/minimum spend/, '没到最低消费，券留在你的账号里'], [/covers none/, '不适用于这个订单，券留在你的账号里'], [/first order/, '只限首次下单'],
];
/** What only the answer that made an order says, to be told before it is paid. */
export function madeNotes(text) {
  const [, by, offered] = /^That is ([A-Z]{3} [\d.,]+) more than the ([A-Z]{3} [\d.,]+) this order would/m.exec(text) ?? [];
  const [, code, why] = /^Coupon code ("(?:\\.|[^"\\])*") not applied: (.+)$/m.exec(text) ?? [];
  const reason = REFUSALS.find(([pattern]) => pattern.test(why))?.[1];
  return [
    by && `总价比刚才看到的 ${offered} 多 ${by}，因为优惠券或积分被另一笔订单占用`,
    code && `优惠码 ${unquoted(code)} 没有用上${reason ? `：${reason}` : ''}`,
  ].filter(Boolean);
}

export function orderLines({ reference, items, total, contact, coupon, points, payment, status }) {
  return [
    ...items.map(itemTitle),
    ...items.flatMap(({ hotel }) => (hotel?.rooms ?? []).flatMap(({ guests }) => (guests ?? []).map(({ firstName, lastName }) => `入住人 ${lastName} ${firstName}`))),
    ...items.filter(({ hotel }) => hotel?.confirmationNumber).map(({ hotel }) => `酒店确认号 ${hotel.confirmationNumber}`),
    ...(coupon ? [`优惠券“${coupon.name}”减 ${money(coupon.discount)}`] : []),
    ...(points ? [`用 ${points.used} 积分抵 ${money(points.off)}`] : []),
    `总价 ${money(total)}，订单号 ${reference}`,
    ...(status === 'awaiting_payment'
      ? [
        `付款链接已发送到 ${contact.email}`,
        '稍等片刻就能收到，请打开邮箱查看并付款',
        ...(payment.expiresAt ? [`请在 ${when(payment.expiresAt)} 前付款`] : []),
      ]
      : []),
  ];
}

// Errors

const ERRORS = {
  unreachable: '连不上 Fortrip，请检查网络。',
  unauthenticated: '登录已失效，请重新登录。',
  access_denied: '登录被拒绝。',
  invalid_client: '登录客户端不可用，请联系 Fortrip。',
  service_unavailable: '服务暂时不可用，请稍后再试。',
  unread: '房价没有读到，不代表没有房，请稍后再试。',
  client_outdated: '应用版本太旧，请更新后再用。',
  no_speech: '没听清，请再说一次。',
  no_model: '大模型暂时不可用，请稍后再试。',
  too_long: '查了很久还没有结果，请换个说法。',
  stuck: '助手没有去查，请重试，或换个说法。',
};
export const errorText = ({ code, retryAfter }) => (code === 'rate_limited'
  ? `操作太频繁，请${retryAfter ? ` ${Math.ceil(retryAfter / 60)} 分钟后` : '稍后'}再试。`
  : ERRORS[code] ?? '出了点问题，请稍后再试。');

// What fits on the screen.

const LINE = 20;
const ROW = 33;
let across = 31;
let height = 352;
/** The size the page has now. A size no glasses have, as a page may be told
 *  before it is laid out, is taken for 480 by 352. */
export function fitTo(width, tall) {
  across = Math.floor(((width >= 300 ? width : 480) - 32) / 14);
  height = tall >= 300 ? tall : 352;
}
export const heightOf = (line) => Math.max(1, Math.ceil([...line].reduce((n, c) => n + (c.charCodeAt(0) < 256 ? 0.55 : 1), 0) / across));
/** What the title and the edges leave. */
const room = () => height - 68;

/** Which of `labels` are on the screen below `lines`, with `index` among
 *  them: all of them whenever they fit. */
export function rowsOn(lines, labels, index) {
  const tall = (label) => ROW - LINE + LINE * heightOf(`${label}　　`);
  const left = room() - LINE * lines.reduce((n, one) => n + heightOf(one), 0);
  const all = labels.reduce((n, label) => n + tall(label), 0);
  if (all <= left) return { first: 0, count: labels.length };
  // The line that says how many more there are.
  let free = left - LINE - tall(labels[index]);
  let first = index;
  let last = index;
  for (let grew = true; grew;) {
    grew = false;
    if (last + 1 < labels.length && tall(labels[last + 1]) <= free) {
      free -= tall(labels[++last]);
      grew = true;
    }
    if (first > 0 && tall(labels[first - 1]) <= free) {
      free -= tall(labels[--first]);
      grew = true;
    }
  }
  return { first, count: last - first + 1 };
}

/** `lines` with the short ones put together on one. */
export function packed(lines) {
  const out = [];
  for (const line of lines) {
    const both = `${out[out.length - 1]}；${line}`;
    if (out.length && heightOf(both) === 1) out[out.length - 1] = both;
    else out.push(line);
  }
  return out;
}

/** `label` on one line. */
export function oneLine(label) {
  const chars = [...label];
  while (heightOf(`${chars.join('')}　　`) > 1) chars.pop();
  return chars.length < [...label].length ? `${chars.slice(0, -1).join('')}…` : label;
}

/** `lines` in screenfuls, a long one cut where it has to be: one whenever they
 *  fit above `items` choices. More than one has `turning` more of them. */
export function screenfuls(lines, items = 2, turning = 2) {
  const fits = (count) => Math.max(4, Math.floor((room() - ROW * count) / LINE));
  const whole = lines.flatMap((line) => line.split('\n')).filter((line) => line.trim()).reduce((n, line) => n + heightOf(line), 0);
  const tallest = fits(whole <= fits(items) ? items : items + turning);
  const most = across * (tallest - 1);
  const pages = [[]];
  let used = 0;
  for (const long of lines.flatMap((line) => line.split('\n')).filter((line) => line.trim()))
    for (let rest = [...long]; rest.length; rest = rest.slice(most)) {
      const part = rest.slice(0, most).join('');
      if (used + heightOf(part) > tallest) {
        pages.push([]);
        used = 0;
      }
      pages[pages.length - 1].push(part);
      used += heightOf(part);
    }
  return pages;
}
