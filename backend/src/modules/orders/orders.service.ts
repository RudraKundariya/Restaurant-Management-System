import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  ActorType,
  ItemStatus,
  Order,
  OrderItem,
  OrderStatus,
  Prisma,
  SessionStatus,
} from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AlertsService } from '../alerts/alerts.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import { PlaceOrderDto } from './dto/orders.dto';

export const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9._:-]{8,80}$/;

export function toPaise(amount: Prisma.Decimal | number | string): number {
  const num = Number(amount);
  return Math.round(num * 100);
}

export function paiseToDecimal(paise: number): Prisma.Decimal {
  return new Prisma.Decimal((paise / 100).toFixed(2));
}

export function paiseToNumber(paise: number): number {
  return Math.round(paise) / 100;
}

export function computeLineTaxPaise(lineTotalPaise: number, taxRatePercent: number): number {
  return Math.round((lineTotalPaise * taxRatePercent) / 100);
}

export function deriveRestaurantLockKey(restaurantId: string): bigint {
  // Stable signed 64-bit integer from SHA-256 prefix for pg_advisory_xact_lock
  const hex = createHash('sha256')
    .update(`srms-order-no:${restaurantId}`)
    .digest('hex')
    .slice(0, 15);
  return BigInt(`0x${hex}`);
}

export interface SerializedOrderModifier {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceDelta: number;
}

export interface SerializedOrderItem {
  id: string;
  menuItemId: string;
  variantId: string | null;
  name: string;
  variantName: string | null;
  imageUrl: string | null;
  prepTimeMin: number | null;
  isVeg: boolean;
  unitPrice: number;
  taxRate: number;
  quantity: number;
  modifiers: SerializedOrderModifier[];
  lineTotal: number;
  status: ItemStatus;
  instructions: string | null;
  acceptedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  cancelReason: string | null;
}

export interface SerializedOrder {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  tableLabel?: string;
  orderNo: number;
  status: OrderStatus;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  total: number;
  notes: string | null;
  placedByType: ActorType;
  placedAt: string;
  items: SerializedOrderItem[];
}

type OrderItemWithMeta = OrderItem & {
  menuItem?: { imageUrl: string | null; prepTimeMin: number; isVeg: boolean } | null;
};

type OrderWithItems = Order & {
  items: OrderItemWithMeta[];
  table?: { label: string };
};

function serializeOrderItem(item: OrderItemWithMeta): SerializedOrderItem {
  const modifiers = Array.isArray(item.modifiersSnapshot)
    ? (item.modifiersSnapshot as unknown as SerializedOrderModifier[])
    : [];

  return {
    id: item.id,
    menuItemId: item.menuItemId,
    variantId: item.variantId,
    name: item.nameSnapshot,
    variantName: item.variantNameSnapshot,
    imageUrl: item.menuItem?.imageUrl ?? null,
    prepTimeMin: item.menuItem?.prepTimeMin ?? null,
    isVeg: item.menuItem?.isVeg ?? true,
    unitPrice: Number(item.unitPrice),
    taxRate: Number(item.taxRateSnapshot),
    quantity: item.quantity,
    modifiers,
    lineTotal: Number(item.lineTotal),
    status: item.status,
    instructions: item.instructions,
    acceptedAt: item.acceptedAt ? item.acceptedAt.toISOString() : null,
    preparingAt: item.preparingAt ? item.preparingAt.toISOString() : null,
    readyAt: item.readyAt ? item.readyAt.toISOString() : null,
    servedAt: item.servedAt ? item.servedAt.toISOString() : null,
    cancelReason: item.cancelReason,
  };
}

export function serializeOrder(order: OrderWithItems): SerializedOrder {
  return {
    id: order.id,
    restaurantId: order.restaurantId,
    sessionId: order.sessionId,
    tableId: order.tableId,
    ...(order.table ? { tableLabel: order.table.label } : {}),
    orderNo: order.orderNo,
    status: order.status,
    subtotal: Number(order.subtotal),
    taxTotal: Number(order.taxTotal),
    discountTotal: Number(order.discountTotal),
    total: Number(order.total),
    notes: order.notes,
    placedByType: order.placedByType,
    placedAt: order.placedAt.toISOString(),
    items: order.items.map(serializeOrderItem),
  };
}

const MENU_ITEM_WITH_OPTIONS = {
  variants: { orderBy: { sortOrder: 'asc' as const } },
  modifierGroups: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      modifiers: { orderBy: { sortOrder: 'asc' as const } },
    },
  },
};

export const ORDER_INCLUDE = {
  items: {
    orderBy: { id: 'asc' as const },
    include: {
      menuItem: {
        select: {
          imageUrl: true,
          prepTimeMin: true,
          isVeg: true,
        },
      },
    },
  },
  table: { select: { label: true } },
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly alerts?: AlertsService,
  ) {}

  async placeOrderFromCart(
    auth: AuthenticatedGuestSession,
    dto: PlaceOrderDto,
    headerIdempotencyKey?: string,
  ): Promise<{ order: SerializedOrder; idempotentReplay: boolean }> {
    const idempotencyKey = headerIdempotencyKey?.trim() || dto.idempotencyKey?.trim() || '';
    if (!IDEMPOTENCY_KEY_REGEX.test(idempotencyKey)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'A valid Idempotency-Key header (8–80 chars: letters, digits, ._:-) is required.',
      });
    }

    // Fast path: duplicate tap returns the original order without creating a second one
    const existingFast = await this.prisma.order.findUnique({
      where: {
        restaurantId_idempotencyKey: {
          restaurantId: auth.restaurantId,
          idempotencyKey,
        },
      },
      include: ORDER_INCLUDE,
    });
    if (existingFast) {
      if (existingFast.sessionId !== auth.sessionId) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          message: 'Idempotency key is already used by another order.',
        });
      }
      return { order: serializeOrder(existingFast), idempotentReplay: true };
    }

    let createdResult: { order: OrderWithItems; idempotentReplay: boolean };

    try {
      createdResult = await this.prisma.$transaction(async (tx) => {
        // Lock the active table session so concurrent taps serialize cleanly
        const lockedSessions = await tx.$queryRaw<
          Array<{ id: string; status: SessionStatus; table_id: string }>
        >`
          SELECT id, status, table_id
          FROM table_sessions
          WHERE id = ${auth.sessionId} AND restaurant_id = ${auth.restaurantId}
          FOR UPDATE
        `;

        const sessionRow = lockedSessions[0];
        if (!sessionRow || sessionRow.status !== SessionStatus.ACTIVE) {
          throw new UnauthorizedException({
            code: 'SESSION_CLOSED',
            message: 'This table session is no longer active. Please scan the QR code again.',
          });
        }

        // Re-check idempotency inside the lock in case another tap just committed
        const existingInTx = await tx.order.findUnique({
          where: {
            restaurantId_idempotencyKey: {
              restaurantId: auth.restaurantId,
              idempotencyKey,
            },
          },
          include: ORDER_INCLUDE,
        });
        if (existingInTx) {
          if (existingInTx.sessionId !== auth.sessionId) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_CONFLICT',
              message: 'Idempotency key is already used by another order.',
            });
          }
          return { order: existingInTx, idempotentReplay: true };
        }

        // Load shared cart lines + authoritative menu pricing
        const cartRows = await tx.cartItem.findMany({
          where: {
            sessionId: auth.sessionId,
            restaurantId: auth.restaurantId,
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          include: {
            menuItem: {
              include: MENU_ITEM_WITH_OPTIONS,
            },
          },
        });

        if (cartRows.length === 0) {
          throw new BadRequestException({
            code: 'CART_EMPTY',
            message: 'Your cart is empty. Add at least one dish before placing an order.',
          });
        }

        let subtotalPaise = 0;
        let taxTotalPaise = 0;
        const orderItemCreates: Prisma.OrderItemCreateWithoutOrderInput[] = [];

        for (const row of cartRows) {
          const item = row.menuItem;
          if (!item.isActive || !item.isAvailable) {
            throw new ConflictException({
              code: 'ITEM_SOLD_OUT',
              message: `"${item.name}" is no longer available. Please remove it from your cart.`,
            });
          }

          let variantName: string | null = null;
          let basePaise = toPaise(item.price);

          if (item.variants.length > 0) {
            const matchedVariant = item.variants.find((v) => v.id === row.variantId);
            if (!matchedVariant) {
              throw new BadRequestException({
                code: 'INVALID_VARIANT',
                message: `Selected portion for "${item.name}" is no longer valid.`,
              });
            }
            variantName = matchedVariant.name;
            basePaise = toPaise(matchedVariant.price);
          }

          const selectedIdSet = new Set(row.modifierIds);
          const modifiersSnapshot: SerializedOrderModifier[] = [];
          let modDeltaPaise = 0;

          for (const group of item.modifierGroups) {
            let groupSelectedCount = 0;
            for (const mod of group.modifiers) {
              if (selectedIdSet.has(mod.id)) {
                groupSelectedCount += 1;
                const deltaPaise = toPaise(mod.priceDelta);
                modDeltaPaise += deltaPaise;
                modifiersSnapshot.push({
                  groupId: group.id,
                  groupName: group.name,
                  modifierId: mod.id,
                  name: mod.name,
                  priceDelta: paiseToNumber(deltaPaise),
                });
              }
            }
            if (group.modifiers.length > 0) {
              if (groupSelectedCount < group.minSelect) {
                throw new BadRequestException({
                  code: 'MODIFIER_MIN_NOT_MET',
                  message: `"${item.name}" (${group.name}): select at least ${group.minSelect} option(s).`,
                });
              }
              if (groupSelectedCount > group.maxSelect) {
                throw new BadRequestException({
                  code: 'MODIFIER_MAX_EXCEEDED',
                  message: `"${item.name}" (${group.name}): select at most ${group.maxSelect} option(s).`,
                });
              }
            }
          }

          const unitPricePaise = basePaise + modDeltaPaise;
          const lineTotalPaise = unitPricePaise * row.quantity;
          const taxRate = Number(item.taxRate);
          const lineTaxPaise = computeLineTaxPaise(lineTotalPaise, taxRate);

          subtotalPaise += lineTotalPaise;
          taxTotalPaise += lineTaxPaise;

          orderItemCreates.push({
            restaurant: { connect: { id: auth.restaurantId } },
            menuItem: { connect: { id: item.id } },
            variantId: row.variantId,
            nameSnapshot: item.name,
            variantNameSnapshot: variantName,
            unitPrice: paiseToDecimal(unitPricePaise),
            taxRateSnapshot: new Prisma.Decimal(taxRate.toFixed(2)),
            quantity: row.quantity,
            modifiersSnapshot: modifiersSnapshot as unknown as Prisma.InputJsonValue,
            lineTotal: paiseToDecimal(lineTotalPaise),
            status: ItemStatus.PENDING,
            instructions: row.note.trim() || null,
          });
        }

        const totalPaise = subtotalPaise + taxTotalPaise;

        // Per-restaurant sequential order number protected by advisory lock
        const lockKey = deriveRestaurantLockKey(auth.restaurantId);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

        const lastOrder = await tx.order.findFirst({
          where: { restaurantId: auth.restaurantId },
          orderBy: { orderNo: 'desc' },
          select: { orderNo: true },
        });
        const nextOrderNo = (lastOrder?.orderNo ?? 0) + 1;

        const createdOrder = await tx.order.create({
          data: {
            restaurantId: auth.restaurantId,
            sessionId: auth.sessionId,
            tableId: auth.tableId,
            orderNo: nextOrderNo,
            idempotencyKey,
            status: OrderStatus.PLACED,
            subtotal: paiseToDecimal(subtotalPaise),
            taxTotal: paiseToDecimal(taxTotalPaise),
            discountTotal: paiseToDecimal(0),
            total: paiseToDecimal(totalPaise),
            notes: dto.notes?.trim() || null,
            placedByType: ActorType.CUSTOMER,
            items: {
              create: orderItemCreates,
            },
          },
          include: ORDER_INCLUDE,
        });

        await tx.cartItem.deleteMany({
          where: {
            sessionId: auth.sessionId,
            restaurantId: auth.restaurantId,
          },
        });

        await tx.tableSession.update({
          where: { id: auth.sessionId },
          data: { lastActivityAt: new Date() },
        });

        return { order: createdOrder, idempotentReplay: false };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winningOrder = await this.prisma.order.findUnique({
          where: {
            restaurantId_idempotencyKey: {
              restaurantId: auth.restaurantId,
              idempotencyKey,
            },
          },
          include: ORDER_INCLUDE,
        });
        if (winningOrder && winningOrder.sessionId === auth.sessionId) {
          return { order: serializeOrder(winningOrder), idempotentReplay: true };
        }
      }
      throw err;
    }

    const serialized = serializeOrder(createdResult.order);

    // Emit OrderPlaced and cleared Cart ONLY AFTER DB transaction commit
    if (!createdResult.idempotentReplay) {
      this.realtime.emitToRestaurant(auth.restaurantId, 'order.placed', serialized);
      this.realtime.emitToSession(auth.sessionId, 'order.placed', serialized);
      this.realtime.emitToSession(auth.sessionId, 'cart.updated', {
        sessionId: auth.sessionId,
        tableId: auth.tableId,
        count: 0,
        subtotal: 0,
        version: Date.now(),
        items: [],
      });
      void this.alerts
        ?.scheduleOrderDelayCheckForNewOrder(auth.restaurantId, serialized.id)
        .catch(() => undefined);
    }

    return { order: serialized, idempotentReplay: createdResult.idempotentReplay };
  }

  async listSessionOrders(auth: AuthenticatedGuestSession) {
    const orders = await this.prisma.order.findMany({
      where: {
        restaurantId: auth.restaurantId,
        sessionId: auth.sessionId,
      },
      orderBy: [{ placedAt: 'asc' }, { orderNo: 'asc' }],
      include: ORDER_INCLUDE,
    });

    const serialized = orders.map(serializeOrder);
    let sessionSubtotalPaise = 0;
    let sessionTaxPaise = 0;
    let sessionTotalPaise = 0;
    let activeItemsCount = 0;

    for (const order of serialized) {
      sessionSubtotalPaise += toPaise(order.subtotal);
      sessionTaxPaise += toPaise(order.taxTotal);
      sessionTotalPaise += toPaise(order.total);
      for (const item of order.items) {
        if (item.status !== ItemStatus.CANCELLED) {
          activeItemsCount += item.quantity;
        }
      }
    }

    return {
      sessionId: auth.sessionId,
      tableId: auth.tableId,
      orders: serialized,
      summary: {
        orderCount: serialized.length,
        activeItemsCount,
        subtotal: paiseToNumber(sessionSubtotalPaise),
        taxTotal: paiseToNumber(sessionTaxPaise),
        grandTotal: paiseToNumber(sessionTotalPaise),
      },
    };
  }

  async cancelOrderItem(auth: AuthenticatedGuestSession, orderItemId: string, reason?: string) {
    const txOutput = await this.prisma.$transaction(async (tx) => {
      const item = await tx.orderItem.findFirst({
        where: {
          id: orderItemId,
          restaurantId: auth.restaurantId,
          order: { sessionId: auth.sessionId },
        },
        include: {
          order: {
            include: { items: true },
          },
        },
      });

      if (!item) {
        throw new NotFoundException({
          code: 'ORDER_ITEM_NOT_FOUND',
          message: 'Order item not found in this session',
        });
      }

      if (item.status !== ItemStatus.PENDING && item.status !== ItemStatus.ACCEPTED) {
        throw new ConflictException({
          code: 'ITEM_CANNOT_CANCEL',
          message: 'Items already being prepared or served cannot be cancelled from your phone.',
        });
      }

      await tx.orderItem.update({
        where: { id: item.id },
        data: {
          status: ItemStatus.CANCELLED,
          cancelReason: reason?.trim() || 'Cancelled by guest',
        },
      });

      // Recompute order totals from remaining active items
      const updatedItems = item.order.items.map((row) =>
        row.id === item.id ? { ...row, status: ItemStatus.CANCELLED } : row,
      );

      let subtotalPaise = 0;
      let taxTotalPaise = 0;
      let activeCount = 0;
      for (const row of updatedItems) {
        if (row.status === ItemStatus.CANCELLED) continue;
        activeCount += 1;
        const linePaise = toPaise(row.lineTotal);
        subtotalPaise += linePaise;
        taxTotalPaise += computeLineTaxPaise(linePaise, Number(row.taxRateSnapshot));
      }

      const discountPaise = toPaise(item.order.discountTotal);
      const totalPaise = Math.max(0, subtotalPaise + taxTotalPaise - discountPaise);

      const updatedOrder = await tx.order.update({
        where: { id: item.orderId },
        data: {
          subtotal: paiseToDecimal(subtotalPaise),
          taxTotal: paiseToDecimal(taxTotalPaise),
          total: paiseToDecimal(totalPaise),
          ...(activeCount === 0 ? { status: OrderStatus.CANCELLED } : {}),
        },
        include: ORDER_INCLUDE,
      });

      return updatedOrder;
    });

    const serializedOrder = serializeOrder(txOutput);
    const eventPayload = {
      orderId: serializedOrder.id,
      orderItemId,
      status: ItemStatus.CANCELLED,
      order: serializedOrder,
    };

    this.realtime.emitToRestaurant(auth.restaurantId, 'item.status', eventPayload);
    this.realtime.emitToSession(auth.sessionId, 'item.status', eventPayload);

    return { order: serializedOrder };
  }
}
