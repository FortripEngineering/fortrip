// What the user said, read without the model: the things it gets wrong.

const two = (n) => String(n).padStart(2, '0');
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const DIGIT = { 零: 0, 〇: 0, 幺: 1, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
const UNIT = { 十: 10, 百: 100, 千: 1000 };

/** 两百五 is 250, 一千二百 is 1200. */
function numberOf(text) {
  if (/^\d/.test(text)) return Number(text);
  let total = 0;
  let digit = 0;
  let unit = 1;
  for (const c of text) {
    if (c in UNIT) {
      unit = UNIT[c];
      total += (digit || 1) * unit;
      digit = 0;
    } else digit = DIGIT[c];
  }
  return total + digit * (digit && unit > 10 && !/零/.test(text) ? unit / 10 : 1);
}

const DATE = /\d+\s*[月号日]|[一二三四五六七八九十]+[月号日]|(?:周|星期|礼拜)[一二三四五六日天末]|[本下]周|今[天晚日]|明[天晚日]|后天|元旦|春节|除夕|五一(?!广场|路|大道|街)|国庆(?!路|街)|[清中端]\S?节|圣诞|月底|月初|下个?月|\d+[-/.]\d+/;
// Numbers that are no day: a metro line or a house number, a score, a price, a distance.
const NO_DAY = /评分\D{0,4}\d(?:\.\d)?|\d+(?:[-.]\d+)?\s*(?:分(?!钟)|星|公里|千米|米|折|元|块|G|个|人|位|天|晚)|(?:\d+|[一二三四五六七八九十]+)\s*号(?:线|楼|院|馆|门|店|桥|口|出口|航站楼|码头|公路|地铁|附近|旁|周边|周围)/gi;
/** Whether `text` says a day. */
export const saysDay = (text) => DATE.test(text.replace(NO_DAY, ' '));
/** Whether the user weighs days against each other: 14号或者21号, or 14号和21号哪天便宜.
 *  It may be so when they don't: which days is for the model to read. */
export function weighsDays(said) {
  const text = [...said].reverse().find(saysDay) ?? '';
  const days = (by) => text.split(by).filter(saysDay).length;
  return days(/或者?|还是/) > 1 || (/哪|比/.test(text) && days(/或者?|还是|和|跟|与|[、，,]/) > 1);
}
/** Who stays, as people say it: not the 人 of 人民币, nor the 家 of 几家酒店. */
export const PARTY = /[\d一二两三四五六七八]\s*(?:个(?!晚|月|星期|礼拜|小时|房|单|双|标)|位|名|人(?!民)|大|口)|^\s*[\d一二两三四五六七八]\s*[。.]?\s*$|大人|成人|独自|自己|就我|夫妻|老婆|老公|情侣|女朋友|男朋友|孩|儿子|女儿|爸|妈|父母|家人|全家|一家|朋友|同事|俩|仨/m;

const NUMBER = '(\\d+(?:\\.\\d+)?|[一二两三四五六七八九十百千零]+)';
const PRICE = new RegExp(`(总共|一共|总价)?\\s*(不超过|不要超过|低于|最多|控制在)?\\s*${NUMBER}\\s*(元|块钱?|人民币|美元|美金)?\\s*(?:钱)?\\s*(?:一晚上?|每晚|一夜|一天|每天)?\\s*(左右|上下|以内|以下|之内|内|以上)?`, 'g');

const RANGE = new RegExp(`(总共|一共|总价)?\\s*${NUMBER}\\s*(?:元|块钱?)?\\s*(?:到|至|-|~|—)\\s*${NUMBER}\\s*(元|块|人民币|美元|美金|左右|之间)`);

/** The price a night the user last asked for: { amount, currency, about, min }.
 *  "200元一晚" is about 200, "200元以内" at most 200, "200到300元" from `min`
 *  to 300. Null for none. */
export function budgetOf(said) {
  for (const text of [...said].reverse()) {
    const [, whole, low, high, unit] = RANGE.exec(text) ?? [];
    if (high && !whole && numberOf(high) >= 10) {
      const amount = numberOf(high);
      // 两到三百 is 200 to 300.
      const min = numberOf(low) < 10 && amount >= 100 ? numberOf(low) * 100 : numberOf(low);
      if (min < amount) return { amount, min, currency: /美/.test(unit) ? 'USD' : 'CNY', about: false };
    }
    const found = [...text.matchAll(PRICE)].filter(([, whole, below, , money, around]) => !whole && around !== '以上' && (money || ((below || around) && around !== '内')));
    const last = found[found.length - 1];
    if (!last) continue;
    const [, , below, number, money, around] = last;
    const amount = numberOf(number);
    if (amount < 10) continue;
    return { amount, currency: /美/.test(money ?? '') ? 'USD' : 'CNY', about: !below && !/以内|以下|之内|内/.test(around ?? '') };
  }
  return null;
}

export const budgetText = ({ amount, min, about, currency }) =>
  `每晚${about ? `约 ${amount}` : min ? ` ${min} 到 ${amount}` : `不超过 ${amount}`} ${currency === 'CNY' ? '元' : currency}`;

/** Which year a month is in, and the days by name: the model takes 1月20日
 *  for a day gone by, and 下周五 for another. `today`: yyyy-MM-dd. */
export function calendarOf(today) {
  const [year, month] = today.split('-').map(Number);
  const months = Array.from({ length: 12 }, (_, i) => `${i + 1}月=${i + 1 < month ? year + 1 : year}年`).join('，');
  const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
  const days = ['本周', '下周', '下下周'].flatMap((week, w) => [...'一二三四五六日'].map((name, d) => `${week}${name}=${addDays(monday, w * 7 + d)}`)).join('，');
  return `用户只说月和日时，指今天之后最近的那一天，不要说日期已过：${months}（本月已过的日子算明年）。${days}`;
}

/** `stay` in a year to come, unless the user named the year. */
export function ahead(stay, today, said) {
  if (!stay?.checkIn || stay.checkIn >= today || /\d{4}\s*[年-]/.test(said.join('\n'))) return stay;
  const later = (date, years) => `${Number(date.slice(0, 4)) + years}${date.slice(4)}`;
  let years = 1;
  while (later(stay.checkIn, years) < today) years++;
  return { ...stay, checkIn: later(stay.checkIn, years), checkOut: stay.checkOut && later(stay.checkOut, years) };
}

/** The digits of `text`, those said in Chinese too. */
const digitsOf = (text) => [...text].map((c) => DIGIT[c] ?? c).join('').replace(/\D/g, '');

/** A phone number as an order takes it: +86 before a mainland mobile. */
export const dialled = (phone) => (/^1[3-9]\d{9}$/.test(digitsOf(phone)) && !phone.trim().startsWith('+') ? `+86${digitsOf(phone)}` : phone);

/** Whether `text` has the whole of `phone`, with or without its country code. */
export function saysPhone(text, phone) {
  const number = digitsOf(phone);
  const mobile = /^(?:\+?86)?(1[3-9]\d{9})$/.exec(phone.replace(/[^\d+]/g, ''))?.[1];
  if (mobile) return digitsOf(text).includes(mobile);
  const told = [number.replace(/^0+/, ''), ...[1, 2, 3].map((code) => number.slice(code))].filter((one) => one.length >= 6);
  // A pause is heard as a comma: the number may be any parts next to each other.
  const runs = [...text].map((c) => DIGIT[c] ?? c).join('').match(/\d(?:[\s().,，、-]*\d)*/g) ?? [];
  return runs.some((run) => {
    const parts = run.split(/[,，、]/).map(digitsOf);
    return parts.some((_, i) => parts.slice(i).some((__, j) => told.includes(parts.slice(i, i + j + 1).join('').replace(/^0+/, ''))));
  });
}

/** `text` with an address as it is written: 艾特 is @, 点 a dot. */
const spelledOut = (text) => [...text.toLowerCase()].map((c) => DIGIT[c] ?? c).join('')
  .replace(/艾特|\bat\b/g, '@').replace(/下划线/g, '_').replace(/中划线|横杠|减号|杠/g, '-').replace(/小数点|点/g, '.').replace(/\s/g, '');
/** Whether `text` has the whole of `email`, not the end or the start of a longer one. */
export function saysEmail(text, email) {
  const said = spelledOut(text);
  const address = email.toLowerCase();
  for (let at = said.indexOf(address); at >= 0; at = said.indexOf(address, at + 1))
    if (!/[a-z0-9._%+-]$/.test(said.slice(0, at)) && !/^[._-]?[a-z0-9]/.test(said.slice(at + address.length))) return true;
  return false;
}
/** Whether `text` has an address at all. */
export const hasEmail = (text) => spelledOut(text).includes('@');

export const shortDay = (date) => `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;
/** An instant in Beijing: { date, time }. Reckoned from UTC, as AIUI's own
 *  local time can be decades off for a day to come. */
export function inBeijing(instant) {
  const d = new Date(new Date(instant).getTime() + 8 * 3_600_000);
  return { date: `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`, time: `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}` };
}
