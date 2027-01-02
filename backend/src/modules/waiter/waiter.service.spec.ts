import { BadRequestException, ConflictException } from '@nestjs/common';
import { ActorType, ItemStatus, OrderStatus, Prisma, TableStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { WaiterService } from './waiter.service';

const MENU_ITEM = {
  id: 'item-1',
  restaurantId: 'rest-1',
  name: 'Butter Naan',
  isVeg: true,
  isActive: true,
  isAvailable: true,
  imageUrl: null,
  prepTimeMin: 6,
  price: new Prisma.Decimal('50.00'),
  taxRate: new Prisma.Decimal('5.00'),
  variants: [],
  modifierGroups: [],
};

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord-1',
    restaurantId: 'rest-1',
    sessionId: 'sess-1',
    tableId: 'tbl-1',
    orderNo: 12,
    idempotencyKey: 'waiter-key-1234',
    status: OrderStatus.PLACED,
    subtotal: new Prisma.Decimal('150.00'),
    taxTotal: new Prisma.Decimal('7.50'),
    discountTotal: new Prisma.Decimal('0.00'),
    total: new Prisma.Decimal('157.50'),
    notes: null,
    placedByType: ActorType.STAFF,
    placedAt: new Date('2027-01-02T05:30:00Z'),
    table: { label: 'T05' },
    items: [
      {
        id: 'oi-1',
        menuItemId: 'item-1',
        variantId: null,
        nameSnapshot: 'Butter Naan',
        variantNameSnapshot: null,
        unitPrice: new Prisma.Decimal('50.00'),
        taxRateSnapshot: new Prisma.Decimal('5.00'),
        quantity: 3,
        modifiersSnapshot: [],
        lineTotal: new Prisma.Decimal('150.00'),
        status: ItemStatus.PENDING,
        instructions: null,
        acceptedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelReason: null,
        menuItem: { imageUrl: null, prepTimeMin: 6, isVeg: true },
      },
    ],
    ...overrides,
  };
}

describe('WaiterService', () => {
  it('opens a staff session on an AVAILABLE table, logs status, prices server-side, and broadcasts', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;

    const tableSessionCreate = jest.fn().mockResolvedValue({ id: 'sess-1' });
    const tableUpdate = jest.fn().mockResolvedValue({});
    const statusLogCreate = jest.fn().mockResolvedValue({});
    const orderCreate = jest.fn().mockResolvedValue(makeOrderRow());

    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([
          { id: 'tbl-1', status: TableStatus.AVAILABLE, current_session_id: null },
        ]),
      $executeRaw: jest.fn().mockResolvedValue(0),
      order: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue({ orderNo: 11 }),
        create: orderCreate,
      },
      tableSession: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: tableSessionCreate,
        update: jest.fn().mockResolvedValue({}),
      },
      table: { update: tableUpdate },
      tableStatusLog: { create: statusLogCreate },
      menuItem: { findMany: jest.fn().mockResolvedValue([MENU_ITEM]) },
    };

    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new WaiterService(prisma, realtime);
    const result = await service.placeOrder(
      'rest-1',
      'user-waiter',
      { tableId: 'tbl-1', guestCount: 3, items: [{ menuItemId: 'item-1', quantity: 3 }] },
      'waiter-key-1234',
    );

    expect(result.idempotentReplay).toBe(false);
    expect(result.order.orderNo).toBe(12);
    expect(result.order.subtotal).toBe(150);
    expect(result.order.taxTotal).toBe(7.5);
    expect(result.order.total).toBe(157.5);
    expect(tableSessionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ openedBy: ActorType.STAFF, guestCount: 3 }),
      }),
    );
    expect(statusLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: TableStatus.AVAILABLE,
          toStatus: TableStatus.OCCUPIED,
          actorType: ActorType.STAFF,
          actorId: 'user-waiter',
        }),
      }),
    );
    expect(emitToRestaurant).toHaveBeenCalledWith('rest-1', 'order.placed', result.order);
    expect(emitToSession).toHaveBeenCalledWith('sess-1', 'order.placed', result.order);
    expect(emitToRestaurant).toHaveBeenCalledWith(
      'rest-1',
      'table.updated',
      expect.objectContaining({ tableId: 'tbl-1', status: TableStatus.OCCUPIED }),
    );
  });

  it('replays duplicate idempotency key without creating a second order or emitting events', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue(makeOrderRow()) },
    } as unknown as PrismaService;

    const service = new WaiterService(prisma, realtime);
    const result = await service.placeOrder(
      'rest-1',
      'user-waiter',
      { tableId: 'tbl-1', items: [{ menuItemId: 'item-1', quantity: 3 }] },
      'waiter-key-1234',
    );

    expect(result.idempotentReplay).toBe(true);
    expect(emitToRestaurant).not.toHaveBeenCalled();
    expect(emitToSession).not.toHaveBeenCalled();
  });

  it('rejects missing idempotency key and sold-out menu items', async () => {
    const realtime = {
      emitToRestaurant: jest.fn(),
      emitToSession: jest.fn(),
    } as unknown as RealtimeGateway;

    await expect(
      new WaiterService({} as PrismaService, realtime).placeOrder(
        'rest-1',
        'user-waiter',
        { tableId: 'tbl-1', items: [{ menuItemId: 'item-1', quantity: 1 }] },
        '',
      ),
    ).rejects.toThrow(BadRequestException);

    const soldOutTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([
          { id: 'tbl-1', status: TableStatus.OCCUPIED, current_session_id: 'sess-1' },
        ]),
      order: { findUnique: jest.fn().mockResolvedValue(null) },
      tableSession: { findFirst: jest.fn().mockResolvedValue({ id: 'sess-1' }) },
      menuItem: { findMany: jest.fn().mockResolvedValue([{ ...MENU_ITEM, isAvailable: false }]) },
    };
    const prisma = {
      order: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (cb: (client: typeof soldOutTx) => Promise<unknown>) =>
        cb(soldOutTx),
      ),
    } as unknown as PrismaService;

    await expect(
      new WaiterService(prisma, realtime).placeOrder(
        'rest-1',
        'user-waiter',
        { tableId: 'tbl-1', items: [{ menuItemId: 'item-1', quantity: 1 }] },
        'waiter-key-9999',
      ),
    ).rejects.toThrow(ConflictException);
  });
});
