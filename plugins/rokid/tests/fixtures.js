// Fortrip's own fixtures, worded by its own contract as the MCP server does.
import { readFileSync } from 'node:fs';
import * as contract from '@fortrip/agent-contract';
import { z } from 'zod';

const fixture = (name) => JSON.parse(readFileSync(new URL(`fixtures/${name}.json`, import.meta.url), 'utf8')).data;
export const data = { search: fixture('search'), hotel: fixture('hotel'), offers: fixture('offers'), awaiting: fixture('order-awaiting'), confirmed: fixture('order-confirmed') };
data.esims = {
  addsTo: null,
  held: [],
  offers: [{
    offerId: 'off_Esim0000000000000000', title: 'Japan 5 GB', countries: [{ code: 'JP', name: '日本' }], dataGb: 5, dataPer: 'plan', slowsToKbps: null, days: 7,
    daysFrom: 'first_connection', networks: null, price: { amount: '9.00', currency: 'USD' }, installWithinDays: 180, refundable: true, tracksUsage: true,
    coupon: { name: '首订礼包', discount: { amount: '2.00', currency: 'USD' }, total: { amount: '7.00', currency: 'USD' }, onlyFor: null }, points: null, earns: null,
  }],
};

export const tools = contract.toolsFor({ tokenPay: true }).map(({ name, title, description, annotations, input }) => ({
  name, title, description, annotations, inputSchema: z.toJSONSchema(input, { io: 'input', unrepresentable: 'any' }),
}));

// Offers here are of one stay. The contract the app pins has the stay in the
// call and in the answer, and the one in this repository dates and rooms.
export const dated = 'dates' in tools.find(({ name }) => name === 'get_hotel_offers').inputSchema.properties;
/** A call for offers as the contract at hand takes it, and any other as it is. */
export const asCall = (name, input) => {
  if (!dated || name !== 'get_hotel_offers' || !input.stay) return input;
  const { stay: { rooms, ...dates }, ...rest } = input;
  return { ...rest, dates: [dates], rooms };
};
/** The other way: a call that was sent, by its stay. */
export const byStay = (input) => {
  if (!input.dates) return input;
  const { dates: [dates], rooms, ...rest } = input;
  return { ...rest, stay: { ...dates, rooms } };
};
/** Live offers of one stay, as the server words them. */
export const offersText = ({ stay: { rooms, ...dates }, hotels, unavailable, ...rest }) =>
  contract.renderToolResult('get_hotel_offers', dated ? { ...rest, rooms, dates: [{ ...dates, hotels, unavailable }] } : { ...rest, stay: { ...dates, rooms }, hotels, unavailable }, 'mcp', {});

// With pay_order, which the server offers to the CLI alone, to test that the
// app would not offer it.
const words = (tool, value) => contract.renderToolResult(tool, value, 'mcp', { tokenPay: true });
export const texts = {
  search_hotels: words('search_hotels', data.search),
  get_hotel: words('get_hotel', data.hotel),
  get_hotel_offers: offersText(data.offers),
  search_esims: words('search_esims', data.esims),
  get_order: words('get_order', data.confirmed),
  list_orders: words('list_orders', { data: [data.confirmed], nextCursor: null }),
  create_order: words('create_order', data.awaiting),
  cancel_order: words('cancel_order', { ...data.confirmed, status: 'cancelling' }),
  watch_price: 'No watches.',
  manage_account: 'Coupons: none.',
};

/** Live offers of hotels at these prices for one night, as the server words them. */
export function priceList(prices, currency = 'CNY') {
  const [hotel] = data.offers.hotels;
  const price = (amount) => ({ amount: amount.toFixed(2), currency });
  return offersText({
    ...data.offers,
    stay: { checkIn: '2027-01-20', checkOut: '2027-01-21', rooms: [{ adults: 1, childrenAges: [] }] },
    unavailable: [],
    hotels: prices.map((amount, i) => ({
      ...hotel, hotelId: `htl_No${i}`, name: `湖边${i}号酒店`, localName: null,
      offers: hotel.offers.slice(1).map((offer, j) => ({ ...offer, offerId: `off_No${i}x${j}`, hotelId: `htl_No${i}`, total: price(amount + j * 30), perRoomNight: price(amount + j * 30) })),
    })),
  });
}
export { contract };
