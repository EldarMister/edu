import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OrderItemStatus, OrderStatus, Prisma } from '@prisma/client';
import type { AuthUser } from '../common/decorators/current-user.decorator';
import { seesAllOrders } from '../common/workspace-access';
import { PrismaService } from '../prisma/prisma.service';
import { SERVER_EVENTS } from '../realtime/events';
import { EventsGateway } from '../realtime/events.gateway';
import type { PrintDocumentDto } from '../receipt-prints/receipt-document';
import { QR_ORDER_COMMENT } from '../tts/kitchen-voice';
import { stationCatalog, stationIdOf, stationRecordId } from './preparation-stations';
import {
  buildKitchenTicket, repeatedTicket, ticketDetails, ticketDishName, ticketPlace, ticketWords, type TicketContent, type TicketWords,
} from './kitchen-ticket-document';

/** An order older than this is not sent to the kitchen on paper any more: the printer was off for too long. */
const FRESH_MS = 3 * 60 * 60_000;
/** The program took the ticket and never said it was printed: it is given out again, marked «ПОВТОР». */
const RETRY_MS = 60_000;
/** Changes are looked for from the last question back by this much: a long transaction may have ended after it. */
const OVERLAP_MS = 2 * 60_000;
const ASKED_EVERY_MS = 30_000;
const KEEP_MS = 3 * 24 * 60 * 60_000;

const DONE: readonly OrderItemStatus[] = [OrderItemStatus.ready, OrderItemStatus.served];

const orderForTicket = {
  table: { select: { number: true, hall: { select: { name: true } } } },
  waiter: { select: { name: true } },
  items: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], include: { ticketLine: true, setComponents: { orderBy: { sortOrder: 'asc' } } } },
} satisfies Prisma.OrderInclude;
type TicketOrder = Prisma.OrderGetPayload<{ include: typeof orderForTicket }>;
interface Station { id: string; name: string; mode: string; since: Date; askedAt: Date | null }

/**
 * Paper tickets for the cooks. The printing program asks for them by itself: the server compares the orders with what the
 * earlier tickets have told (`KitchenTicketLine`) and writes a ticket about the difference only — new dishes, a cancelled
 * one, a changed comment, another table. A ticket is given out until the program says it came out of the printer.
 */
@Injectable()
export class KitchenTicketsService {
  constructor(private readonly prisma: PrismaService, private readonly events: EventsGateway) {}

  async take(user: AuthUser, wanted: string[]) {
    const cafeId = this.cafeId(user);
    const stations = (await this.stations(this.prisma, cafeId)).filter(({ id }) => wanted.includes(id));
    if (!stations.length) return [];
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, cafeId);
      const now = Date.now();
      const t = await this.words(tx, cafeId);
      await this.writeChanges(tx, cafeId, stations, t, now);
      const waiting = await tx.kitchenTicket.findMany({
        where: {
          cafeId, station: { in: stations.map(({ id }) => id) }, printedAt: null, createdAt: { gte: new Date(now - FRESH_MS) },
          OR: [{ takenAt: null }, { takenAt: { lt: new Date(now - RETRY_MS) } }],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      if (waiting.length) await tx.kitchenTicket.updateMany({ where: { id: { in: waiting.map(({ id }) => id) } }, data: { takenAt: new Date(now) } });
      return waiting.map(({ id, station, orderNumber, document, takenAt }) => {
        const ticket = document as unknown as PrintDocumentDto;
        return { id, station, orderNumber, document: takenAt ? repeatedTicket(ticket, t) : ticket };
      });
    }, { timeout: 15_000 });
  }

  async printed(user: AuthUser, id: string) {
    const cafeId = this.cafeId(user);
    await this.prisma.kitchenTicket.updateMany({ where: { id, cafeId, printedAt: null }, data: { printedAt: new Date() } });
    return { ok: true };
  }

  /** «Повторить бегунок» on the till: the whole order as it is now, for every station that works with tickets. */
  async repeat(user: AuthUser, orderId: string) {
    const cafeId = this.cafeId(user);
    const count = await this.prisma.$transaction(async (tx) => {
      await this.lock(tx, cafeId);
      const order = await tx.order.findFirst({ where: { id: orderId, cafeId }, include: orderForTicket });
      if (!order) throw new NotFoundException('Заказ не найден');
      if (order.waiterId !== user.id && !seesAllOrders(user)) throw new ForbiddenException('Это не ваш заказ');
      const t = await this.words(tx, cafeId);
      let written = 0;
      for (const station of await this.stations(tx, cafeId)) {
        const items = order.items.filter((item) => item.prepStation === station.id && this.alive(item.status));
        if (!items.length) continue;
        written++;
        await this.write(tx, cafeId, order, station, t, {
          // The first ticket may still be waiting for the program: then this one is the first.
          repeat: items.some(({ ticketLine }) => ticketLine), more: false, added: items.map((item) => this.dish(item, order, t)),
        });
        for (const item of items) await this.tell(tx, cafeId, order, item, t);
      }
      return written;
    }, { timeout: 15_000 });
    if (!count) throw new BadRequestException('В заказе нет блюд, которые печатаются бегунком');
    this.events.emitToReceiptPrinters(SERVER_EVENTS.KITCHEN_TICKETS_CHANGED, { cafeId });
    return { count };
  }

  private async writeChanges(tx: Prisma.TransactionClient, cafeId: string, stations: Station[], t: TicketWords, now: number) {
    const from = Math.max(now - FRESH_MS, Math.min(...stations.map(({ since, askedAt }) => (askedAt ? askedAt.getTime() - OVERLAP_MS : since.getTime()))));
    const orders = await tx.order.findMany({
      where: {
        cafeId, updatedAt: { gte: new Date(from) }, status: { not: OrderStatus.draft },
        items: { some: { prepStation: { in: stations.map(({ id }) => id) } } },
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: orderForTicket,
    });
    for (const order of orders) for (const station of stations) await this.compare(tx, cafeId, order, station, t, now);
    const due = stations.filter(({ askedAt }) => !askedAt || now - askedAt.getTime() >= ASKED_EVERY_MS);
    if (due.length) {
      await tx.preparationStation.updateMany({ where: { cafeId, id: { in: due.map(({ id }) => stationRecordId(cafeId, id)) } }, data: { ticketsAskedAt: new Date(now) } });
      await tx.kitchenTicket.deleteMany({ where: { cafeId, createdAt: { lt: new Date(now - KEEP_MS) } } });
    }
  }

  private async compare(tx: Prisma.TransactionClient, cafeId: string, order: TicketOrder, station: Station, t: TicketWords, now: number) {
    const items = order.items.filter((item) => item.prepStation === station.id);
    const place = ticketPlace(order, t);
    const comment = this.orderComment(order);
    const oldest = Math.max(station.since.getTime(), now - FRESH_MS);
    const added: TicketOrder['items'] = [], told: TicketOrder['items'] = [];
    const content: Partial<TicketContent> = { removed: [], changed: [] };
    const moved: TicketOrder['items'] = [];
    let from = '';
    for (const item of items) {
      const line = item.ticketLine;
      const alive = this.alive(item.status);
      if (!line) {
        // The cook with a tablet has finished the dish already: a ticket would only confuse him.
        const late = station.mode === 'both' && DONE.includes(item.status);
        if (alive && !late && item.createdAt.getTime() >= oldest) added.push(item);
        continue;
      }
      if (item.status === OrderItemStatus.rejected || (!alive && !line.quantity)) continue;
      const quantity = alive ? item.quantity : 0;
      // Nothing to tell about a dish that is cooked or on the table.
      const silent = DONE.includes(item.status);
      const dish = this.dish(item, order, t);
      const before = { quantity: line.quantity, details: line.details, place: line.place, comment: line.orderComment };
      if (before.quantity === quantity && (!alive || (before.details === dish.details && before.place === place && before.comment === comment))) continue;
      told.push(item);
      if (silent) continue;
      if (before.quantity > quantity) content.removed!.push({ name: dish.name, quantity: before.quantity - quantity, details: before.details });
      if (!alive) continue;
      if (before.details !== dish.details) content.changed!.push(dish);
      if (before.place !== place) { moved.push(item); from = before.place; }
      if (before.comment !== comment) content.commentChanged = true;
    }
    if (moved.length) content.moved = { from, dishes: moved.map((item) => this.dish(item, order, t)) };
    content.added = added.map((item) => this.dish(item, order, t));
    if (content.added.length || content.removed!.length || content.changed!.length || content.moved || content.commentChanged) {
      await this.write(tx, cafeId, order, station, t, content);
    }
    for (const item of [...added, ...told]) await this.tell(tx, cafeId, order, item, t);
  }

  private write(tx: Prisma.TransactionClient, cafeId: string, order: TicketOrder, station: Station, t: TicketWords, content: Partial<TicketContent>) {
    const document = buildKitchenTicket({
      station: station.name, orderNumber: order.orderNumber, place: ticketPlace(order, t), waiter: order.waiter?.name, comment: this.orderComment(order),
      more: order.items.some((item) => item.prepStation === station.id && item.ticketLine !== null),
      added: [], removed: [], changed: [], moved: null, commentChanged: false, ...content,
    }, t);
    return tx.kitchenTicket.create({ data: {
      cafeId, orderId: order.id, station: station.id, orderNumber: order.orderNumber, document: document as unknown as Prisma.InputJsonValue,
    } });
  }

  /** The cook knows about the dish what the ticket has just said. */
  private tell(tx: Prisma.TransactionClient, cafeId: string, order: TicketOrder, item: TicketOrder['items'][number], t: TicketWords) {
    const data = {
      quantity: this.alive(item.status) ? item.quantity : 0, details: this.dish(item, order, t).details,
      place: ticketPlace(order, t), orderComment: this.orderComment(order),
    };
    return tx.kitchenTicketLine.upsert({ where: { orderItemId: item.id }, create: { orderItemId: item.id, cafeId, ...data }, update: data });
  }

  private dish(item: TicketOrder['items'][number], order: TicketOrder, t: TicketWords) {
    return { name: ticketDishName(item), quantity: item.quantity, details: ticketDetails(item, order, t) };
  }

  private alive(status: OrderItemStatus) {
    return status !== OrderItemStatus.cancelled && status !== OrderItemStatus.rejected;
  }

  private orderComment(order: { comment: string | null }) {
    const comment = order.comment?.trim() ?? '';
    return comment === QR_ORDER_COMMENT ? '' : comment;
  }

  private async stations(db: Pick<Prisma.TransactionClient, 'preparationStation'>, cafeId: string): Promise<Station[]> {
    const records = await db.preparationStation.findMany({
      where: { cafeId, orderMode: { not: 'screen' }, ticketsSince: { not: null } },
      select: { id: true, name: true, isActive: true, orderMode: true, ticketsSince: true, ticketsAskedAt: true },
    });
    const names = new Map(stationCatalog(records, cafeId).map(({ id, name }) => [id, name]));
    return records.map((record) => {
      const id = stationIdOf(cafeId, record.id);
      return { id, name: names.get(id) ?? record.name, mode: record.orderMode, since: record.ticketsSince!, askedAt: record.ticketsAskedAt };
    });
  }

  private async words(tx: Prisma.TransactionClient, cafeId: string) {
    return ticketWords((await tx.settings.findFirst({ where: { cafeId }, select: { receiptLanguage: true } }))?.receiptLanguage);
  }

  private async lock(tx: Prisma.TransactionClient, cafeId: string) {
    await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`kitchen-tickets:${cafeId}`}))) AS ticket_lock`;
  }

  private cafeId(user: AuthUser) {
    if (!user.cafeId) throw new BadRequestException('Заведение не назначено');
    return user.cafeId;
  }
}
