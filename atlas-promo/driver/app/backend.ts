// Сервер Atlas глазами одного водителя — для съёмки обучения. Отвечает на настоящие запросы приложения прямо в странице:
// заказов, клиентов и денег на самом деле нет, на сервер Atlas ничего не уходит. Когда что случится, решает съёмка (film).
import { buildRoadGraph, findOfflineRoute, type RoadGraph, type RoadPack } from 'atlas-app/offlineRouter';
import { RoadFeaturesService } from 'atlas-server/road-features';
import { DRIVER_ID } from './signin';
import { networkOnline, onNetwork } from '../../app/bridge';
import type { Socket } from '../../app/shims/socket';

type Json = Record<string, any>;
type LatLng = { latitude: number; longitude: number };
type Point = LatLng & { address: string };
type City = { pack: RoadPack; places: (Point & { name?: string; use?: string })[]; origin: LatLng; metresPerDegree: LatLng; roads: { points: number[]; oneway?: number; car?: number }[] };
const CLIENT_ID = '7c0f1a52-6c1e-4b0e-9a55-5e1f0c7d2001', COMMISSION = .1;
const TARIFF = { id: 'economy', name: 'Эконом', description: 'Быстро и доступно', basePrice: 60, pricePerKm: 14, pricePerMinute: 2, minimumPrice: 100, kind: 'RIDE', requiredClass: 'ECONOMY', waitingGraceMinutes: 2, freeWaitingMinutes: 3, waitingPricePerMinute: 2 };
const CAR = { ...TARIFF, id: 'car', name: 'Доставка на машине', kind: 'DELIVERY_CAR' };

let city: City, graph: RoadGraph, features: RoadFeaturesService, socket: Socket | null = null;
let offer: Json | null = null, order: Json | null = null, queued: Json | null = null, nextOffer: Json | null = null, pausedUntil: string | null = null, allowNextOrder = true;
let history: Json[] = [], operations: Json[] = [], messages: Record<string, Json[]> = {}, notices: Json[] = [], withdrawals: Json[] = [], withdrawal = 0;
let registration: Json = { status: 'APPROVED', roleStatuses: [{ role: 'TAXI', status: 'APPROVED', operational: true }], uploads: [] };
const purse = { deposit: 540, bonus: 300 };
const shift: Json = { completed: 0, cash: 0, tiers: null, unit: 'MONEY', fuel: 0 };
const user: Json = { id: DRIVER_ID, phone: '+996 700 000 001', name: 'Нурбек', firstName: 'Нурбек', lastName: '', photoUrl: null, role: 'DRIVER', notifications: true, language: 'ru', registrationProfileReady: true,
  driverProfile: { verified: true, online: false, carMake: 'Toyota Camry', carColor: 'Белый', carPlate: '03 KG 777 ATL', rating: 4.9, completedTrips: 1280, fullName: 'Нурбек', drivingExperienceYears: 8, partnerName: 'Atlas',
    compliments: [], transportClass: 'COMFORT', acceptsEconomy: true, acceptsComfort: true, acceptsDeliveryCar: true, acceptsDeliveryFood: true, acceptsDeliveryTruck: false, carPhotoUrl: null } };

const iso = (time = Date.now()) => new Date(time).toISOString();
let seed = 71; const hex = (n: number) => Array.from({ length: n }, () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed >>> 28).toString(16); }).join('');
const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`;
const metres = (a: LatLng, b: LatLng) => Math.hypot((a.latitude - b.latitude) * city.metresPerDegree.latitude, (a.longitude - b.longitude) * city.metresPerDegree.longitude);
const point = ({ latitude, longitude, address }: Point) => ({ latitude, longitude, address });
class Refusal extends Error { constructor(readonly status: number, message: string) { super(message); } }

export function route(from: LatLng, to: LatLng, course?: number | null) {
  const found = findOfflineRoute(graph, from as Point, to as Point, course);
  if (!found) throw new Refusal(503, 'Маршрут не найден');
  const { offline: _saved, ...answer } = found;
  return answer;
}
/** Место на ближайшей дороге — так сервер привязывает короткий след машины. */
function match(points: Json[]) {
  const last = points.at(-1)!, x = (last.longitude - city.origin.longitude) * city.metresPerDegree.longitude, z = -(last.latitude - city.origin.latitude) * city.metresPerDegree.latitude;
  let best: { score: number; distance: number; x: number; z: number; bearing: number } | null = null;
  for (const road of city.roads) {
    if (!road.car) continue;
    for (let i = 2; i < road.points.length; i += 2) {
      const [ax, az, bx, bz] = road.points.slice(i - 2, i + 2);
      if (Math.min(ax, bx) - 40 > x || Math.max(ax, bx) + 40 < x || Math.min(az, bz) - 40 > z || Math.max(az, bz) + 40 < z) continue;
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), qx = ax + dx * t, qz = az + dz * t, distance = Math.hypot(x - qx, z - qz);
      let bearing = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, turn = 0;
      if (last.heading != null) { turn = Math.abs((bearing - last.heading + 540) % 360 - 180); if (turn > 90 && !road.oneway) { bearing = (bearing + 180) % 360; turn = 180 - turn; } }
      const score = distance + turn * .15;
      if (distance < 35 && (!best || score < best.score)) best = { score, distance, x: qx, z: qz, bearing };
    }
  }
  if (!best) return null;
  const road = { latitude: city.origin.latitude - best.z / city.metresPerDegree.latitude, longitude: city.origin.longitude + best.x / city.metresPerDegree.longitude, bearing: best.bearing, distanceM: best.distance, confidence: best.score < 12 ? .95 : .6 };
  return { ...road, section: features.matchedSpeedSegment(road) };
}

/** Машина самого водителя: едет по дорогам с заданной скоростью, перед концом пути тормозит. */
const drive: { line: LatLng[]; lengths: number[]; along: number; speed: number; now: number; at: LatLng; heading: number | null; last: number } = { line: [], lengths: [0], along: 0, speed: 0, now: 0, at: { latitude: 0, longitude: 0 }, heading: null, last: 0 };
function roll() {
  const time = Date.now(), dt = Math.min(1.5, (time - drive.last) / 1000); drive.last = time;
  const total = drive.lengths.at(-1)!, left = total - drive.along; if (!drive.line.length || left <= .5) { drive.now = 0; return; }
  const wish = Math.min(drive.speed, Math.max(2.2, left / 3.2)); drive.now += Math.max(-5 * dt, Math.min(3.2 * dt, wish - drive.now));
  drive.along = Math.min(total, drive.along + drive.now * dt); place();
}
function place() {
  let i = 1; while (i < drive.lengths.length - 1 && drive.lengths[i] < drive.along) i++;
  const a = drive.line[i - 1], b = drive.line[i], k = (drive.along - drive.lengths[i - 1]) / Math.max(.01, drive.lengths[i] - drive.lengths[i - 1]);
  const north = (b.latitude - a.latitude) * city.metresPerDegree.latitude, east = (b.longitude - a.longitude) * city.metresPerDegree.longitude;
  drive.at = { latitude: a.latitude + (b.latitude - a.latitude) * k, longitude: a.longitude + (b.longitude - a.longitude) * k };
  if (north || east) drive.heading = (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
}
export const me = () => { if (!city) return null; roll(); return { ...drive.at, speed: drive.now, heading: drive.heading }; };

const emit = (event: string, payload?: unknown) => { if (networkOnline()) socket?.receive(event, payload); };
function waiting(value: Json) {
  const at = value.status === 'IN_PROGRESS' ? value.stopArrivedAt && Date.parse(value.stopArrivedAt) : value.status === 'ARRIVED' ? value.arrivedMs : null;
  if (!at) return null;
  const elapsed = Math.floor((Date.now() - at) / 1000), grace = TARIFF.waitingGraceMinutes * 60, free = TARIFF.freeWaitingMinutes * 60, over = elapsed - grace - free, billed = Math.max(0, Math.ceil(over / 60)), charge = billed * TARIFF.waitingPricePerMinute;
  return { phase: elapsed < grace ? 'BEFORE_FREE' : over < 0 ? 'FREE' : 'PAID', arrivedAt: iso(at), graceMinutes: TARIFF.waitingGraceMinutes, freeMinutes: TARIFF.freeWaitingMinutes, pricePerMinute: TARIFF.waitingPricePerMinute,
    elapsedSeconds: elapsed, remainingSeconds: elapsed < grace ? grace - elapsed : Math.max(0, grace + free - elapsed), billedMinutes: billed, charge, totalPrice: value.basePrice + charge };
}
const view = (value: Json) => { const wait = waiting(value); return { ...value, arrivedMs: undefined, waiting: wait, driver: user }; };
function publish() { if (!order) return; order.updatedAt = iso(); emit('order:updated', view(order)); }

type Wish = { from: string; to: string; stops?: string[]; client: string; rating?: number | null; price?: number; comment?: string; seconds?: number; kind?: string; goods?: Json; discount?: number; night?: number; remote?: number; card?: boolean; restaurant?: boolean; offline?: boolean };
const where = (address: string): Point => { const found = city.places.find(place => place.address === address || place.name === address); if (!found) throw new Error(`нет места ${address}`); return point(found); };
function make(wish: Wish): Json {
  const pickup = where(wish.from), dropoff = where(wish.to), stops = (wish.stops ?? []).map(where);
  const legs = [pickup, ...stops, dropoff], parts = legs.slice(1).map((to, i) => route(legs[i], to)), distance = parts.reduce((sum, part) => sum + part.distanceMeters, 0), seconds = parts.reduce((sum, part) => sum + part.durationSeconds, 0);
  const tariff = wish.kind ? CAR : TARIFF, full = wish.price ?? Math.max(tariff.minimumPrice, Math.round((tariff.basePrice + distance / 1000 * tariff.pricePerKm + seconds / 60 * tariff.pricePerMinute) / 5) * 5), price = full - (wish.discount ?? 0), commission = Math.round(full * COMMISSION);
  return { id: uuid(), code: 'A7K2QX', status: 'SEARCHING', kind: wish.kind ?? 'RIDE', pickup, dropoff, stops, completedStops: 0, stopArrivedAt: null, price, basePrice: price, fullPrice: full, discount: wish.discount ?? 0, discountCompensated: !!wish.discount, discountPercent: wish.discount ? Math.round(wish.discount / full * 100) : 0,
    paymentMethod: wish.card ? 'CARD' : 'CASH', commission, driverIncome: full - commission, pricingModel: wish.remote ? 'ZONE' : 'LEGACY', remoteSurcharge: wish.remote ?? 0, nightSurcharge: wish.night ?? 0, dropoffZone: wish.remote ? 'OUTSIDE' : null, distanceMeters: distance, durationSeconds: seconds, geometry: parts.flatMap(part => part.geometry),
    comment: wish.comment ?? '', createdAt: iso(), updatedAt: iso(), tariff, routeProvider: 'osrm', restaurantDelivery: !!wish.restaurant, foodOrderId: null, waiting: null, driver: null, passenger: null, deliveryDetails: wish.goods ?? null, clientRating: wish.rating === undefined ? 4.9 : wish.rating,
    client: { id: CLIENT_ID, name: wish.client, phone: '+996555000000', role: 'CLIENT', photoUrl: null }, assignmentId: null, driverRating: null, ...(wish.offline ? { offlineTripVersion: 1 } : {}) };
}
const chain = () => ({ enabled: true, voice: true, autoActivate: true, allowNextOrder, pausedUntil, serverTimeMs: Date.now(), offer: nextOffer && Date.parse(nextOffer.expiresAt) > Date.now() ? nextOffer : null, queued });
const book = (kind: string, amount: number, orderId?: string) => { if (kind === 'COMMISSION') purse.deposit += amount; else purse.bonus += amount; operations.unshift({ id: uuid(), orderId, kind, amount, balanceAfter: purse.deposit + purse.bonus, note: '', createdAt: iso() }); };

/** Чем управляет съёмка: каждый шаг наступает тогда, когда нужно ролику. */
export const film = {
  route, where,
  /** Поставить машину: на дороге от `from` к `to`, проехав `along` метров. */
  park(from: string | LatLng, to: string | LatLng, along = 0) { film.go(from, to, 0); drive.along = along; drive.now = 0; place(); },
  go(from: string | LatLng | null, to: string | LatLng, speed = 12) {
    const a = from == null ? drive.at : typeof from === 'string' ? where(from) : from, b = typeof to === 'string' ? where(to) : to;
    drive.line = route(a, b, from == null ? drive.heading : null).geometry as LatLng[]; drive.lengths = [0]; for (let i = 1; i < drive.line.length; i++) drive.lengths.push(drive.lengths[i - 1] + metres(drive.line[i - 1], drive.line[i]));
    drive.along = 0; drive.speed = speed; drive.last = Date.now();
  },
  speed(value: number) { drive.speed = value; },
  jump(left: number) { drive.along = Math.max(0, drive.lengths.at(-1)! - left); place(); },
  left: () => drive.lengths.at(-1)! - drive.along,
  offer(wish: Wish) { offer = make(wish); offer.offerSeconds = wish.seconds ?? 20; withdrawal = Date.now() + offer.offerSeconds * 1000; offer.searchExpiresAt = iso(withdrawal); emit('order:offer', offer); },
  next(wish: Wish, more: { metres: number; minutes: number }) {
    const next = make(wish), now = Date.now(), seconds = wish.seconds ?? 20; next.offerSeconds = seconds; next.searchExpiresAt = iso(now + seconds * 1000);
    nextOffer = { order: next, offeredAt: iso(now), expiresAt: iso(now + seconds * 1000), estimatedPickupAt: iso(now + more.minutes * 60_000), pickupDistanceMeters: more.metres, pickupDurationSeconds: 120 }; emit('next-order:offer', { orderId: next.id });
  },
  /** Сразу нужное состояние: заказ уже принят, ждёт пассажира или в пути. */
  begin(wish: Wish, status: string, more: Json = {}) {
    order = { ...make(wish), status, assignmentId: uuid(), acceptedAt: iso(Date.now() - (more.since ?? 60) * 1000), commission: undefined, driverIncome: undefined }; order.commissionDue = Math.round(order.fullPrice * COMMISSION);
    if (status !== 'ASSIGNED') order.arrivedMs = Date.now() - (more.waited ?? 0) * 1000; if (status === 'IN_PROGRESS') order.startedAt = Date.now(); if (more.completedStops) order.completedStops = more.completedStops; if (more.recipient) order.recipientArrivedAt = iso(); publish();
  },
  queue(wish: Wish, more: { metres: number; minutes: number }) { const at = iso(Date.now() + more.minutes * 60_000), next = make(wish); queued = { order: { ...next, status: 'ASSIGNED', assignmentId: uuid(), acceptedAt: iso(), driver: user, queue: { queuedAt: iso(), estimatedPickupAt: at }, client: { ...next.client, phone: undefined } }, estimatedPickupAt: at, ready: false, pickupDistanceMeters: more.metres, pickupDurationSeconds: 120 }; emit('next-order:accepted', { orderId: next.id }); },
  waited(seconds: number) { if (order) { if (order.stopArrivedAt) order.stopArrivedAt = iso(Date.now() - seconds * 1000); else order.arrivedMs = Date.now() - seconds * 1000; publish(); } },
  missed(minutes: number) { nextOffer = null; pausedUntil = iso(Date.now() + minutes * 60_000); emit('next-order:expired', {}); },
  /** Сервер снял водителя с линии: несколько заказов подряд остались без ответа. */
  offline() { user.driverProfile.online = false; emit('driver:availability', {}); },
  coming() { if (order) emit('rider:coming', { orderId: order.id }); },
  message(text: string, toQueued = false) { const to = toQueued ? queued!.order : order!; const message = { id: uuid(), orderId: to.id, senderId: CLIENT_ID, text, photoUrl: null, createdAt: iso() }; (messages[to.id] ??= []).push(message); emit('chat:message', message); },
  cancelled() { if (!order) return; order.status = 'CANCELLED'; order.completedAt = iso(); history.unshift(view(order)); publish(); order = null; },
  shift(value: Json) { Object.assign(shift, value); },
  purse(value: Json) { Object.assign(purse, value); },
  past(list: Json[]) { history = list.map(item => ({ ...make(item.wish), status: item.cancelled ? 'CANCELLED' : 'COMPLETED', createdAt: item.at, startedAt: item.at, completedAt: item.at, acceptedAt: item.at, driverRating: 5, rating: 5, commissionAmount: item.cancelled ? 0 : -item.commission, actualDurationSeconds: item.seconds, drivingDurationSeconds: item.seconds, actualDistanceMeters: item.metres })); },
  operations(list: Json[]) { operations = list.map(item => ({ id: uuid(), note: '', ...item })); },
  registration(value: Json) { registration = value; emit('registration:changed', {}); },
  withdrawals(list: Json[]) { withdrawals = list; },
  state: () => ({ status: order?.status, stop: order?.completedStops, offer: offer?.price, next: nextOffer?.order.price, queued: queued?.order.price, left: film.left(), speed: drive.now }),
  user, get places() { return city.places; },
};

/** Всё, что водитель делает с заказом: те же переходы, что на сервере. */
function act(id: string, action: string, body: Json) {
  if (action === 'accept') {
    if (nextOffer?.order.id === id) {
      const accepted = { ...nextOffer.order, status: 'ASSIGNED', assignmentId: uuid(), acceptedAt: iso(), driver: user, queue: { queuedAt: iso(), estimatedPickupAt: nextOffer.estimatedPickupAt }, client: { ...nextOffer.order.client, phone: undefined } };
      queued = { order: accepted, estimatedPickupAt: nextOffer.estimatedPickupAt, ready: false, pickupDistanceMeters: nextOffer.pickupDistanceMeters, pickupDurationSeconds: nextOffer.pickupDurationSeconds }; nextOffer = null; queueMicrotask(() => emit('next-order:accepted', { orderId: id })); return accepted;
    }
    if (offer?.id !== id) throw new Refusal(409, 'Этот заказ уже недоступен');
    order = { ...offer, status: 'ASSIGNED', assignmentId: uuid(), acceptedAt: iso(), commission: undefined, driverIncome: undefined, commissionDue: offer!.commission }; offer = null; queueMicrotask(publish); return view(order);
  }
  if (action === 'skip') { if (nextOffer?.order.id === id) nextOffer = null; if (offer?.id === id) { offer = null; emit('order:withdrawn', { orderId: id }); } return { ok: true }; }
  const done = history.find(item => item.id === id);
  if (action === 'client-rating') { if (done) done.driverRating = body.score; return { score: body.score }; }
  if (action === 'cancel' && queued?.order.id === id) { queued = null; emit('next-order:cancelled', { orderId: id }); return { ok: true }; }
  if (!order || order.id !== id) { if (done) return done; throw new Refusal(409, 'Заказ уже завершён'); }
  const stop = action.match(/^stops\/(\d+)\/(arrive|depart)$/);
  if (stop) { if (stop[2] === 'arrive') order.stopArrivedAt = iso(); else { order.stopArrivedAt = null; order.completedStops = +stop[1] + 1; } publish(); return view(order); }
  if (action === 'arrive') { order.status = 'ARRIVED'; order.arrivedMs = Date.now(); publish(); }
  else if (action === 'start') { order.status = 'IN_PROGRESS'; order.startedAt = Date.now(); publish(); }
  else if (action === 'arrive-recipient') { order.recipientArrivedAt = iso(); publish(); }
  else if (action === 'complete') {
    order.status = 'COMPLETED'; order.completedAt = iso(); order.actualDurationSeconds = order.drivingDurationSeconds = order.actualDurationSeconds ?? order.durationSeconds; order.actualDistanceMeters = order.distanceMeters; order.commissionAmount = -order.commissionDue; order.compensationAmount = order.discountCompensated ? order.discount : 0;
    book('COMMISSION', -order.commissionDue, id); if (order.discountCompensated && order.discount) book('PROMO', order.discount, id);
    shift.completed++; shift.cash += order.price; user.driverProfile.completedTrips++;
    const finished = view(order); history.unshift(finished); publish(); order = null;
    // Принятый следующий заказ становится текущим сам, как только завершён прежний.
    if (queued) { order = { ...queued.order, queue: null, acceptedAt: iso(), commissionDue: queued.order.commission, client: { ...queued.order.client, phone: '+996555000000' } }; queued = null; setTimeout(() => { publish(); emit('next-order:activated', { orderId: order?.id }); }, 60); }
    return finished;
  } else if (action === 'cancel') { order.status = 'CANCELLED'; order.completedAt = iso(); const cancelled = view(order); history.unshift(cancelled); publish(); order = null; return cancelled; }
  else return { ok: true };
  return view(order);
}
const localDay = (time: number) => new Date(time + 6 * 3600_000).toISOString().slice(0, 10);
const known = (id: string) => [order, queued?.order, offer, nextOffer?.order, ...history].find(item => item?.id === id);

function answer(method: string, path: string, query: URLSearchParams, body: Json, headers: Headers): unknown {
  const trip = path.match(/^\/orders\/([0-9a-f-]{36})(?:\/(.+))?$/);
  if (trip) {
    const [, id, action] = trip, value = known(id);
    if (!action) { if (value) return value === order ? view(value) : value; throw new Refusal(404, 'Заказ не найден'); }
    if (action === 'messages') {
      const list = messages[id] ??= []; if (method === 'GET') return list;
      const message = { id: uuid(), orderId: id, senderId: DRIVER_ID, text: body.text, photoUrl: null, createdAt: iso(), clientMessageId: body.clientMessageId }; list.push(message); return message;
    }
    if (action === 'driver-location') { if (method === 'GET') return null; if (order?.id !== id) throw new Refusal(404, 'Заказ не найден'); const { pickup, dropoff, status, assignmentId } = order; return { orderId: id, driverId: DRIVER_ID, status, pickup, dropoff, assignmentId }; }
    if (action === 'driver-motion') return { throughMs: body.samples.at(-1).timestamp };
    return act(id, action, body);
  }
  switch (`${method} ${path}`) {
    case 'GET /config': return { currency: 'KGS', development: false, balanceTopupTelegramUrl: null };
    case 'GET /users/me': return user;
    case 'PATCH /users/me': return Object.assign(user, body, body.firstName ? { name: [body.firstName, body.lastName].filter(Boolean).join(' ') } : {});
    case 'GET /users/me/notifications': return { asOf: iso(), hasUnread: false, items: notices };
    case 'GET /orders/active': return order && view(order);
    case 'GET /orders/history': { const from = Date.parse(query.get('from') ?? '1970-01-01'), to = Date.parse(query.get('to') ?? '2100-01-01'); return history.filter(item => Date.parse(item.completedAt) >= from && Date.parse(item.completedAt) < to); }
    case 'PATCH /driver/online': user.driverProfile.online = !!body.online; return structuredClone(user);
    case 'PATCH /driver/preferences': Object.assign(user.driverProfile, body); return structuredClone(user);
    case 'GET /driver/offers': return user.driverProfile.online && offer ? [offer] : [];
    case 'GET /driver/next-order': return chain();
    case 'PATCH /driver/next-order': allowNextOrder = !!body.allowNextOrder; return chain();
    case 'POST /driver/next-order/ready': pausedUntil = null; return chain();
    case 'GET /driver/registration': return { application: registration };
    case 'GET /driver/shift': {
      const tiers = shift.tiers?.map((tier: Json) => ({ ...tier, reached: shift.completed >= tier.orders })), earned = tiers?.filter((tier: Json) => tier.reached).at(-1)?.reward ?? 0;
      return { day: localDay(Date.now()), endsAt: iso(Date.parse(`${localDay(Date.now())}T23:59:59+06:00`)), completedOrders: shift.completed, cashIncome: shift.cash, currency: 'KGS', bonus: tiers ? { unit: shift.unit, tiers, earned, nextOrders: tiers.find((tier: Json) => !tier.reached)?.orders ?? null, fuelLiterPrice: 100 } : null, fuelLitersPending: 0 };
    }
    case 'GET /driver/balance': {
      const trips = history.filter(item => item.status === 'COMPLETED');
      return { deposit: purse.deposit, cashIncome: trips.reduce((sum, item) => sum + item.price, 0), commissionTotal: Math.abs(trips.reduce((sum, item) => sum + (item.commissionAmount ?? 0), 0)), compensationTotal: 0, bonusTotal: purse.bonus, bonusAvailable: purse.bonus, currency: 'KGS', operations };
    }
    case 'GET /driver/withdrawals': return { available: purse.bonus, minimumAmount: 100, wallets: ['MBANK', 'O!Bank', 'Компаньон'], currency: 'KGS', requests: withdrawals };
    case 'POST /driver/withdrawals': { purse.bonus -= body.amount; withdrawals.unshift({ id: uuid(), amount: body.amount, wallet: body.wallet, account: body.account, holderName: body.holderName, status: 'PENDING', comment: '', createdAt: iso(), decidedAt: null }); return { available: purse.bonus, minimumAmount: 100, wallets: ['MBANK', 'O!Bank', 'Компаньон'], currency: 'KGS', requests: withdrawals }; }
    case 'GET /driver/earnings': {
      const from = Date.parse(query.get('from')!), to = Date.parse(query.get('to')!), zero = { income: 0, cash: 0, card: 0, bonuses: 0, rewards: 0, compensation: 0, commission: 0, orders: 0 }, days = new Map<string, Json>();
      for (const item of history) { const at = Date.parse(item.completedAt); if (item.status !== 'COMPLETED' || at < from || at >= to) continue; const day = localDay(at), sum: Json = days.get(day) ?? { day, ...zero }; sum.cash += item.price; sum.commission += item.commissionAmount ?? 0; sum.orders++; sum.income = sum.cash + sum.bonuses + sum.commission; days.set(day, sum); }
      const totals: Json = { ...zero }; for (const day of days.values()) for (const key of Object.keys(zero)) totals[key] += day[key];
      return { currency: 'KGS', from: query.get('from'), to: query.get('to'), days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)), totals };
    }
    case 'GET /tariffs': return query.get('kind') && query.get('kind') !== 'RIDE' ? [CAR] : [TARIFF];
    case 'POST /routes': return route(body.pickup, body.dropoff, body.bearing);
    case 'POST /routes/match': { const found = match(body.points); if (!found) return null; const { section: _section, ...road } = found; return headers.get('X-Atlas-Capabilities')?.includes('speed-section') ? found : road; }
    case 'POST /routes/road-features': return { features: features.along(body.points, body.startAlong), generatedAt: features.generatedAt };
    case 'GET /routes/map-features': return { features: features.mapFeatures(Object.fromEntries(['south', 'west', 'north', 'east'].map(key => [key, Number(query.get(key))])) as never), generatedAt: features.generatedAt };
    case 'POST /routes/road-packs': return { packs: body.tiles.map(({ x, y }: { x: number; y: number }) => x === city.pack.x && y === city.pack.y ? city.pack : { x, y, size: city.pack.size, names: [''], nodes: [], edges: [], bans: [], uturns: [] }) };
    case 'GET /support/config': return { phone: null, whatsapp: null, telegram: null };
    case 'GET /food/orders/history': case 'GET /restaurants': return [];
  }
  if (method !== 'GET') return { ok: true };
  console.warn('нет ответа', path);
  throw new Refusal(404, 'Раздела нет');
}

const API = 'https://film.invalid/api', browserFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/^https:\/\/tts\.film\.invalid/.test(url)) throw new TypeError('Network request failed');
  if (!url.startsWith(API)) return browserFetch(input, init);
  await new Promise(resolve => setTimeout(resolve, 90)); // Обычная задержка мобильной связи.
  if (!networkOnline()) throw new TypeError('Network request failed');
  const { pathname, searchParams } = new URL(url), path = pathname.slice('/api'.length);
  const reply = (status: number, value: unknown) => new Response(JSON.stringify(value ?? null), { status, headers: { 'Content-Type': 'application/json' } });
  try { return reply(200, answer(init?.method ?? 'GET', path, searchParams, typeof init?.body === 'string' ? JSON.parse(init.body) : {}, new Headers(init?.headers))); }
  catch (error) { if (!(error instanceof Refusal)) console.error('подставной сервер:', path, String((error as Error).stack)); return reply(error instanceof Refusal ? error.status : 500, { message: (error as Error).message }); }
};

export function connectSocket(next: Socket, connected = true) { if (connected) { socket = next; next.setConnected(networkOnline()); } else if (socket === next) socket = null; }
export function startBackend(data: City, setup: Json) {
  city = data; graph = buildRoadGraph([city.pack])!; features = new RoadFeaturesService();
  if (setup.online) user.driverProfile.online = true;
  if (setup.order) film.begin(setup.order.wish, setup.order.status, setup.order);
  if (setup.queued) film.queue(setup.queued.wish, setup.queued);
  film.park(setup.from ?? 'улица Ленина, 14', setup.to ?? 'улица Ленина, 36', setup.along ?? 40);
  if (setup.past) film.past(setup.past); if (setup.operations) film.operations(setup.operations); if (setup.shift) film.shift(setup.shift); if (setup.purse) film.purse(setup.purse); if (setup.registration) registration = setup.registration; if (setup.withdrawals) withdrawals = setup.withdrawals;
  onNetwork(() => socket?.setConnected(networkOnline()));
  setInterval(() => { if (offer && Date.now() > withdrawal) { const { id } = offer; offer = null; emit('order:withdrawn', { orderId: id }); } }, 250);
}
