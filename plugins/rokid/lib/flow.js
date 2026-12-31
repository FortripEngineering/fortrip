// The screens: signing in, talking, and what has to be confirmed with a key.
// What Fortrip can do is not here: the model has the MCP server's tools
// (agent.js). A screen is { title, lines, items }; keys come back as `move`,
// `choose` and `back`.
import { budgetText } from './heard.js';
import { about, aboutSaid, errorText, oneLine, orderLines, plain, screenfuls, statusText } from './text.js';

const FOLLOW_MS = 15_000;
// Hotels on one screen, with room for the choices below them.
const SHOWN = 5;
const ROOMS = 6;
const WHOLE = '没算优惠券和积分，点开酒店看实价';
const SETTLING = ['awaiting_payment', 'confirming', 'cancelling'];

export function createFlow({ api, agent, open, listen, hush, say, render, wait }) {
  let screen = { title: 'Fortrip', lines: [], items: [], index: 0 };
  // Work begun for a screen the user has left must not change what they see.
  let turn = 0;
  let busy = null;

  function draw() {
    const { title, lines, items, index } = screen;
    render({ title, lines, items, index, busy: busy?.text ?? null, steps: busy?.steps ?? [] });
  }
  const item = (label, run) => ({ label, run });

  function show(next) {
    turn++;
    busy = null;
    hush();
    screen = { lines: [], items: [], index: 0, leave: home, ...next };
    draw();
    if (next.say) say(next.say);
    next.onShow?.();
  }

  /** `lines` of any length, a screenful at a time. */
  function pages({ title, lines, items, say: words, onShow, leave }, at = 0) {
    const all = screenfuls(lines, items.length);
    show({
      title: all.length > 1 ? `${title}（${at + 1}/${all.length}）` : title,
      lines: all[at],
      ...(leave && { leave }),
      items: [
        ...(at + 1 < all.length ? [item('下一页', () => pages({ title, lines, items, onShow, leave }, at + 1))] : []),
        ...(at ? [item('上一页', () => pages({ title, lines, items, onShow, leave }, at - 1))] : []),
        ...items,
      ],
      say: words,
      onShow,
    });
  }

  function working(text) {
    busy = { text, steps: busy?.steps ?? [], locked: false };
    draw();
  }

  function failed(error, retry, leave) {
    // An error without a code is a bug of ours; its text holds no user data.
    if (!error.code) console.error(error.stack ?? String(error));
    const text = errorText(error);
    show({
      title: '没有完成',
      lines: [text],
      say: text,
      items: error.code === 'unauthenticated' ? [item('重新登录', login)] : [item('重试', retry), leave ? item('返回', leave) : item('回到首页', home)],
      ...(leave && { leave }),
    });
  }

  // Sign-in

  async function login() {
    const mine = ++turn;
    agent.forget();
    working('正在获取验证码');
    let started;
    try {
      started = await api.startLogin();
    } catch (error) {
      return mine === turn && failed(error, login);
    }
    if (mine !== turn) return;
    show({
      title: `验证码 ${started.userCode}`,
      lines: [`1. 在手机或电脑浏览器打开 ${started.url}`, '2. 登录 Fortrip，输入上面的验证码', '3. 批准后，这里会自动登录', '只需登录一次，以后打开就能用'],
      say: `请在浏览器打开 ${started.url}，输入验证码：${[...started.userCode].filter((c) => c !== '-').join('，')}。`,
      items: [item('换一个验证码', login)],
      leave: null,
      onShow: () => pollLogin(started),
    });
  }

  async function pollLogin(started) {
    const mine = turn;
    let { interval } = started;
    while (mine === turn) {
      await wait(interval * 1000);
      if (mine !== turn) return;
      try {
        const answer = await api.pollLogin(started);
        if (answer === 'slow_down') interval += 5;
        if (answer === 'done' && mine === turn) return home();
      } catch (error) {
        // A dropped connection is no answer: ask again.
        if (error.outcomeUnknown) continue;
        if (mine !== turn) return;
        // The code ran out while nobody used it: show a new one.
        if (['expired_token', 'invalid_grant'].includes(error.code)) return login();
        return failed(error, login);
      }
    }
  }

  // Talking

  function home() {
    // Ready by the time the user has spoken.
    open().catch(() => {});
    show({
      title: 'Fortrip',
      items: [
        item('酒店预订', talk),
        item('我的订单', () => ask('我的订单有哪些？')),
        item('优惠券和积分', () => ask('我有哪些可用的优惠券和积分？')),
        item('退出登录', async () => {
          await api.logout().catch(() => {});
          login();
        }),
      ],
      leave: null,
    });
  }

  async function talk() {
    const mine = ++turn;
    busy = null;
    working('请说话');
    let text;
    try {
      text = (await listen())?.trim();
      if (!text) throw { code: 'no_speech' };
    } catch (error) {
      return mine === turn && failed(error, talk);
    }
    if (mine === turn) ask(text);
  }

  /** What the agent may do to the screen while it works on a question. */
  function handle(question, first = `你说：${question}`) {
    let mine = ++turn;
    busy = { text: '正在思考', steps: [first], locked: false };
    draw();
    const alive = () => mine === turn;
    const progress = (text, locked) => {
      if (!alive()) return;
      busy = { text, locked, steps: busy && text !== busy.text && busy.text !== '正在思考' ? [...busy.steps, `✓ ${busy.text}`] : busy?.steps ?? [first] };
      draw();
    };
    return {
      alive,
      step: (text) => progress(text, false),
      locked: (text) => progress(text, true),
      /** Resolves to true only by the key on `yes`, which `yesFirst` puts on
       *  top. The cursor begins on `no`, unless `safe`: yes can do no harm. */
      confirm: ({ title, lines, say: words, yes, no, yesFirst, safe }) => new Promise((resolve) => {
        // The user left while what is asked about was being read.
        if (!alive()) return resolve(false);
        const answer = (value) => () => {
          mine = ++turn;
          busy = { text: '正在思考', steps: [first], locked: false };
          draw();
          resolve(value);
        };
        const choices = [item(no, answer(false)), item(yes, answer(true))];
        const all = screenfuls(lines, 2, 0);
        const page = (at) => {
          const last = at + 1 === all.length;
          show({
            title: all.length > 1 ? `${title}（${at + 1}/${all.length}）` : title,
            lines: all[at],
            // Agreed to only after the last page has been seen.
            items: last ? (yesFirst ? [...choices].reverse() : choices) : [item('下一页', () => page(at + 1)), choices[0]],
            index: last && yesFirst && !safe ? 1 : 0,
            say: at ? undefined : words,
            leave: answer(false),
          });
          mine = turn;
        };
        page(0);
      }),
    };
  }

  async function ask(question, context) {
    const ui = handle(question);
    let done;
    try {
      done = await agent.ask(question, ui, context);
    } catch (error) {
      return ui.alive() && failed(error, () => ask(question, context));
    }
    if (!done || !ui.alive()) return;
    if (done.order) return orderPage(done.order);
    if (done.esims) return esimList(done.esims);
    if (done.rooms) return roomList(done.hotel, home, done.rooms);
    if (done.hotels && !done.text) return hotelList(done);
    const { hotels = [], stays = [] } = done;
    const answer = () => pages({
      title: '回答',
      lines: [done.text, ...(done.warning ? [done.warning] : [])],
      items: [
        ...(stays.length > 1 ? [item('选日期', () => dateList(stays, answer))] : hotels.length === 1 ? [item(`选${oneLine(hotels[0].name)}的房型`, () => roomList(hotels[0], answer))] : hotels.length > 1 ? [item('选酒店', () => hotelList({ hotels, whole: stays.length > 0 }))] : []),
        item('继续说', talk),
        item('回到首页', home),
      ],
    });
    answer();
    say(plain(done.text));
  }

  // Picking, without the model

  /** The dates that were compared. Their prices are before what comes off:
   *  the rooms of a hotel are priced again, for the date picked. */
  function dateList(stays, leave) {
    const again = () => dateList(stays, leave);
    show({
      title: '选日期',
      lines: [WHOLE],
      items: stays.map(({ hotels, ...rest }) => {
        const lowest = hotels.reduce((a, b) => (b.each < a.each ? b : a));
        const dates = lowest.brief.split('，')[0];
        return hotels.length === 1
          ? item(`${dates} ${about(lowest)}`, () => roomList(lowest, again))
          : item(`${dates} ${hotels.length} 家，${about(lowest, '起')}`, () => hotelList({ hotels, ...rest, whole: true, leave: again }, 0, false));
      }),
      leave,
    });
  }

  /** `whole`: at prices before what comes off. */
  function hotelList({ hotels, budget, fitting = true, whole, leave = home }, from = 0, spoken = true) {
    const list = { hotels, budget, fitting, whole, leave };
    const again = () => hotelList(list, from, false);
    const wanted = budget && budgetText(budget);
    const [best] = hotels;
    const dated = best.each !== undefined;
    // Hotels priced for different stays are each listed with what differs.
    const stayOf = ({ brief = '' }) => {
      const [dates, nights, ...party] = brief.split('，');
      return { dates, nights, party: party.join('，') };
    };
    const differs = (key) => hotels.some((hotel) => stayOf(hotel)[key] !== stayOf(best)[key]);
    const own = ['dates', 'party'].filter(differs);
    const label = (hotel) => {
      const text = `${dated ? about(hotel) : hotel.stars ? `${hotel.stars}星` : ''} ${hotel.name}`.trim();
      return own.length ? [...own.map((key) => stayOf(hotel)[key]), text].join(' ') : oneLine(text);
    };
    const pick = (hotel) => (dated ? roomList(hotel, again) : ask(
      `选${hotel.name}`,
      `用户选中了酒店 ${hotel.hotelId}（${hotel.name}）。要查它的实时价：还不知道入住日期、晚数或人数，就把缺的一次问全；都知道了就只用这个 hotelId 调用 get_hotel_offers。`,
    ));
    show({
      title: '选一家酒店',
      lines: [dated ? [own.includes('dates') ? `各家的日期${own.includes('party') ? '和人数' : ''}不同` : own.length ? `${stayOf(best).dates}，${stayOf(best).nights}，各家人数不同` : best.brief, wanted].filter(Boolean).join('，') : '还没有日期，选好后再查价格', ...(fitting ? [] : ['没有找到这个价位的，这些最接近']), ...(whole ? [WHOLE] : [])],
      say: spoken ? `${fitting ? '' : '没有找到这个价位的。'}找到 ${hotels.length} 家，${best.name}${dated ? `，${aboutSaid(best)}` : ''}。请选择一家。` : undefined,
      items: [
        ...hotels.slice(from, from + SHOWN).map((hotel) => item(label(hotel), () => pick(hotel))),
        from + SHOWN < hotels.length
          ? item('更多酒店', () => hotelList(list, from + SHOWN, false))
          : item('再找几家', () => moreHotels(again, best.query)),
        item('换个要求', talk),
      ],
      leave: from ? () => hotelList(list, from - SHOWN, false) : leave,
    });
  }

  /** `query`: what the hotels of the list were priced for. */
  async function moreHotels(leave, query) {
    const ui = handle('', '再找几家');
    ui.step('搜索酒店');
    let done;
    try {
      done = await agent.more(query);
    } catch (error) {
      return ui.alive() && failed(error, () => moreHotels(leave, query), leave);
    }
    if (!ui.alive()) return;
    if (done) return hotelList(done);
    show({ title: '没有更多了', lines: ['这个要求下没有找到别的酒店。'], say: '没有找到别的酒店。', items: [item('换个要求', talk), item('返回', leave)], leave });
  }

  /** `known`: its rooms, where they were just read. */
  async function roomList(hotel, leave, known) {
    const ui = handle('', hotel.name);
    let rooms = known;
    try {
      if (!rooms) {
        ui.step('查实时房价');
        rooms = await agent.rooms(hotel);
      }
    } catch (error) {
      return ui.alive() && failed(error, () => roomList(hotel, leave), leave);
    }
    if (!ui.alive()) return;
    const list = (from = 0) => {
      const again = () => list(from);
      const last = from + ROOMS >= rooms.length;
      show({
        title: oneLine(hotel.name),
        lines: rooms.length ? [`${hotel.brief}，总价`] : ['现在没有可订的房型，请换一家。'],
        items: [
          ...rooms.slice(from, from + ROOMS).map(({ room, ways }) => item(
            oneLine(ways.length > 1 ? `${about(ways[0], '起')} ${room}` : [about(ways[0]), room, ...ways[0].flags].join(' ')),
            () => (ways.length > 1 ? wayList(room, ways, hotel, again) : offerPage(ways[0], again)),
          )),
          ...(last ? [] : [item('更多房型', () => list(from + ROOMS))]),
          ...(rooms.length ? [] : [item('换一家', leave)]),
        ],
        leave: from ? () => list(from - ROOMS) : leave,
      });
    };
    list();
    say(rooms.length ? `有 ${rooms.length} 种房型，请选择。` : '现在没有可订的房型，请换一家。');
  }

  /** One room's meals and ways to cancel, each at its price. */
  function wayList(room, ways, hotel, leave, from = 0) {
    const again = () => wayList(room, ways, hotel, leave, from);
    show({
      title: oneLine(room),
      lines: [`${hotel.brief}，总价`],
      items: [
        ...ways.slice(from, from + ROOMS).map((way) => item(`${about(way)} ${way.flags.map((flag) => (way.until && flag === '可免费取消' ? `${way.until}前${flag}` : flag)).join('，') || '条件见下一页'}`, () => offerPage(way, again))),
        ...(from + ROOMS < ways.length ? [item('更多', () => wayList(room, ways, hotel, leave, from + ROOMS))] : []),
      ],
      leave: from ? () => wayList(room, ways, hotel, leave, from - ROOMS) : leave,
    });
  }

  const esimList = (esims) => {
    const again = () => show({ title: '选流量卡', items: esims.map((esim) => item(oneLine(`${about(esim)} ${esim.room}`), () => offerPage(esim, again))) });
    again();
    say(`有 ${esims.length} 种流量卡，请选择。`);
  };

  /** What was picked, whole, and the way to order it. */
  const offerPage = (offer, leave) => pages({
    title: '你选的是',
    lines: [offer.name, ...offer.lines],
    items: [
      item('预订', () => ask(
        `预订${offer.name}`,
        `用户选中了报价 ${offer.id}（${offer.name}，${offer.total}），要订它。${offer.isHotel ? '还不知道入住人姓名或联系电话就问用户，一次问全，姓名说中文就行，不要让用户拼；' : ''}都知道了就直接用这个 offerId 调用 create_order。`,
      )),
      item('返回', leave),
    ],
    leave,
  });

  function orderPage(order, spoken = true) {
    const { status, orderId, notes = [] } = order;
    const lines = [...notes, ...(order.unread ? [`订单号 ${order.reference}`, order.unread] : orderLines(order))];
    const words = order.unread ?? (status === 'awaiting_payment' ? '订单已创建。付款链接已发送到你的邮箱，稍等片刻就能收到，请打开邮箱查看并付款。' : `订单${statusText(status)}。`);
    pages({
      title: statusText(status),
      lines,
      say: spoken ? [...notes, words].join('。') : undefined,
      items: [item('继续说', talk), item('回到首页', home)],
      onShow: () => SETTLING.includes(status) && follow(orderId, status),
    });
  }

  /** Shows the order anew when its status changes while the user looks on. */
  async function follow(orderId, status) {
    const mine = turn;
    while (mine === turn) {
      await wait(FOLLOW_MS);
      if (mine !== turn) return;
      try {
        const order = await api.call('get_order', { orderId, locale: 'zh' });
        if (mine === turn && order.status !== status) return orderPage(order);
      } catch (error) {
        if (error.code === 'unauthenticated') return;
      }
    }
  }

  return {
    start: () => (api.signedIn() ? home() : login()),
    move(step) {
      const { items, index } = screen;
      if (busy || !items.length) return;
      screen.index = (index + step + items.length) % items.length;
      draw();
    },
    choose(index = screen.index) {
      if (busy) return;
      screen.index = index;
      screen.items[index]?.run();
    },
    /** False on a first screen, where leaving closes the app. */
    back() {
      if (busy?.locked) return true;
      if (busy) {
        if (!api.signedIn()) return false;
        home();
        return true;
      }
      if (!screen.leave) return false;
      screen.leave();
      return true;
    },
    /** Stops what waits in the background when the page is closed. */
    stop: () => {
      turn++;
      hush();
    },
  };
}
