import { Prisma } from '@prisma/client';

export function goodsVariantSalePrice(price: Prisma.Decimal, discountType: string, discount: Prisma.Decimal) {
  if (discountType === 'percent') return Prisma.Decimal.max(0, price.mul(new Prisma.Decimal(100).sub(discount)).div(100));
  if (discountType === 'fixed') return Prisma.Decimal.max(0, price.sub(discount));
  return price;
}
