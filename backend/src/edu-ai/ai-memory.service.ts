import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { AiActor } from './ai-access';
import { normName } from './ai-text';

const MAX_MEMORIES = 30;
const MAX_CHARS = 300;

/** Что пользователь попросил помнить. Записи — его пожелания к ответам: видит, добавляет и удаляет их только он. */
@Injectable()
export class AiMemoryService {
  constructor(private readonly prisma: PrismaService) {}

  list(actor: AiActor) {
    return this.prisma.aiMemory.findMany({ where: { cafeId: actor.cafeId!, userId: actor.id }, orderBy: { createdAt: 'asc' }, take: MAX_MEMORIES, select: { id: true, text: true, createdAt: true } });
  }

  async remember(actor: AiActor, value: string) {
    const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);
    if (!text) throw new ConflictException('Нечего запоминать: текст пустой.');
    const own = await this.list(actor);
    const twin = own.find((item) => normName(item.text) === normName(text));
    if (twin) return twin;
    if (own.length >= MAX_MEMORIES) throw new ConflictException(`Запомнить можно до ${MAX_MEMORIES} записей. Удалите ненужные в окне «Память».`);
    return this.prisma.aiMemory.create({ data: { cafeId: actor.cafeId!, userId: actor.id, text }, select: { id: true, text: true, createdAt: true } });
  }

  async forget(actor: AiActor, id: string) {
    const own = await this.prisma.aiMemory.findFirst({ where: { id, cafeId: actor.cafeId!, userId: actor.id }, select: { id: true, text: true } });
    if (!own) throw new NotFoundException('Такой записи в памяти нет');
    await this.prisma.aiMemory.deleteMany({ where: { id: own.id, cafeId: actor.cafeId!, userId: actor.id } });
    return own;
  }
}
