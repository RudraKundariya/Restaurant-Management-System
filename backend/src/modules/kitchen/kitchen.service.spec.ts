import { ForbiddenException } from '@nestjs/common';
import { ActorType, ItemStatus, OrderStatus, Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { deriveOrderStatusFromItems, KitchenService } from './kitchen.service';

describe('KitchenService', () => {
  it('derives order status accurately from active item statuses', () => {
    expect(deriveOrderStatusFromItems([ItemStatus.CANCELLED])).toBe(OrderStatus.CANCELLED);
    expect(deriveOrderStatusFromItems([ItemStatus.PENDING, ItemStatus.PENDING])).toBe(
      OrderStatus.PLACED,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.ACCEPTED, ItemStatus.PENDING])).toBe(
      OrderStatus.CONFIRMED,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.PREPARING, ItemStatus.PENDING])).toBe(
      OrderStatus.IN_PROGRESS,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.READY, ItemStatus.PREPARING])).toBe(
      OrderStatus.IN_PROGRESS,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.READY, ItemStatus.SERVED])).toBe(
      OrderStatus.READY,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.READY, ItemStatus.CANCELLED])).toBe(
      OrderStatus.READY,
    );
    expect(deriveOrderStatusFromItems([ItemStatus.SERVED, ItemStatus.CANCELLED])).toBe(
      OrderStatus.SERVED,
    );
  });

  it('enforces RBAC: Kitchen cannot mark Served; Waiter cannot mark Preparing/Ready', async () => {
    const realtime = {
      emitToRestaurant: jest.fn(),
      emitToSession: jest.fn(),
    } as unknown as RealtimeGateway;
    const service = new KitchenService({} as PrismaService, realtime);

    await expect(
      service.advanceOrderStatus('rest-1', 'ord-1', 'SERVED', UserRole.KITCHEN),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.advanceOrderStatus('rest-1', 'ord-1', 'PREPARING', UserRole.WAITER),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.advanceOrderStatus('rest-1', 'ord-1', 'READY', UserRole.WAITER),
    ).rejects.toThrow(ForbiddenException);
  });

  it('advances PENDING items to PREPARING, preserves timestamps, and broadcasts events post-commit', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;

    const existingAccepted = new Date('2026-12-31T06:01:00Z');
    const orderItemUpdate = jest.fn().mockResolvedValue({});
    const orderUpdate = jest.fn().mockResolvedValue({
      id: 'ord-1',
      restaurantId: 'rest-1',
      sessionId: 'sess-1',
      tableId: 'tbl-1',
      orderNo: 7,
      status: OrderStatus.IN_PROGRESS,
      subtotal: new Prisma.Decimal('260.00'),
      taxTotal: new Prisma.Decimal('13.00'),
      discountTotal: new Prisma.Decimal('0.00'),
      total: new Prisma.Decimal('273.00'),
      notes: null,
      placedByType: ActorType.CUSTOMER,
      placedAt: new Date('2026-12-31T06:00:00Z'),
      table: { label: 'T09' },
      items: [],
    });

    const tx = {
      order: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ord-1',
          status: OrderStatus.PLACED,
          items: [
            {
              id: 'oi-1',
              status: ItemStatus.PENDING,
              acceptedAt: existingAccepted,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
            },
          ],
        }),
        update: orderUpdate,
      },
      orderItem: {
        update: orderItemUpdate,
        findMany: jest.fn().mockResolvedValue([{ status: ItemStatus.PREPARING }]),
      },
    };

    const prisma = {
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new KitchenService(prisma, realtime);
    const result = await service.advanceOrderStatus(
      'rest-1',
      'ord-1',
      'PREPARING',
      UserRole.KITCHEN,
    );

    expect(orderItemUpdate).toHaveBeenCalledWith({
      where: { id: 'oi-1' },
      data: expect.objectContaining({
        status: ItemStatus.PREPARING,
        acceptedAt: existingAccepted,
        preparingAt: expect.any(Date),
      }),
    });
    expect(result.order.status).toBe(OrderStatus.IN_PROGRESS);
    expect(emitToRestaurant).toHaveBeenCalledWith('rest-1', 'order.updated', result.order);
    expect(emitToSession).toHaveBeenCalledWith(
      'sess-1',
      'item.status',
      expect.objectContaining({ orderId: 'ord-1', status: 'PREPARING' }),
    );
  });
});
