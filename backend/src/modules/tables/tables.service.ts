import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Table } from '@prisma/client';
import { randomBytes } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateFloorDto } from './dto/create-floor.dto';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateFloorDto } from './dto/update-floor.dto';
import { UpdateTableDto } from './dto/update-table.dto';

function generateQrToken(): string {
  return randomBytes(16).toString('hex');
}

function serializeTable(table: Table, includeQrToken: boolean) {
  const base = {
    id: table.id,
    restaurantId: table.restaurantId,
    floorId: table.floorId,
    label: table.label,
    capacity: table.capacity,
    shape: table.shape,
    posX: Number(table.posX),
    posY: Number(table.posY),
    width: Number(table.width),
    height: Number(table.height),
    status: table.status,
    statusChangedAt: table.statusChangedAt,
    currentSessionId: table.currentSessionId,
    assignedWaiterId: table.assignedWaiterId,
    isActive: table.isActive,
  };

  if (includeQrToken) {
    return { ...base, qrToken: table.qrToken };
  }

  return base;
}

@Injectable()
export class TablesService {
  constructor(private readonly prisma: PrismaService) {}

  // ===========================================================================
  // Floors CRUD
  // ===========================================================================

  async listFloors(restaurantId: string) {
    const floors = await this.prisma.floor.findMany({
      where: { restaurantId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            tables: { where: { restaurantId, isActive: true } },
          },
        },
      },
    });

    return {
      floors: floors.map((floor) => ({
        id: floor.id,
        restaurantId: floor.restaurantId,
        name: floor.name,
        sortOrder: floor.sortOrder,
        activeTableCount: floor._count.tables,
      })),
    };
  }

  async getFloorById(restaurantId: string, floorId: string) {
    await this.assertFloorBelongsToTenant(floorId, restaurantId);

    const floor = await this.prisma.floor.findFirstOrThrow({
      where: { id: floorId, restaurantId },
      include: {
        tables: {
          where: { restaurantId, isActive: true },
          orderBy: { label: 'asc' },
        },
      },
    });

    return {
      id: floor.id,
      restaurantId: floor.restaurantId,
      name: floor.name,
      sortOrder: floor.sortOrder,
      tables: floor.tables.map((t) => serializeTable(t, true)),
    };
  }

  async createFloor(restaurantId: string, dto: CreateFloorDto) {
    const name = dto.name.trim();
    const existing = await this.prisma.floor.findUnique({
      where: { restaurantId_name: { restaurantId, name } },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'FLOOR_ALREADY_EXISTS',
        message: `Floor "${name}" already exists in this restaurant`,
      });
    }

    return this.prisma.floor.create({
      data: {
        restaurantId,
        name,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
  }

  async updateFloor(restaurantId: string, floorId: string, dto: UpdateFloorDto) {
    await this.assertFloorBelongsToTenant(floorId, restaurantId);

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const duplicate = await this.prisma.floor.findFirst({
        where: { restaurantId, name, id: { not: floorId } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          code: 'FLOOR_ALREADY_EXISTS',
          message: `Floor "${name}" already exists in this restaurant`,
        });
      }
    }

    return this.prisma.floor.update({
      where: { id: floorId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
    });
  }

  async deleteFloor(restaurantId: string, floorId: string) {
    await this.assertFloorBelongsToTenant(floorId, restaurantId);

    const activeTables = await this.prisma.table.count({
      where: { restaurantId, floorId, isActive: true },
    });

    if (activeTables > 0) {
      throw new ConflictException({
        code: 'FLOOR_HAS_TABLES',
        message: `Cannot delete floor with ${activeTables} active table(s); move or deactivate them first`,
      });
    }

    await this.prisma.floor.deleteMany({
      where: { id: floorId, restaurantId },
    });

    return { deleted: true, id: floorId };
  }

  // ===========================================================================
  // Tables CRUD & Staff Floor Snapshot
  // ===========================================================================

  async getFloorSnapshot(restaurantId: string, floorId?: string) {
    if (floorId) {
      await this.assertFloorBelongsToTenant(floorId, restaurantId);
    }

    const floors = await this.prisma.floor.findMany({
      where: {
        restaurantId,
        ...(floorId ? { id: floorId } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        tables: {
          where: { restaurantId, isActive: true },
          orderBy: { label: 'asc' },
        },
      },
    });

    return {
      restaurantId,
      floors: floors.map((floor) => ({
        id: floor.id,
        name: floor.name,
        sortOrder: floor.sortOrder,
        tables: floor.tables.map((t) => serializeTable(t, false)),
      })),
    };
  }

  async listTables(restaurantId: string, options: { floorId?: string; includeInactive?: boolean }) {
    if (options.floorId) {
      await this.assertFloorBelongsToTenant(options.floorId, restaurantId);
    }

    const tables = await this.prisma.table.findMany({
      where: {
        restaurantId,
        ...(options.floorId ? { floorId: options.floorId } : {}),
        ...(options.includeInactive ? {} : { isActive: true }),
      },
      orderBy: { label: 'asc' },
    });

    return {
      tables: tables.map((t) => serializeTable(t, true)),
    };
  }

  async getTableById(restaurantId: string, tableId: string, includeQrToken: boolean) {
    await this.assertTableBelongsToTenant(tableId, restaurantId);

    const table = await this.prisma.table.findFirstOrThrow({
      where: { id: tableId, restaurantId },
    });

    return serializeTable(table, includeQrToken);
  }

  async createTable(restaurantId: string, dto: CreateTableDto) {
    await this.assertFloorBelongsToTenant(dto.floorId, restaurantId);

    if (dto.assignedWaiterId) {
      await this.assertWaiterBelongsToTenant(dto.assignedWaiterId, restaurantId);
    }

    const label = dto.label.trim();
    const existing = await this.prisma.table.findUnique({
      where: { restaurantId_label: { restaurantId, label } },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'TABLE_ALREADY_EXISTS',
        message: `Table "${label}" already exists in this restaurant`,
      });
    }

    const table = await this.prisma.table.create({
      data: {
        restaurantId,
        floorId: dto.floorId,
        label,
        capacity: dto.capacity,
        shape: dto.shape ?? 'square',
        posX: new Prisma.Decimal(dto.posX ?? 0),
        posY: new Prisma.Decimal(dto.posY ?? 0),
        width: new Prisma.Decimal(dto.width ?? 100),
        height: new Prisma.Decimal(dto.height ?? 100),
        qrToken: generateQrToken(),
        assignedWaiterId: dto.assignedWaiterId ?? null,
      },
    });

    return serializeTable(table, true);
  }

  async updateTable(restaurantId: string, tableId: string, dto: UpdateTableDto) {
    await this.assertTableBelongsToTenant(tableId, restaurantId);

    if (dto.floorId !== undefined) {
      await this.assertFloorBelongsToTenant(dto.floorId, restaurantId);
    }

    if (dto.assignedWaiterId !== undefined && dto.assignedWaiterId !== null) {
      await this.assertWaiterBelongsToTenant(dto.assignedWaiterId, restaurantId);
    }

    if (dto.label !== undefined) {
      const label = dto.label.trim();
      const duplicate = await this.prisma.table.findFirst({
        where: { restaurantId, label, id: { not: tableId } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          code: 'TABLE_ALREADY_EXISTS',
          message: `Table "${label}" already exists in this restaurant`,
        });
      }
    }

    const table = await this.prisma.table.update({
      where: { id: tableId },
      data: {
        ...(dto.floorId !== undefined ? { floorId: dto.floorId } : {}),
        ...(dto.label !== undefined ? { label: dto.label.trim() } : {}),
        ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
        ...(dto.shape !== undefined ? { shape: dto.shape } : {}),
        ...(dto.posX !== undefined ? { posX: new Prisma.Decimal(dto.posX) } : {}),
        ...(dto.posY !== undefined ? { posY: new Prisma.Decimal(dto.posY) } : {}),
        ...(dto.width !== undefined ? { width: new Prisma.Decimal(dto.width) } : {}),
        ...(dto.height !== undefined ? { height: new Prisma.Decimal(dto.height) } : {}),
        ...(dto.assignedWaiterId !== undefined ? { assignedWaiterId: dto.assignedWaiterId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });

    return serializeTable(table, true);
  }

  async deactivateTable(restaurantId: string, tableId: string) {
    await this.assertTableBelongsToTenant(tableId, restaurantId);

    const updated = await this.prisma.table.update({
      where: { id: tableId },
      data: { isActive: false },
    });

    return {
      deactivated: true,
      table: serializeTable(updated, true),
    };
  }

  // ===========================================================================
  // Tenant Ownership Guards (404 if missing, 403 if owned by another tenant)
  // ===========================================================================

  private async assertFloorBelongsToTenant(floorId: string, restaurantId: string): Promise<void> {
    const floor = await this.prisma.floor.findUnique({
      where: { id: floorId },
      select: { id: true, restaurantId: true },
    });

    if (!floor) {
      throw new NotFoundException({
        code: 'FLOOR_NOT_FOUND',
        message: 'Floor not found',
      });
    }

    if (floor.restaurantId !== restaurantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: floor belongs to another restaurant',
      });
    }
  }

  private async assertTableBelongsToTenant(tableId: string, restaurantId: string): Promise<void> {
    const table = await this.prisma.table.findUnique({
      where: { id: tableId },
      select: { id: true, restaurantId: true },
    });

    if (!table) {
      throw new NotFoundException({
        code: 'TABLE_NOT_FOUND',
        message: 'Table not found',
      });
    }

    if (table.restaurantId !== restaurantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: table belongs to another restaurant',
      });
    }
  }

  private async assertWaiterBelongsToTenant(userId: string, restaurantId: string): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, restaurantId: true },
    });

    if (!user) {
      throw new NotFoundException({
        code: 'USER_NOT_FOUND',
        message: 'Assigned staff member not found',
      });
    }

    if (user.restaurantId !== restaurantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: staff member belongs to another restaurant',
      });
    }
  }
}
