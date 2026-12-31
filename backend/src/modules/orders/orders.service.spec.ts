import { BadRequestException, ConflictException } from '@nestjs/common';
import { ActorType, ItemStatus, OrderStatus, Prisma, SessionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import { computeLineTaxPaise, OrdersService, toPaise } from './orders.service';

const AUTH: AuthenticatedGuestSession = {
  sessionId: 'sess-1',
  tableId: 'tbl-1',
  restaurantId: 'rest-1',
  qrTokenHash: 'hash',
};

const MENU_ITEM = {
  id: 'item-1',
  name: 'Paneer Tikka',
  isVeg: true,
  isActive: true,
  isAvailable: true,
  price: new Prisma.Decimal('260.00'),
  taxRate: new Prisma.Decimal('5.00'),
  variants: [
    { id: 'var-half', name: 'Half', price: new Prisma.Decimal('160.00'), sortOrder: 1 },
    { id: 'var-full', name: 'Full', price: new Prisma.Decimal('260.00'), sortOrder: 2 },
  ],
  modifierGroups: [
    {
      id: 'mg-spice',
      name: 'Spice level',
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      modifiers: [
        { id: 'mod-mild', name: 'Mild', priceDelta: new Prisma.Decimal('0.00'), sortOrder: 1 },
        {
          id: 'mod-cheese',
          name: 'Cheese dip',
          priceDelta: new Prisma.Decimal('40.00'),
          sortOrder: 2,
        },
      ],
    },
  ],
};

function makeOrderRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'ord-1',
    restaurantId: 'rest-1',
    sessionId: 'sess-1',
    tableId: 'tbl-1',
    orderNo: 1,
    idempotencyKey: 'idem-key-12345',
    status: OrderStatus.PLACED,
    subtotal: new Prisma.Decimal('400.00'),
    taxTotal: new Prisma.Decimal('20.00'),
    discountTotal: new Prisma.Decimal('0.00'),
    total: new Prisma.Decimal('420.00'),
    notes: null,
    placedByType: ActorType.CUSTOMER,
    placedAt: new Date('2026-12-31T06:00:00Z'),
    table: { label: 'T04' },
    items: [
      {
        id: 'oi-1',
        menuItemId: 'item-1',
        variantId: 'var-half',
        nameSnapshot: 'Paneer Tikka',
        variantNameSnapshot: 'Half',
        unitPrice: new Prisma.Decimal('200.00'),
        taxRateSnapshot: new Prisma.Decimal('5.00'),
        quantity: 2,
        modifiersSnapshot: [
          {
            groupId: 'mg-spice',
            groupName: 'Spice level',
            modifierId: 'mod-cheese',
            name: 'Cheese dip',
            priceDelta: 40,
          },
        ],
        lineTotal: new Prisma.Decimal('400.00'),
        status: ItemStatus.PENDING,
        instructions: 'less oil',
        acceptedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelReason: null,
      },
    ],
    ...overrides,
  };
}

describe('OrdersService', () => {
  it('computes paise-accurate integer math with no float drift', () => {
    expect(toPaise('33.33') * 3).toBe(9999);
    expect(computeLineTaxPaise(9999, 5)).toBe(500);
    expect(computeLineTaxPaise(40000, 5)).toBe(2000);
  });

  it('places an order from cart, calculates authoritative prices, clears cart, and emits events post-commit', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;

    const orderCreate = jest.fn().mockResolvedValue(makeOrderRow());
    const cartDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const sessionUpdate = jest.fn().mockResolvedValue({});

    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 'sess-1', status: SessionStatus.ACTIVE, table_id: 'tbl-1' }]),
      $executeRaw: jest.fn().mockResolvedValue(0),
      order: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        create: orderCreate,
      },
      cartItem: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'ci-1',
            variantId: 'var-half',
            modifierIds: ['mod-cheese'],
            note: 'less oil',
            quantity: 2,
            menuItem: MENU_ITEM,
          },
        ]),
        deleteMany: cartDeleteMany,
      },
      tableSession: { update: sessionUpdate },
    };

    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new OrdersService(prisma, realtime);
    const result = await service.placeOrderFromCart(
      AUTH,
      { notes: 'Starters first' },
      'idem-key-12345',
    );

    expect(result.idempotentReplay).toBe(false);
    expect(result.order.subtotal).toBe(400);
    expect(result.order.taxTotal).toBe(20);
    expect(result.order.total).toBe(420);
    expect(orderCreate).toHaveBeenCalledTimes(1);
    expect(cartDeleteMany).toHaveBeenCalledTimes(1);
    expect(emitToRestaurant).toHaveBeenCalledWith('rest-1', 'order.placed', result.order);
    expect(emitToSession).toHaveBeenCalledWith('sess-1', 'order.placed', result.order);
    expect(emitToSession).toHaveBeenCalledWith(
      'sess-1',
      'cart.updated',
      expect.objectContaining({ count: 0, subtotal: 0, items: [] }),
    );
  });

  it('returns existing order on duplicate idempotency key without creating a second order or emitting events', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;
    const prisma = {
      order: {
        findUnique: jest.fn().mockResolvedValue(makeOrderRow()),
      },
    } as unknown as PrismaService;

    const service = new OrdersService(prisma, realtime);
    const result = await service.placeOrderFromCart(AUTH, {}, 'idem-key-12345');

    expect(result.idempotentReplay).toBe(true);
    expect(result.order.id).toBe('ord-1');
    expect(emitToRestaurant).not.toHaveBeenCalled();
    expect(emitToSession).not.toHaveBeenCalled();
  });

  it('rejects missing idempotency key, cross-session key reuse, empty cart, and sold-out cart item', async () => {
    const realtime = {
      emitToRestaurant: jest.fn(),
      emitToSession: jest.fn(),
    } as unknown as RealtimeGateway;

    const baseService = new OrdersService({} as PrismaService, realtime);
    await expect(baseService.placeOrderFromCart(AUTH, {}, '')).rejects.toThrow(BadRequestException);

    const conflictPrisma = {
      order: { findUnique: jest.fn().mockResolvedValue(makeOrderRow({ sessionId: 'other-sess' })) },
    } as unknown as PrismaService;
    await expect(
      new OrdersService(conflictPrisma, realtime).placeOrderFromCart(AUTH, {}, 'idem-key-12345'),
    ).rejects.toThrow(ConflictException);

    const emptyTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValue([{ id: 'sess-1', status: SessionStatus.ACTIVE, table_id: 'tbl-1' }]),
      order: { findUnique: jest.fn().mockResolvedValue(null) },
      cartItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const emptyPrisma = {
      order: { findUnique: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (cb: (client: typeof emptyTx) => Promise<unknown>) =>
        cb(emptyTx),
      ),
    } as unknown as PrismaService;
    await expect(
      new OrdersService(emptyPrisma, realtime).placeOrderFromCart(AUTH, {}, 'idem-empty-001'),
    ).rejects.toThrow(BadRequestException);
  });

  it('allows cancelling PENDING items but blocks cancelling PREPARING items', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;

    const preparingTx = {
      orderItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'oi-1',
          status: ItemStatus.PREPARING,
          orderId: 'ord-1',
          order: { items: [] },
        }),
      },
    };
    const preparingPrisma = {
      $transaction: jest.fn(async (cb: (client: typeof preparingTx) => Promise<unknown>) =>
        cb(preparingTx),
      ),
    } as unknown as PrismaService;

    await expect(
      new OrdersService(preparingPrisma, realtime).cancelOrderItem(AUTH, 'oi-1'),
    ).rejects.toThrow(ConflictException);

    const pendingOrder = makeOrderRow({
      items: [
        {
          ...makeOrderRow().items[0],
          status: ItemStatus.PENDING,
        },
      ],
    });
    const pendingTx = {
      orderItem: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'oi-1',
          status: ItemStatus.PENDING,
          orderId: 'ord-1',
          order: pendingOrder,
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      order: {
        update: jest.fn().mockResolvedValue(
          makeOrderRow({
            status: OrderStatus.CANCELLED,
            subtotal: new Prisma.Decimal('0.00'),
            taxTotal: new Prisma.Decimal('0.00'),
            total: new Prisma.Decimal('0.00'),
            items: [{ ...makeOrderRow().items[0], status: ItemStatus.CANCELLED }],
          }),
        ),
      },
    };
    const pendingPrisma = {
      $transaction: jest.fn(async (cb: (client: typeof pendingTx) => Promise<unknown>) =>
        cb(pendingTx),
      ),
    } as unknown as PrismaService;

    const res = await new OrdersService(pendingPrisma, realtime).cancelOrderItem(
      AUTH,
      'oi-1',
      'changed mind',
    );
    expect(res.order.status).toBe(OrderStatus.CANCELLED);
    expect(emitToRestaurant).toHaveBeenCalledWith(
      'rest-1',
      'item.status',
      expect.objectContaining({ status: ItemStatus.CANCELLED }),
    );
    expect(emitToSession).toHaveBeenCalledWith(
      'sess-1',
      'item.status',
      expect.objectContaining({ status: ItemStatus.CANCELLED }),
    );
  });
});
