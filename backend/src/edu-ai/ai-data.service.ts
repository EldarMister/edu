import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { aiCapabilities, type AiActor } from './ai-access';
import { compileQuery, DataQueryError, type DataQuery } from './ai-datasets';
import { resolvePeriod } from './ai-reports.service';
import { runSandbox, SandboxError } from './ai-sandbox';
import type { AiPeriod } from './ai-tools';
import type { AiLink, AiReportColumn, AiReportView } from './ai-types';

type Row = Record<string, string | number | boolean | null>;
interface Stored { rows: unknown; columns: AiReportColumn[] | null; period: string | null; link: AiLink; truncated: boolean }

/** Сколько строк модель видит сама. Остальные доступны ей в calculate и пользователю в show_table. */
const VISIBLE_ROWS = 50;
const CELL_CHARS = 160;
const RESULT_CHARS = 9_000;
const TABLE_ROWS = 200;
const QUERY_TIMEOUT_MS = 8_000;

const DAY = 24 * 60 * 60 * 1000;
const next = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
const round = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const clip = (value: unknown) => (typeof value === 'string' && value.length > CELL_CHARS ? `${value.slice(0, CELL_CHARS)}…` : value);

/** Данные одного ответа помощника: результаты запросов (q1, q2…) и расчётов (r1, r2…) до конца ответа. */
export class AiWorkspace {
  readonly stored = new Map<string, Stored>();
  private queries = 0;
  private results = 0;
  last: Stored | null = null;
  /** Сколько строк данных заведения получено за этот ответ. */
  facts = 0;

  save(kind: 'q' | 'r', value: Stored) {
    const name = `${kind}${kind === 'q' ? ++this.queries : ++this.results}`;
    this.stored.set(name, value);
    if (kind === 'q') this.last = value;
    return name;
  }
}

/** Чтение данных заведения и расчёты над ними. Только чтение: запрос идёт в транзакции READ ONLY с пределом времени. */
@Injectable()
export class AiDataService {
  constructor(private readonly prisma: PrismaService) {}

  async query(actor: AiActor, workspace: AiWorkspace, args: Record<string, unknown>, now = new Date()) {
    const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
    const period = text(args.period) as AiPeriod | null;
    const range = period || text(args.from) || text(args.to) ? resolvePeriod(period ?? 'custom', text(args.from), text(args.to), now, 3700) : null;
    const compiled = compileQuery(args as unknown as DataQuery, aiCapabilities(actor), actor.cafeId!, range ? { from: range.from, toExclusive: next(range.to) } : null);
    const found = await this.read(compiled.sql);
    const total = found.length ? Number(found[0].__total) : 0;
    const rows = found.map((row) => Object.fromEntries(compiled.columns.map(({ key }) => [key, row[key] ?? null])) as Row);
    const label = !compiled.dataset.time ? 'На текущий момент' : range?.label ?? 'За всё время';
    const truncated = total > rows.length;
    const name = workspace.save('q', { rows, columns: compiled.columns, period: label, link: compiled.dataset.link, truncated });
    // Итоги по числовым колонкам считает сервер: для простого вопроса отдельный расчёт не нужен.
    const totals = Object.fromEntries(compiled.columns.filter((column) => column.kind === 'money' || column.kind === 'number').flatMap(({ key }) => {
      const values = rows.map((row) => row[key]).filter((value): value is number => typeof value === 'number');
      if (!values.length || /(^|_)(number|hour|weekday)$/.test(key)) return [];
      const sum = values.reduce((left, right) => left + right, 0);
      return [[key, { sum: round(sum), avg: round(sum / values.length), min: values.reduce((a, b) => Math.min(a, b)), max: values.reduce((a, b) => Math.max(a, b)) }]];
    }));
    return {
      result: name, dataset: compiled.dataset.title, period: label, totalRows: total, rowsSaved: rows.length, rowsShownToYou: Math.min(rows.length, VISIBLE_ROWS),
      columns: compiled.columns.map(({ key }) => key), rows: rows.slice(0, VISIBLE_ROWS).map((row) => compiled.columns.map(({ key }) => clip(row[key]))), totals,
      ...(truncated ? { warning: `Сохранены только ${rows.length} строк из ${total}: totals и расчёты по ним неполные. Сгруппируй данные или сузь период.` } : {}),
      ...(rows.length ? {} : { note: 'Строк нет. Проверь период и фильтры, прежде чем говорить, что данных нет.' }),
    };
  }

  private async read(sql: Prisma.Sql): Promise<(Row & { __total: number })[]> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        await tx.$executeRawUnsafe(`SET LOCAL statement_timeout = ${QUERY_TIMEOUT_MS}`);
        return tx.$queryRaw<(Row & { __total: number })[]>(sql);
      }, { timeout: QUERY_TIMEOUT_MS + 4_000, maxWait: 5_000 });
    } catch (error) {
      if (error instanceof Error && /statement timeout|57014|expired transaction|Transaction already closed/i.test(error.message)) {
        throw new DataQueryError('Запрос выполняется слишком долго. Сузь период или сгруппируй данные.');
      }
      throw error;
    }
  }

  async calculate(workspace: AiWorkspace, args: Record<string, unknown>) {
    const data = Object.fromEntries([...workspace.stored].map(([name, value]) => [name, value.rows]));
    let value: unknown;
    try { value = await runSandbox(String(args.code ?? ''), data); } catch (error) {
      if (error instanceof SandboxError) throw new DataQueryError(`Расчёт не выполнен: ${error.message}`);
      throw error;
    }
    const name = workspace.save('r', { rows: value, columns: null, period: workspace.last?.period ?? null, link: workspace.last?.link ?? { label: 'Открыть статистику', href: '?section=stats' },
      truncated: [...workspace.stored.values()].some((item) => item.truncated) });
    const json = JSON.stringify(value);
    return json.length <= RESULT_CHARS ? { result: name, value }
      : { result: name, partial: json.slice(0, RESULT_CHARS), note: 'Результат показан тебе не целиком, но сохранён весь: его можно использовать в calculate и show_table.' };
  }

  /** Таблица для пользователя из уже полученных данных: цифры берёт сервер, модель называет только колонки. */
  table(workspace: AiWorkspace, args: Record<string, unknown>): AiReportView {
    const stored = workspace.stored.get(String(args.source ?? ''));
    if (!stored) throw new DataQueryError(`Нет результата «${String(args.source ?? '')}». Есть: ${[...workspace.stored.keys()].join(', ') || 'ничего — сначала вызови query_data'}.`);
    const rows = Array.isArray(stored.rows) ? stored.rows.filter((row): row is Record<string, unknown> => !!row && typeof row === 'object' && !Array.isArray(row)) : [];
    if (!rows.length) throw new DataQueryError('Показать можно только список строк-объектов. Верни из calculate массив объектов.');
    const wanted = (Array.isArray(args.columns) ? args.columns : []) as { key?: unknown; label?: unknown; kind?: unknown }[];
    const known = new Set(rows.slice(0, 200).flatMap((row) => Object.keys(row)));
    const columns: AiReportColumn[] = (wanted.length ? wanted : stored.columns ?? [...known].map((key) => ({ key }))).slice(0, 12).map((column) => {
      const key = String(column.key ?? '');
      if (!known.has(key)) throw new DataQueryError(`Колонки «${key}» нет в результате. Есть: ${[...known].join(', ')}.`);
      const kind = String((column as { kind?: unknown }).kind ?? '');
      return { key, label: String((column as { label?: unknown }).label ?? key).slice(0, 60),
        kind: (['text', 'money', 'number', 'percent', 'date'].includes(kind) ? kind : 'text') as AiReportColumn['kind'] };
    });
    const value = (item: unknown): string | number | null => item == null ? null : typeof item === 'number' ? (Number.isFinite(item) ? item : null)
      : typeof item === 'boolean' ? (item ? 'Да' : 'Нет') : typeof item === 'string' ? item.slice(0, 300) : JSON.stringify(item).slice(0, 300);
    const limit = Math.min(TABLE_ROWS, Math.max(1, Math.round(Number(args.limit) || 50)));
    const shown = rows.slice(0, limit).map((row) => Object.fromEntries(columns.map(({ key }) => [key, value(row[key])])));
    const totals = ((Array.isArray(args.totals) ? args.totals : []) as { label?: unknown; column?: unknown }[]).slice(0, 6).flatMap(({ label, column }) => {
      const target = columns.find(({ key }) => key === column);
      if (!target || (target.kind !== 'money' && target.kind !== 'number')) return [];
      return [{ label: String(label ?? target.label).slice(0, 60), value: round(rows.reduce((sum, row) => sum + (typeof row[target.key] === 'number' ? row[target.key] as number : 0), 0)), kind: target.kind }];
    });
    const chart = args.chart && typeof args.chart === 'object' ? args.chart as { type?: unknown; x?: unknown; y?: unknown } : null;
    const x = columns.find(({ key }) => key === chart?.x), y = columns.find(({ key, kind }) => key === chart?.y && kind !== 'text' && kind !== 'date');
    return {
      kind: 'custom', title: String(args.title ?? 'Таблица').slice(0, 120), period: stored.period, filters: [], currency: 'сом', timezone: 'Бишкек (UTC+6)',
      columns, rows: shown, totals, totalRows: rows.length,
      gaps: stored.truncated ? ['Данных больше, чем помещается в один расчёт: показана часть, итоги неполные.'] : [], link: stored.link,
      ...(x && y && shown.length > 1 ? { chart: { type: chart!.type === 'line' ? 'line' as const : 'bar' as const, x: x.key, y: y.key } } : {}),
    };
  }
}
