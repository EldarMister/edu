/** The Bishkek calendar day of a moment (YYYY-MM-DD), as the server counts it. */
export function bishkekDay(value: string | Date) {
  return new Date(new Date(value).getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** A waiter asks for a refund only for an order of today, by when it was closed (the server checks it too). */
export function isWaiterRefundDay(order: { closedAt?: string | null; createdAt: string }, now: Date = new Date()) {
  return bishkekDay(order.closedAt ?? order.createdAt) === bishkekDay(now);
}
