import { Injectable } from '@nestjs/common';
import { Dict, DictItem, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class DictRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(): Promise<Array<Dict & { _count: { items: number } }>> {
    return this.prisma.dict.findMany({
      orderBy: { code: 'asc' },
      include: { _count: { select: { items: true } } },
    });
  }

  findById(id: string): Promise<Dict | null> {
    return this.prisma.dict.findUnique({ where: { id } });
  }

  findByCode(code: string): Promise<(Dict & { items: DictItem[] }) | null> {
    return this.prisma.dict.findUnique({
      where: { code },
      include: { items: { orderBy: [{ sortOrder: 'asc' }, { itemKey: 'asc' }] } },
    });
  }

  /** 管理视角：按字典 id 取全部明细（含停用项），按其排序 */
  findItemsByDictId(dictId: string): Promise<DictItem[]> {
    return this.prisma.dictItem.findMany({
      where: { dictId },
      orderBy: [{ sortOrder: 'asc' }, { itemKey: 'asc' }],
    });
  }

  create(data: Prisma.DictCreateInput): Promise<Dict> {
    return this.prisma.dict.create({ data });
  }

  update(id: string, data: Prisma.DictUpdateInput): Promise<Dict> {
    return this.prisma.dict.update({ where: { id }, data });
  }

  remove(id: string): Promise<Dict> {
    return this.prisma.dict.delete({ where: { id } });
  }

  findItemById(id: string): Promise<DictItem | null> {
    return this.prisma.dictItem.findUnique({ where: { id } });
  }

  createItem(data: Prisma.DictItemUncheckedCreateInput): Promise<DictItem> {
    return this.prisma.dictItem.create({ data });
  }

  updateItem(id: string, data: Prisma.DictItemUpdateInput): Promise<DictItem> {
    return this.prisma.dictItem.update({ where: { id }, data });
  }

  removeItem(id: string): Promise<DictItem> {
    return this.prisma.dictItem.delete({ where: { id } });
  }

  countItems(dictId: string): Promise<number> {
    return this.prisma.dictItem.count({ where: { dictId } });
  }
}