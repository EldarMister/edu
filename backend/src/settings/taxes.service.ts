import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { MenuTax, MenuTaxType, Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { AuditService, type AuditActor } from '../audit/audit.service';
import { AuditAction, AuditEntity } from '../audit/audit.constants';
import { PrismaService } from '../prisma/prisma.service';
import type { RefundTaxReversal } from '../orders/order-refund-plan';
import { getCafeId } from '../tenant/tenant-context';
import { warehouseDateRange } from '../warehouse/report-range';
import { SaveTaxDto, TaxListQuery, type TaxReportKind, type TaxReportOperation, TaxReportQuery } from './taxes.dto';

const typeLabels: Record<MenuTaxType, string> = { vat: 'Добавленная стоимость', turnover: 'С оборота' };
const operationLabels: Record<TaxReportOperation, string> = {
  fiscal: 'Продажи с фискальным чеком', nonFiscal: 'Продажи без фискального чека',
  fiscalReversal: 'Возвраты с чеком ККМ', nonFiscalReversal: 'Возвраты без чека ККМ',
};
const columns = { name: 'Название', rate: 'Процент', type: 'Тип' } as const;
const unspecifiedName = 'Налог не указан';
const reportKind = (operation: TaxReportOperation): TaxReportKind =>
  operation === 'fiscal' || operation === 'nonFiscal' ? operation : 'reversal';
type ReportRow = {
  taxId: string | null; name: string; rate: number | null; type: MenuTaxType | null; kind: TaxReportKind | 'all';
  operation: TaxReportOperation | null;
  salesAmount: Prisma.Decimal; amount: Prisma.Decimal;
};

function workbook(title: string, headers: string[], rows: (string | number)[][], widths: number[]) {
  const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
  sheet['!cols'] = widths.map((wch) => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, title);
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

@Injectable()
export class TaxesService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  list(query: TaxListQuery = {}) {
    const search = query.search?.trim();
    return this.prisma.menuTax.findMany({
      where: {
        cafeId: getCafeId() ?? null, type: query.type, rate: query.rate,
        ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
      },
      select: { id: true, name: true, type: true, rate: true },
      orderBy: query.sortBy === 'rate'
        ? [{ rate: query.sort ?? 'asc' }, { name: 'asc' }, { id: 'asc' }]
        : [{ name: query.sort ?? 'asc' }, { id: 'asc' }],
    });
  }

  async save(dto: SaveTaxDto, actor: AuditActor, id?: string) {
    const cafeId = getCafeId() ?? null;
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('Укажите название налога');
    const before = id ? await this.find(id) : null;
    const data = { name, rate: dto.rate, type: dto.type };
    const saved = id
      ? await this.prisma.menuTax.update({ where: { id, cafeId }, data })
      : await this.prisma.menuTax.create({ data: { ...data, cafeId } });
    await this.log(actor, saved, before ? 'изменил' : 'добавил', before, saved);
    return saved;
  }

  async remove(id: string, actor: AuditActor) {
    const before = await this.find(id);
    try {
      await this.prisma.menuTax.delete({ where: { id, cafeId: getCafeId() ?? null } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new ConflictException('Налог используется в меню. Сначала измените его в позициях и категориях.');
      }
      throw error;
    }
    await this.log(actor, before, 'удалил', before, null);
    return { ok: true };
  }

  async exportList(query: TaxListQuery) {
    const selected = (query.columns ?? 'name,rate,type').split(',');
    if (selected.some((key) => !Object.prototype.hasOwnProperty.call(columns, key)) || new Set(selected).size !== selected.length) {
      throw new BadRequestException('Укажите допустимые столбцы налогов без повторов');
    }
    const keys = selected as (keyof typeof columns)[];
    const taxes = await this.list(query);
    return workbook('Налоги', keys.map((key) => columns[key]), taxes.map((tax) => {
      const values = { name: tax.name, rate: tax.rate.toNumber(), type: typeLabels[tax.type] };
      return keys.map((key) => values[key]);
    }), keys.map((key) => key === 'rate' ? 14 : 28));
  }

  async report(query: TaxReportQuery) {
    const range = warehouseDateRange(query.from, query.to);
    const cafeId = getCafeId() ?? null;
    const where: Prisma.OrderTaxWhereInput = { cafeId };
    if (range) where.OR = [{ soldAt: range }, { reversedAt: range }];
    const search = query.search?.trim().toLocaleLowerCase('ru');
    const matchesName = (name: string) => !search || name.toLocaleLowerCase('ru').includes(search);
    const matchesOperation = (operation: TaxReportOperation) =>
      !query.kind || query.kind === operation || query.kind === reportKind(operation);
    const includesRefunds = matchesOperation('fiscalReversal') || matchesOperation('nonFiscalReversal');
    const includesUntaxed = matchesName(unspecifiedName);
    const includesUntaxedSales = includesUntaxed && (matchesOperation('fiscal') || matchesOperation('nonFiscal'));
    const [entries, refunds, untaxedSales] = await Promise.all([
      this.prisma.orderTax.findMany({
        where, select: { taxId: true, name: true, rate: true, type: true, salesAmount: true, amount: true,
          fiscalizedAt: true, soldAt: true, reversedAt: true },
      }),
      includesRefunds ? this.prisma.orderRefund.findMany({
        where: { cafeId, status: 'approved', decidedAt: range },
        select: { taxReversals: true, untaxedSalesAmount: true, fiscalRefundReference: true },
      }) : [],
      includesUntaxedSales ? this.prisma.order.findMany({
        where: { cafeId, status: 'paid', closedAt: { not: null, ...range }, untaxedSale: { isNot: null },
          fiscalizedAt: query.kind === 'fiscal' ? { not: null } : query.kind === 'nonFiscal' ? null : undefined },
        select: { fiscalizedAt: true, untaxedSale: { select: { salesAmount: true } } },
      }) : [],
    ]);
    const inRange = (date: Date | null) => date != null
      && (!range?.gte || date >= range.gte) && (!range?.lte || date <= range.lte);
    const grouped = new Map<string, ReportRow>();
    function add(entry: { taxId: string; name: string; type: MenuTaxType; rate: Prisma.Decimal;
      salesAmount: Prisma.Decimal; amount: Prisma.Decimal }, operation: TaxReportOperation) {
      if (!matchesOperation(operation) || !matchesName(entry.name)) return;
      const kind = reportKind(operation);
      const sign = kind === 'reversal' ? -1 : 1;
      const rate = entry.rate.toNumber();
      const key = JSON.stringify([entry.taxId, entry.name, rate, entry.type, operation]);
      const row = grouped.get(key);
      const salesAmount = entry.salesAmount.mul(sign);
      const amount = entry.amount.mul(sign);
      grouped.set(key, {
        taxId: entry.taxId, name: entry.name, rate, type: entry.type, kind, operation,
        salesAmount: row ? row.salesAmount.add(salesAmount) : salesAmount,
        amount: row ? row.amount.add(amount) : amount,
      });
    }
    for (const entry of entries) {
      if (inRange(entry.soldAt)) add(entry, entry.fiscalizedAt ? 'fiscal' : 'nonFiscal');
      if (inRange(entry.reversedAt)) add(entry, 'nonFiscalReversal');
    }
    let untaxedTotal = new Prisma.Decimal(0);
    let hasUntaxedOperations = false;
    for (const order of untaxedSales) {
      if (!order.untaxedSale || !matchesOperation(order.fiscalizedAt ? 'fiscal' : 'nonFiscal')) continue;
      untaxedTotal = untaxedTotal.add(order.untaxedSale.salesAmount);
      hasUntaxedOperations = true;
    }
    for (const refund of refunds) {
      const reference = refund.fiscalRefundReference?.trim();
      const operation = reference && !reference.startsWith('MOCK-') ? 'fiscalReversal' : 'nonFiscalReversal';
      for (const entry of refund.taxReversals as RefundTaxReversal[]) {
        add({ ...entry, rate: new Prisma.Decimal(entry.rate), salesAmount: new Prisma.Decimal(entry.salesAmount),
          amount: new Prisma.Decimal(entry.amount) }, operation);
      }
      if (includesUntaxed && matchesOperation(operation) && refund.untaxedSalesAmount?.gt(0)) {
        untaxedTotal = untaxedTotal.sub(refund.untaxedSalesAmount);
        hasUntaxedOperations = true;
      }
    }
    if (hasUntaxedOperations) {
      const operation = query.kind && query.kind !== 'reversal' ? query.kind : null;
      grouped.set(unspecifiedName, {
        taxId: null, name: unspecifiedName, rate: null, type: null, operation,
        kind: operation ? reportKind(operation) : query.kind === 'reversal' ? 'reversal' : 'all',
        salesAmount: untaxedTotal, amount: new Prisma.Decimal(0),
      });
    }
    const sort = query.sort ?? 'name';
    return Array.from(grouped.values()).sort((a, b) => {
      if (sort === 'rate' && (a.rate == null || b.rate == null)) {
        return Number(a.rate == null) - Number(b.rate == null);
      }
      const order = sort === 'name' ? a.name.localeCompare(b.name, 'ru')
        : sort === 'rate' ? (a.rate ?? 0) - (b.rate ?? 0) : a[sort].comparedTo(b[sort]);
      return order * (query.direction === 'desc' ? -1 : 1);
    });
  }

  async exportReport(query: TaxReportQuery) {
    const rows = await this.report(query);
    const data = rows.map((row) => [
      row.name, row.rate ?? '—', row.type ? typeLabels[row.type] : '—',
      row.operation ? operationLabels[row.operation] : row.kind === 'reversal' ? 'Все возвраты' : 'Все операции',
      row.salesAmount.toNumber(), row.amount.toNumber(),
    ]);
    if (rows.length) {
      let salesTotal = new Prisma.Decimal(0);
      let taxTotal = new Prisma.Decimal(0);
      for (const row of rows) {
        salesTotal = salesTotal.add(row.salesAmount);
        taxTotal = taxTotal.add(row.amount);
      }
      data.push(['Итого по строкам отчёта', '', '', '', salesTotal.toNumber(), taxTotal.toNumber()]);
    }
    return workbook('Налоги с продаж', ['Название', 'Процент', 'Тип', 'Операция', 'Сумма продаж', 'Сумма налога'],
      data, [28, 14, 25, 31, 18, 18]);
  }

  private async find(id: string) {
    const tax = await this.prisma.menuTax.findFirst({ where: { id, cafeId: getCafeId() ?? null } });
    if (!tax) throw new NotFoundException('Налог не найден');
    return tax;
  }

  private log(actor: AuditActor, tax: MenuTax, action: string, before: MenuTax | null, after: MenuTax | null) {
    const snapshot = (row: MenuTax) => ({ name: row.name, rate: row.rate.toNumber(), type: row.type });
    return this.audit.log({
      actor, actionType: AuditAction.SETTINGS_UPDATED, entityType: AuditEntity.SETTINGS, entityId: tax.id,
      description: `${actor.name ?? 'Сотрудник'} ${action} налог «${tax.name}»`,
      oldValue: before ? snapshot(before) : undefined, newValue: after ? snapshot(after) : undefined,
    });
  }
}
