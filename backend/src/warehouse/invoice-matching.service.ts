import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { InvoicePreview } from './invoice-lines';
import { matchInvoiceLine, type MatchCatalogItem } from './invoice-matching';

/** «ОсОО «Юг Бакалея» (условное наименование)» и «Юг Бакалея» — один поставщик. */
export function supplierNameKey(name: string) {
  return name.toLowerCase().normalize('NFKC').replace(/ё/g, 'е').replace(/\([^)]*\)/gu, ' ')
    .replace(/(?<![\p{L}])(?:осоо|ооо|оао|зао|пао|ао|ип|чп|кх|фх|тоо|llc|ltd)(?![\p{L}])/giu, ' ')
    .replace(/[^\p{L}\d]+/gu, ' ').trim();
}

@Injectable()
export class InvoiceMatchingService {
  constructor(private readonly prisma: PrismaService) {}

  /** Дополняет распознанную накладную поставщиком и товарами заведения. Ничего не сохраняет. */
  async enrich(preview: InvoicePreview, supplierId?: string): Promise<InvoicePreview> {
    const [catalog, aliases, suppliers] = await Promise.all([
      this.prisma.ingredient.findMany({ where: { isActive: true, preparationMode: { not: 'virtual' } },
        select: { id: true, name: true, unitType: true } }),
      this.prisma.invoiceProductAlias.findMany({ select: { nameKey: true, supplierKey: true, ingredientId: true, hits: true } }),
      this.prisma.warehouseSupplier.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    ]);
    const printed = supplierNameKey(preview.supplier);
    const named = printed ? suppliers.filter(supplier => supplierNameKey(supplier.name) === printed) : [];
    const supplier = suppliers.find(entry => entry.id === supplierId) ?? (named.length === 1 ? named[0] : undefined);
    preview.supplierId = supplier?.id ?? null;
    for (const line of preview.lines) line.match = matchInvoiceLine(line, catalog as MatchCatalogItem[], aliases, supplier?.id ?? '');
    return preview;
  }
}
