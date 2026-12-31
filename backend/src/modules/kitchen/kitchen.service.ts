import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ItemStatus, OrderStatus, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { serializeOrder, type SerializedOrder } from '../orders/orders.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AdvanceOrderStatus, KitchenItemStatus } from './dto/kitchen.dto';

export const LATE_TICKET_MINUTES = 15;

export function deriveOrderStatusFromItems(statuses: ItemStatus[]): OrderStatus {
  const active = statuses.filter((s) => s !== ItemStatus.CANCELLED);
  if (active.length === 0) return OrderStatus.CANCELLED;
  if (active.every((s) => s === ItemStatus.SERVED)) return OrderStatus.SERVED;
  if (active.every((s) => s === ItemStatus.READY || s === ItemStatus.SERVED)) {
    return OrderStatus.READY;
  }
  if (active.some((s) => s === ItemStatus.PREPARING || s === ItemStatus.READY)) {
    return OrderStatus.IN_PROGRESS;
  }
  if (active.some((s) => s === ItemStatus.ACCEPTED)) {
    return OrderStatus.CONFIRMED;
  }
  return OrderStatus.PLACED;
}

function assertRoleCanSetStatus(role: UserRole, status: KitchenItemStatus): void {
  if (status === ItemStatus.SERVED) {
    if (role !== UserRole.WAITER && role !== UserRole.MANAGER && role !== UserRole.OWNER) {
      throw new ForbiddenException({
        code: 'ROLE_NOT_ALLOWED',
        message: 'Only Waiter, Manager, or Owner can mark items as Served.',
      });
    }
    return;
  }

  if (role !== UserRole.KITCHEN && role !== UserRole.MANAGER && role !== UserRole.OWNER) {
    throw new ForbiddenException({
      code: 'ROLE_NOT_ALLOWED',
      message:
        'Only Kitchen, Manager, or Owner can advance items to Accepted, Preparing, or Ready.',
    });
  }
}

const ORDER_INCLUDE = {
  items: { orderBy: { id: 'asc' as const } },
  table: { select: { label: true } },
};

@Injectable()
export class KitchenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getTickets(restaurantId: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const orders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        OR: [
          {
            status: {
              in: [
                OrderStatus.PLACED,
                OrderStatus.CONFIRMED,
                OrderStatus.IN_PROGRESS,
                OrderStatus.READY,
              ],
            },
          },
          { status: OrderStatus.SERVED, placedAt: { gte: startOfToday } },
        ],
      },
      orderBy: [{ placedAt: 'asc' }, { orderNo: 'asc' }],
      include: ORDER_INCLUDE,
    });

    const activeOrders = orders.filter(
      (o) =>
        o.status === OrderStatus.PLACED ||
        o.status === OrderStatus.CONFIRMED ||
        o.status === OrderStatus.IN_PROGRESS ||
        o.status === OrderStatus.READY,
    );
    const completedToday = orders.filter((o) => o.status === OrderStatus.SERVED);

    const nowMs = Date.now();
    let lateCount = 0;
    for (const order of activeOrders) {
      const elapsedMin = (nowMs - order.placedAt.getTime()) / 60_000;
      if (elapsedMin >= LATE_TICKET_MINUTES) lateCount += 1;
    }

    // Real average prep time in minutes from orders that have readyAt timestamps today
    const prepDurationsMin: number[] = [];
    for (const order of orders) {
      if (order.placedAt < startOfToday) continue;
      const readyTimes = order.items
        .map((i) => i.readyAt?.getTime())
        .filter((t): t is number => typeof t === 'number');
      if (readyTimes.length > 0) {
        const latestReady = Math.max(...readyTimes);
        const mins = Math.max(1, (latestReady - order.placedAt.getTime()) / 60_000);
        prepDurationsMin.push(mins);
      }
    }

    const avgPrepMinutes =
      prepDurationsMin.length > 0
        ? Math.round(prepDurationsMin.reduce((a, b) => a + b, 0) / prepDurationsMin.length)
        : null;

    return {
      tickets: activeOrders.map(serializeOrder),
      stats: {
        activeCount: activeOrders.length,
        lateCount,
        avgPrepMinutes,
        completedTodayCount: completedToday.length,
        lateThresholdMin: LATE_TICKET_MINUTES,
      },
      serverTime: new Date().toISOString(),
    };
  }

  async advanceOrderStatus(
    restaurantId: string,
    orderId: string,
    targetStatus: AdvanceOrderStatus,
    role: UserRole,
  ): Promise<{ order: SerializedOrder }> {
    assertRoleCanSetStatus(role, targetStatus);

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findFirst({
        where: { id: orderId, restaurantId },
        include: { items: true },
      });

      if (!order) {
        throw new NotFoundException({
          code: 'ORDER_NOT_FOUND',
          message: 'Order not found',
        });
      }

      if (order.status === OrderStatus.CANCELLED) {
        throw new ConflictException({
          code: 'ORDER_CANCELLED',
          message: 'Cancelled orders cannot be updated.',
        });
      }

      const now = new Date();
      let updatedCount = 0;

      for (const item of order.items) {
        if (item.status === ItemStatus.CANCELLED || item.status === ItemStatus.SERVED) {
          continue;
        }

        if (
          targetStatus === 'PREPARING' &&
          (item.status === ItemStatus.PENDING || item.status === ItemStatus.ACCEPTED)
        ) {
          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              status: ItemStatus.PREPARING,
              acceptedAt: item.acceptedAt ?? now,
              preparingAt: item.preparingAt ?? now,
            },
          });
          updatedCount += 1;
        } else if (
          targetStatus === 'READY' &&
          (item.status === ItemStatus.PENDING ||
            item.status === ItemStatus.ACCEPTED ||
            item.status === ItemStatus.PREPARING)
        ) {
          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              status: ItemStatus.READY,
              acceptedAt: item.acceptedAt ?? now,
              preparingAt: item.preparingAt ?? now,
              readyAt: item.readyAt ?? now,
            },
          });
          updatedCount += 1;
        } else if (targetStatus === 'SERVED' && item.status === ItemStatus.READY) {
          await tx.orderItem.update({
            where: { id: item.id },
            data: {
              status: ItemStatus.SERVED,
              servedAt: item.servedAt ?? now,
            },
          });
          updatedCount += 1;
        }
      }

      if (updatedCount === 0) {
        return tx.order.findFirstOrThrow({
          where: { id: orderId, restaurantId },
          include: ORDER_INCLUDE,
        });
      }

      const freshItems = await tx.orderItem.findMany({
        where: { orderId, restaurantId },
        select: { status: true },
      });
      const derivedStatus = deriveOrderStatusFromItems(freshItems.map((i) => i.status));

      return tx.order.update({
        where: { id: orderId },
        data: { status: derivedStatus },
        include: ORDER_INCLUDE,
      });
    });

    const serialized = serializeOrder(updatedOrder);
    this.realtime.emitToRestaurant(restaurantId, 'order.updated', serialized);
    this.realtime.emitToSession(serialized.sessionId, 'item.status', {
      orderId: serialized.id,
      status: targetStatus,
      order: serialized,
    });

    return { order: serialized };
  }

  async updateItemStatus(
    restaurantId: string,
    orderItemId: string,
    targetStatus: KitchenItemStatus,
    role: UserRole,
  ): Promise<{ order: SerializedOrder }> {
    assertRoleCanSetStatus(role, targetStatus);

    const updatedOrder = await this.prisma.$transaction(async (tx) => {
      const item = await tx.orderItem.findFirst({
        where: { id: orderItemId, restaurantId },
      });

      if (!item) {
        throw new NotFoundException({
          code: 'ORDER_ITEM_NOT_FOUND',
          message: 'Order item not found',
        });
      }

      if (item.status === ItemStatus.CANCELLED) {
        throw new ConflictException({
          code: 'ITEM_CANCELLED',
          message: 'Cancelled items cannot change status.',
        });
      }

      const now = new Date();
      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          status: targetStatus,
          ...(targetStatus === 'ACCEPTED' ? { acceptedAt: item.acceptedAt ?? now } : {}),
          ...(targetStatus === 'PREPARING'
            ? { acceptedAt: item.acceptedAt ?? now, preparingAt: item.preparingAt ?? now }
            : {}),
          ...(targetStatus === 'READY'
            ? {
                acceptedAt: item.acceptedAt ?? now,
                preparingAt: item.preparingAt ?? now,
                readyAt: item.readyAt ?? now,
              }
            : {}),
          ...(targetStatus === 'SERVED'
            ? {
                acceptedAt: item.acceptedAt ?? now,
                preparingAt: item.preparingAt ?? now,
                readyAt: item.readyAt ?? now,
                servedAt: item.servedAt ?? now,
              }
            : {}),
        },
      });

      const siblings = await tx.orderItem.findMany({
        where: { orderId: item.orderId, restaurantId },
        select: { status: true },
      });
      const derivedStatus = deriveOrderStatusFromItems(siblings.map((s) => s.status));

      return tx.order.update({
        where: { id: item.orderId },
        data: { status: derivedStatus },
        include: ORDER_INCLUDE,
      });
    });

    const serialized = serializeOrder(updatedOrder);
    this.realtime.emitToRestaurant(restaurantId, 'order.updated', serialized);
    this.realtime.emitToSession(serialized.sessionId, 'item.status', {
      orderId: serialized.id,
      orderItemId,
      status: targetStatus,
      order: serialized,
    });

    return { order: serialized };
  }
}
