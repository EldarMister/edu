// Сервер Atlas глазами одного пассажира — для съёмки ролика. Отвечает на настоящие запросы приложения прямо в странице:
// заказов, водителей и клиентов на самом деле нет, на сервер Atlas ничего не уходит.
import { buildRoadGraph, findOfflineRoute, type RoadGraph, type RoadPack } from 'atlas-app/offlineRouter';
import { CLIENT_ID } from './signin';
import { networkOnline, onNetwork } from './bridge';
import type { Socket } from './shims/socket';

type Json = Record<string, any>;
type LatLng = { latitude: number; longitude: number };
type Point = LatLng & { address: string };
type Place = Point & { name?: string; use?: string };
type City = { pack: RoadPack; places: Place[]; origin: LatLng; metresPerDegree: LatLng };
const DRIVER_ID = '7c0f1a52-6c1e-4b0e-9a55-5e1f0c7d1001';

// Тарифы — из демо-данных проекта (server/prisma/seed.ts), не настоящие цены города.
const TARIFFS = [
  { id: 'economy', name: 'Эконом', description: 'Быстро и доступно', basePrice: 60, pricePerKm: 14, pricePerMinute: 2, minimumPrice: 100, kind: 'RIDE', requiredClass: 'ECONOMY', waitingGraceMinutes: 2, freeWaitingMinutes: 3, waitingPricePerMinute: 2 },
  { id: 'comfort', name: 'Комфорт', description: 'Больше места и комфорта', basePrice: 90, pricePerKm: 19, pricePerMinute: 3, minimumPrice: 150, kind: 'RIDE', requiredClass: 'COMFORT', waitingGraceMinutes: 2, freeWaitingMinutes: 3, waitingPricePerMinute: 3 },
];
const user: Json = { id: CLIENT_ID, phone: '+996700000001', name: 'Айбек', firstName: 'Айбек', lastName: '', photoUrl: null, role: 'CLIENT', notifications: false, language: 'ru', driverProfile: null };
const driver: Json = { id: DRIVER_ID, phone: '+996700000002', name: 'Нурбек', firstName: 'Нурбек', lastName: '', photoUrl: null, role: 'DRIVER', notifications: true, language: 'ru',
  driverProfile: { verified: true, online: true, carMake: 'Toyota Camry', carColor: 'Белый', carPlate: '03 KG 777 ATL', rating: 4.9, completedTrips: 1280, fullName: 'Нурбек', drivingExperienceYears: 8, partnerName: 'Atlas',
    compliments: [{ kind: 'POLITE_DRIVER', count: 41 }, { kind: 'CLEAN_CAR', count: 37 }, { kind: 'COMFORTABLE_DRIVING', count: 29 }], transportClass: 'COMFORT', acceptsEconomy: true, acceptsComfort: true, acceptsDeliveryCar: false, acceptsDeliveryTruck: false, carPhotoUrl: null } };

let city: City, graph: RoadGraph, socket: Socket | null = null, order: Json | null = null, last: Json | null = null, version = 1, sequence = 0, trackingStarted = 0;
const iso = (time = Date.now()) => new Date(time).toISOString();
let ids = 0; const uuid = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;
const metres = (a: LatLng, b: LatLng) => Math.hypot((a.latitude - b.latitude) * city.metresPerDegree.latitude, (a.longitude - b.longitude) * city.metresPerDegree.longitude);
const plain = ({ latitude, longitude, address }: Point) => ({ latitude, longitude, address });
class Refusal extends Error { constructor(readonly status: number, message: string) { super(message); } }

export function route(from: LatLng, to: LatLng, course?: number | null) {
  const found = findOfflineRoute(graph, from as Point, to as Point, course);
  if (!found) throw new Refusal(503, 'Маршрут не найден');
  const { offline: _saved, ...answer } = found;
  return answer;
}
const priceOf = (tariff: Json, distance: number, seconds: number) => Math.max(tariff.minimumPrice, Math.round((tariff.basePrice + distance / 1000 * tariff.pricePerKm + seconds / 60 * tariff.pricePerMinute) / 5) * 5);

/** Машина на дороге: едет по готовой линии с заданной скоростью и сообщает о себе раз в секунду, как телефон водителя. */
class Car {
  private lengths: number[] = [0]; along = 0; speed = 0;
  constructor(readonly line: LatLng[], at = 0) { for (let i = 1; i < line.length; i++) this.lengths.push(this.lengths[i - 1] + metres(line[i - 1], line[i])); this.along = at; }
  get length() { return this.lengths.at(-1)!; }
  get left() { return Math.max(0, this.length - this.along); }
  at(along = this.along) {
    const d = Math.max(0, Math.min(this.length, along)); let i = 1; while (i < this.lengths.length - 1 && this.lengths[i] < d) i++;
    const a = this.line[i - 1], b = this.line[i], k = (d - this.lengths[i - 1]) / Math.max(.01, this.lengths[i] - this.lengths[i - 1]);
    const north = (b.latitude - a.latitude) * city.metresPerDegree.latitude, east = (b.longitude - a.longitude) * city.metresPerDegree.longitude;
    return { latitude: a.latitude + (b.latitude - a.latitude) * k, longitude: a.longitude + (b.longitude - a.longitude) * k, bearing: (Math.atan2(east, north) * 180 / Math.PI + 360) % 360 };
  }
  /** Перед концом пути сбрасывает скорость, как настоящая. */
  move(seconds: number) { const calm = Math.min(this.speed, Math.max(2.2, this.left / 4)); this.along = Math.min(this.length, this.along + calm * seconds); }
}
let car: Car | null = null; const others: { key: string; car: Car }[] = [];
let asked: string | null = null;

function locationEvent() {
  if (!order || !car || !order.driver) return null;
  const p = car.at(), now = Date.now();
  return { orderId: order.id, assignmentId: order.assignmentId, driverId: DRIVER_ID, status: order.status, stateVersion: version, serverTimeMs: now, location: {
    schemaVersion: 1, orderId: order.id, assignmentId: order.assignmentId, driverId: DRIVER_ID, trackingSessionId: 'film', trackingStartedAtMs: trackingStarted, sequence, latitude: p.latitude, longitude: p.longitude,
    accuracy: 5, accuracyM: 5, speedMps: car.left > 1 ? car.speed : 0, courseDeg: p.bearing, courseAccuracyDeg: 5, courseSource: 'gps', measuredAtMs: now, timestamp: now, receivedAt: now, receivedAtMs: now, stateVersion: version } };
}
const emit = (event: string, payload?: unknown) => { if (networkOnline()) socket?.receive(event, payload); };
function waiting(value: Json) {
  if (!value.arrivedAt || value.status !== 'ARRIVED') return null;
  const tariff = value.tariff, elapsed = Math.floor((Date.now() - value.arrivedAt) / 1000), free = tariff.freeWaitingMinutes * 60, grace = tariff.waitingGraceMinutes * 60;
  return { phase: elapsed < grace ? 'BEFORE_FREE' : 'FREE', arrivedAt: iso(value.arrivedAt), graceMinutes: tariff.waitingGraceMinutes, freeMinutes: tariff.freeWaitingMinutes, pricePerMinute: tariff.waitingPricePerMinute,
    elapsedSeconds: elapsed, remainingSeconds: Math.max(0, grace + free - elapsed), billedMinutes: 0, charge: 0, totalPrice: value.price };
}
const view = (value: Json) => ({ ...value, arrivedAt: undefined, waiting: waiting(value), driverLocation: null });
function publish() { if (!order) return; version++; order.updatedAt = iso(); emit('order:updated', view(order)); }

/** Чем управляет съёмка: каждый шаг поездки наступает тогда, когда нужно ролику. */
export const film = {
  route,
  cars(list: { from: LatLng; to: LatLng; speed: number; at?: number }[]) { others.splice(0, others.length, ...list.map((item, i) => { const next = new Car(route(item.from, item.to).geometry, item.at ?? 0); next.speed = item.speed; return { key: `car-${i}`, car: next }; })); },
  ask(index: number | null) { asked = index == null ? null : others[index].key; },
  /** Водитель принял заказ и едет к пассажиру. */
  assign(from: LatLng, speed = 11) {
    if (!order) throw new Error('нет заказа');
    car = new Car(route(from, order.pickup).geometry); car.speed = speed; trackingStarted = Date.now(); sequence = 1; asked = null;
    Object.assign(order, { status: 'ASSIGNED', driver, assignmentId: uuid(), acceptedAt: iso(), searchExpiresAt: undefined }); publish(); version++; emit('driver:location', locationEvent());
  },
  /** Заказ берёт та самая машина, которую только что спросили: на карте она не перескакивает. */
  accept(speed = 11) { const at = others.find(item => item.key === asked)!.car.at(); others.splice(0); film.assign(at, speed); },
  jump(left: number) { if (car) car.along = Math.max(0, car.length - left); },
  speed(value: number) { if (car) car.speed = value; },
  arrive() { if (order && car) { car.along = car.length; order.status = 'ARRIVED'; order.arrivedAt = Date.now(); publish(); } },
  start(speed = 13) { if (order) { order.status = 'IN_PROGRESS'; order.startedAt = Date.now(); car = new Car(route(order.pickup, order.dropoff).geometry); car.speed = speed; publish(); sequence++; version++; emit('driver:location', locationEvent()); } },
  complete() {
    if (!order) return; order.status = 'COMPLETED'; order.completedAt = iso(); order.actualDistanceMeters = order.distanceMeters; order.actualDurationSeconds = order.drivingDurationSeconds = order.durationSeconds;
    const done = order; publish(); last = done; order = null; car = null;
  },
  state: () => ({ order: order && { status: order.status, price: order.price, distance: order.distanceMeters, seconds: order.durationSeconds }, left: car?.left, length: car?.length }),
  get places() { return city.places; },
};

const words = (text: string) => text.toLowerCase().replace(/ё/g, 'е');
const LABEL: Record<string, string> = { community_centre: 'office', school: 'school', hospital: 'hospital', pharmacy: 'pharmacy', hotel: 'hotel', restaurant: 'restaurant', cafe: 'cafe', bank: 'bank', shop: 'shop', station: 'transport' };
const spoken = (place: Place): Json => ({ latitude: place.latitude, longitude: place.longitude, address: place.name && place.name !== place.address ? `${place.name} · ${place.address}` : place.address, category: LABEL[place.use ?? ''] ?? 'building' });
const history = () => (window as unknown as Json).__HISTORY?.map((address: string, i: number) => {
  const to = city.places.find(place => place.address === address)!; return { id: uuid(), status: 'COMPLETED', kind: 'RIDE', pickup: plain(city.places[0]), dropoff: plain(to), price: 120, distanceMeters: 2000, durationSeconds: 300, geometry: [], createdAt: iso(Date.now() - (i + 1) * 86400_000), completedAt: iso(Date.now() - (i + 1) * 86400_000 + 600_000), tariff: TARIFFS[0] };
}) ?? [];

function quote(body: Json) {
  const tariff = TARIFFS.find(item => item.id === body.tariffId)!, trip = route(body.pickup, body.dropoff), price = priceOf(tariff, trip.distanceMeters, trip.durationSeconds);
  return { id: uuid(), createdAt: iso(), price, fullPrice: price, discount: 0, pickupFee: 0, pickupEtaMinutes: 2, hasAvailableDrivers: true, pricingModel: 'LEGACY', remoteSurcharge: 0, distanceMeters: trip.distanceMeters, durationSeconds: trip.durationSeconds, geometry: trip.geometry,
    expiresAt: iso(Date.now() + 300_000), currency: 'KGS', routeProvider: 'osrm', tariff };
}
const quotes = new Map<string, Json>();

function answer(method: string, path: string, query: URLSearchParams, body: Json): unknown {
  const trip = path.match(/^\/orders\/([0-9a-f-]{36})(?:\/(.+))?$/);
  if (trip) {
    const [, id, action] = trip, known = order?.id === id ? order : last?.id === id ? last : null;
    if (!known) throw new Refusal(404, 'Заказ не найден');
    if (!action) return view(known);
    if (action === 'nearby-drivers') return { drivers: others.filter(item => item.key !== asked).map(({ key, car: item }) => ({ key, latitude: item.at().latitude, longitude: item.at().longitude })),
      offer: others.filter(item => item.key === asked).map(({ key, car: item }) => ({ key, name: driver.name, rating: 4.9, carMake: driver.driverProfile.carMake, carColor: driver.driverProfile.carColor, latitude: item.at().latitude, longitude: item.at().longitude }))[0] ?? null };
    if (action === 'driver-location') return locationEvent() ?? { orderId: id, driverId: null, status: known.status, location: null };
    if (action === 'messages') return [];
    if (action === 'rating') { known.rating = body.score; return { score: body.score }; }
    if (action === 'coming') return view(known);
    return view(known);
  }
  switch (`${method} ${path}`) {
    case 'GET /config': return { currency: 'KGS', development: false, balanceTopupTelegramUrl: null };
    case 'GET /users/me': return user;
    case 'PATCH /users/me': return Object.assign(user, body);
    case 'GET /users/me/notifications': return { asOf: iso(), hasUnread: false, items: [] };
    case 'GET /orders/active': return order && view(order);
    case 'GET /orders/history': return history();
    case 'POST /orders/promotions': return { firstRide: null };
    case 'GET /tariffs': return query.get('kind') ? [] : TARIFFS;
    case 'POST /orders/quote': { const value = quote(body); quotes.set(value.id, { ...value, pickup: body.pickup, dropoff: body.dropoff }); return value; }
    case 'POST /orders/map-estimate': {
      const tariff = TARIFFS.find(item => item.id === body.tariffId)!, way = body.dropoff && route(body.pickup, body.dropoff);
      return { hasAvailableDrivers: true, pickupFee: 0, pickupEtaMinutes: 2, trip: way ? { durationMinutes: Math.max(1, Math.round(way.durationSeconds / 60)), price: priceOf(tariff, way.distanceMeters, way.durationSeconds), distanceMeters: way.distanceMeters, durationSeconds: way.durationSeconds, geometry: way.geometry } : null };
    }
    case 'POST /orders': {
      const value = quotes.get(body.quoteId); if (!value) throw new Refusal(409, 'Цена устарела');
      order = { id: uuid(), code: 'A7K2QX', status: 'SEARCHING', kind: 'RIDE', pickup: value.pickup, dropoff: value.dropoff, price: value.price, basePrice: value.price, fullPrice: value.price, discount: 0, paymentMethod: 'CASH', pricingModel: 'LEGACY', remoteSurcharge: 0,
        distanceMeters: value.distanceMeters, durationSeconds: value.durationSeconds, geometry: value.geometry, comment: body.comment ?? '', passenger: null, createdAt: iso(), updatedAt: iso(), driver: null, client: user, searchExpiresAt: iso(Date.now() + 600_000), tariff: value.tariff, routeProvider: 'osrm', assignmentId: null };
      return view(order);
    }
    case 'POST /routes': return route(body.pickup, body.dropoff, body.bearing);
    case 'GET /routes/map-features': return { features: [], generatedAt: iso() };
    case 'GET /places/reverse': {
      const at = { latitude: Number(query.get('latitude')), longitude: Number(query.get('longitude')) };
      const near = city.places.filter(place => /\d/.test(place.address)).reduce((best, place) => metres(place, at) < metres(best, at) ? place : best); return { ...at, address: near.address, category: 'building' };
    }
    case 'GET /places/search': {
      const text = words(query.get('q') ?? '').split(/\s+/), at = { latitude: Number(query.get('latitude')), longitude: Number(query.get('longitude')) };
      const seen = new Set<string>();
      return city.places.filter(place => { const all = words(`${place.name ?? ''} ${place.address}`); return text.every(part => all.includes(part)); }).sort((a, b) => Number(!!b.name) - Number(!!a.name) || metres(a, at) - metres(b, at)).map(spoken)
        .filter(item => !seen.has(item.address) && seen.add(item.address)).slice(0, 7);
    }
    case 'GET /support/config': return { phone: null, whatsapp: null, telegram: null };
    case 'GET /food/catalog': return { restaurants: [], paymentMethods: [], isDemo: false };
    case 'GET /content/banners': return { banners: [] };
    case 'GET /food/orders/history': case 'GET /food/orders/active-all': return [];
    case 'GET /food/orders/active': return null;
  }
  if (method !== 'GET') return { ok: true };
  console.warn('нет ответа', path);
  throw new Refusal(404, 'Раздела нет');
}

const API = 'https://film.invalid/api', browserFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith(API)) return browserFetch(input, init);
  await new Promise(resolve => setTimeout(resolve, 90)); // Обычная задержка мобильной связи.
  const { pathname, searchParams } = new URL(url), path = pathname.slice('/api'.length);
  const reply = (status: number, value: unknown) => new Response(JSON.stringify(value ?? null), { status, headers: { 'Content-Type': 'application/json' } });
  try { return reply(200, answer(init?.method ?? 'GET', path, searchParams, typeof init?.body === 'string' ? JSON.parse(init.body) : {})); }
  catch (error) { if (!(error instanceof Refusal)) console.error('подставной сервер:', path, String((error as Error).stack)); return reply(error instanceof Refusal ? error.status : 500, { message: (error as Error).message }); }
};

export function connectSocket(next: Socket, connected = true) { if (connected) { socket = next; next.setConnected(networkOnline()); } else if (socket === next) socket = null; }
export function startBackend(data: City) {
  city = data; graph = buildRoadGraph([city.pack])!;
  onNetwork(() => socket?.setConnected(networkOnline()));
  setInterval(() => {
    others.forEach(item => item.car.move(1));
    if (!order || !car || !order.driver) return;
    if (order.status !== 'ARRIVED') car.move(1);
    sequence++; version++; emit('driver:location', locationEvent()); // Приложение берёт только точку с большей версией.
  }, 1000);
}
