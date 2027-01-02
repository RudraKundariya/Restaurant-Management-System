import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ActorType,
  ItemStatus,
  OrderStatus,
  Prisma,
  SessionStatus,
  TableStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AlertsService } from '../alerts/alerts.service';
import {
  computeLineTaxPaise,
  deriveRestaurantLockKey,
  IDEMPOTENCY_KEY_REGEX,
  ORDER_INCLUDE,
  paiseToDecimal,
  paiseToNumber,
  serializeOrder,
  toPaise,
  type SerializedOrder,
  type SerializedOrderModifier,
} from '../orders/orders.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PlaceStaffOrderDto } from './dto/waiter.dto';

const MENU_ITEM_WITH_OPTIONS = {
  variants: { orderBy: { sortOrder: 'asc' as const } },
  modifierGroups: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      modifiers: { orderBy: { sortOrder: 'asc' as const } },
    },
  },
};

const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  OrderStatus.PLACED,
  OrderStatus.CONFIRMED,
  OrderStatus.IN_PROGRESS,
  OrderStatus.READY,
];

@Injectable()
export class WaiterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    @Optional() private readonly alerts?: AlertsService,
  ) {}

  async getTablesOverview(restaurantId: string, userId: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [floors, activeSessions, orders] = await Promise.all([
      this.prisma.floor.findMany({
        where: { restaurantId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          tables: {
            where: { restaurantId, isActive: true },
            orderBy: { label: 'asc' },
            include: {
              assignedWaiter: {
                select: { id: true, name: true },
              },
            },
          },
        },
      }),
      this.prisma.tableSession.findMany({
        where: { restaurantId, status: SessionStatus.ACTIVE },
        select: { id: true, tableId: true, guestCount: true, startedAt: true },
        orderBy: { startedAt: 'desc' },
      }),
      this.prisma.order.findMany({
        where: {
          restaurantId,
          status: { not: OrderStatus.CANCELLED },
          OR: [
            { status: { in: ACTIVE_ORDER_STATUSES } },
            { status: OrderStatus.SERVED, placedAt: { gte: startOfToday } },
          ],
        },
        orderBy: [{ placedAt: 'asc' }, { orderNo: 'asc' }],
        include: ORDER_INCLUDE,
      }),
    ]);

    const activeSessionByTableId = new Map<
      string,
      { id: string; guestCount: number | null; startedAt: Date }
    >();
    for (const s of activeSessions) {
      if (!activeSessionByTableId.has(s.tableId)) {
        activeSessionByTableId.set(s.tableId, s);
      }
    }

    const serializedOrders = orders.map(serializeOrder);
    const ordersByTableId = new Map<string, SerializedOrder[]>();
    for (const order of serializedOrders) {
      const list = ordersByTableId.get(order.tableId) ?? [];
      list.push(order);
      ordersByTableId.set(order.tableId, list);
    }

    let totalTables = 0;
    let myTablesCount = 0;
    let occupiedTablesCount = 0;
    let readyItemsCount = 0;
    let tablesWithReadyItems = 0;
    let activeOrdersCount = 0;

    const mappedFloors = floors.map((floor) => ({
      id: floor.id,
      name: floor.name,
      sortOrder: floor.sortOrder,
      tables: floor.tables.map((table) => {
        totalTables += 1;
        const isAssignedToMe = table.assignedWaiterId === userId;
        if (isAssignedToMe) myTablesCount += 1;

        if (table.status === TableStatus.OCCUPIED || table.status === TableStatus.PAYMENT_PENDING) {
          occupiedTablesCount += 1;
        }

        const session = activeSessionByTableId.get(table.id) ?? null;
        const tableOrders = ordersByTableId.get(table.id) ?? [];

        // Focus bill/orders on current active session when one exists; otherwise show today's active/recent
        const scopedOrders = session
          ? tableOrders.filter((o) => o.sessionId === session.id)
          : tableOrders.filter((o) => o.status !== OrderStatus.SERVED);

        let pendingItemCount = 0;
        let preparingItemCount = 0;
        let readyItemCount = 0;
        let servedItemCount = 0;
        let activeOrderCount = 0;
        let openBillPaise = 0;

        for (const order of scopedOrders) {
          if (order.status !== OrderStatus.SERVED && order.status !== OrderStatus.CANCELLED) {
            activeOrderCount += 1;
            activeOrdersCount += 1;
          }
          openBillPaise += toPaise(order.total);
          for (const item of order.items) {
            if (item.status === ItemStatus.PENDING || item.status === ItemStatus.ACCEPTED) {
              pendingItemCount += item.quantity;
            } else if (item.status === ItemStatus.PREPARING) {
              preparingItemCount += item.quantity;
            } else if (item.status === ItemStatus.READY) {
              readyItemCount += item.quantity;
            } else if (item.status === ItemStatus.SERVED) {
              servedItemCount += item.quantity;
            }
          }
        }

        if (readyItemCount > 0) {
          tablesWithReadyItems += 1;
          readyItemsCount += readyItemCount;
        }

        return {
          id: table.id,
          restaurantId: table.restaurantId,
          floorId: table.floorId,
          floorName: floor.name,
          label: table.label,
          capacity: table.capacity,
          shape: table.shape as 'round' | 'square' | 'rect',
          posX: Number(table.posX),
          posY: Number(table.posY),
          width: Number(table.width),
          height: Number(table.height),
          status: table.status,
          statusChangedAt: table.statusChangedAt.toISOString(),
          assignedWaiterId: table.assignedWaiterId,
          assignedWaiterName: table.assignedWaiter?.name ?? null,
          isAssignedToMe,
          activeSessionId: session?.id ?? table.currentSessionId,
          guestCount: session?.guestCount ?? null,
          sessionStartedAt: session ? session.startedAt.toISOString() : null,
          activeOrderCount,
          pendingItemCount,
          preparingItemCount,
          readyItemCount,
          servedItemCount,
          openBillTotal: paiseToNumber(openBillPaise),
          orders: scopedOrders,
        };
      }),
    }));

    return {
      floors: mappedFloors,
      stats: {
        totalTables,
        myTablesCount,
        occupiedTablesCount,
        readyItemsCount,
        tablesWithReadyItems,
        activeOrdersCount,
      },
      serverTime: new Date().toISOString(),
    };
  }

  async listOrders(restaurantId: string) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const orders = await this.prisma.order.findMany({
      where: {
        restaurantId,
        OR: [
          { status: { in: ACTIVE_ORDER_STATUSES } },
          { status: OrderStatus.SERVED, placedAt: { gte: startOfToday } },
        ],
      },
      orderBy: [{ placedAt: 'desc' }, { orderNo: 'desc' }],
      include: ORDER_INCLUDE,
    });

    return {
      orders: orders.map(serializeOrder),
      serverTime: new Date().toISOString(),
    };
  }

  async placeOrder(
    restaurantId: string,
    userId: string,
    dto: PlaceStaffOrderDto,
    headerIdempotencyKey?: string,
  ): Promise<{ order: SerializedOrder; idempotentReplay: boolean }> {
    const idempotencyKey = headerIdempotencyKey?.trim() || dto.idempotencyKey?.trim() || '';
    if (!IDEMPOTENCY_KEY_REGEX.test(idempotencyKey)) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'A valid Idempotency-Key header (8–80 chars: letters, digits, ._:-) is required.',
      });
    }

    const existingFast = await this.prisma.order.findUnique({
      where: {
        restaurantId_idempotencyKey: {
          restaurantId,
          idempotencyKey,
        },
      },
      include: ORDER_INCLUDE,
    });

    if (existingFast) {
      if (existingFast.tableId !== dto.tableId) {
        throw new ConflictException({
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          message: 'Idempotency key is already used by another order.',
        });
      }
      return { order: serializeOrder(existingFast), idempotentReplay: true };
    }

    let createdResult: {
      order: Prisma.OrderGetPayload<{ include: typeof ORDER_INCLUDE }>;
      idempotentReplay: boolean;
      tableChanged: boolean;
      tableStatus: TableStatus;
      sessionId: string;
    };

    try {
      createdResult = await this.prisma.$transaction(async (tx) => {
        // Row lock target table so concurrent taps serialize cleanly
        const lockedTables = await tx.$queryRaw<
          Array<{ id: string; status: TableStatus; current_session_id: string | null }>
        >`
          SELECT id, status, current_session_id
          FROM tables
          WHERE id = ${dto.tableId} AND restaurant_id = ${restaurantId} AND is_active = true
          FOR UPDATE
        `;

        const tableRow = lockedTables[0];
        if (!tableRow) {
          throw new NotFoundException({
            code: 'TABLE_NOT_FOUND',
            message: 'Selected table was not found.',
          });
        }

        if (tableRow.status === TableStatus.OUT_OF_SERVICE) {
          throw new ConflictException({
            code: 'TABLE_OUT_OF_SERVICE',
            message: 'Cannot place an order on an out-of-service table.',
          });
        }

        // Re-check idempotency inside lock
        const existingInTx = await tx.order.findUnique({
          where: {
            restaurantId_idempotencyKey: {
              restaurantId,
              idempotencyKey,
            },
          },
          include: ORDER_INCLUDE,
        });
        if (existingInTx) {
          if (existingInTx.tableId !== dto.tableId) {
            throw new ConflictException({
              code: 'IDEMPOTENCY_KEY_CONFLICT',
              message: 'Idempotency key is already used by another order.',
            });
          }
          return {
            order: existingInTx,
            idempotentReplay: true,
            tableChanged: false,
            tableStatus: tableRow.status,
            sessionId: existingInTx.sessionId,
          };
        }

        // Reuse active session on this table, or create one opened by staff
        let activeSession = tableRow.current_session_id
          ? await tx.tableSession.findFirst({
              where: {
                id: tableRow.current_session_id,
                restaurantId,
                status: SessionStatus.ACTIVE,
              },
              select: { id: true },
            })
          : null;

        if (!activeSession) {
          activeSession = await tx.tableSession.findFirst({
            where: {
              restaurantId,
              tableId: dto.tableId,
              status: SessionStatus.ACTIVE,
            },
            orderBy: { startedAt: 'desc' },
            select: { id: true },
          });
        }

        let tableChanged = false;
        let nextTableStatus = tableRow.status;

        if (!activeSession) {
          activeSession = await tx.tableSession.create({
            data: {
              restaurantId,
              tableId: dto.tableId,
              status: SessionStatus.ACTIVE,
              openedBy: ActorType.STAFF,
              guestCount: dto.guestCount ?? null,
            },
            select: { id: true },
          });

          const now = new Date();
          if (tableRow.status === TableStatus.AVAILABLE) {
            nextTableStatus = TableStatus.OCCUPIED;
            await tx.table.update({
              where: { id: dto.tableId },
              data: {
                currentSessionId: activeSession.id,
                status: TableStatus.OCCUPIED,
                statusChangedAt: now,
              },
            });
            await tx.tableStatusLog.create({
              data: {
                restaurantId,
                tableId: dto.tableId,
                fromStatus: TableStatus.AVAILABLE,
                toStatus: TableStatus.OCCUPIED,
                reason: 'waiter_order_opened',
                actorType: ActorType.STAFF,
                actorId: userId,
              },
            });
          } else {
            await tx.table.update({
              where: { id: dto.tableId },
              data: { currentSessionId: activeSession.id },
            });
          }
          tableChanged = true;
        }

        // Load authoritative menu items & pricing from DB
        const uniqueMenuIds = Array.from(new Set(dto.items.map((i) => i.menuItemId)));
        const menuItems = await tx.menuItem.findMany({
          where: {
            restaurantId,
            id: { in: uniqueMenuIds },
          },
          include: MENU_ITEM_WITH_OPTIONS,
        });
        const menuById = new Map(menuItems.map((m) => [m.id, m]));

        let subtotalPaise = 0;
        let taxTotalPaise = 0;
        const orderItemCreates: Prisma.OrderItemCreateWithoutOrderInput[] = [];

        for (const line of dto.items) {
          const item = menuById.get(line.menuItemId);
          if (!item || !item.isActive) {
            throw new NotFoundException({
              code: 'MENU_ITEM_NOT_FOUND',
              message: 'One of the selected menu items was not found.',
            });
          }
          if (!item.isAvailable) {
            throw new ConflictException({
              code: 'ITEM_SOLD_OUT',
              message: `"${item.name}" is currently sold out.`,
            });
          }

          let variantName: string | null = null;
          let basePaise = toPaise(item.price);
          if (item.variants.length > 0) {
            const matchedVariant = item.variants.find((v) => v.id === line.variantId);
            if (!matchedVariant) {
              throw new BadRequestException({
                code: 'INVALID_VARIANT',
                message: `Please select a valid portion for "${item.name}".`,
              });
            }
            variantName = matchedVariant.name;
            basePaise = toPaise(matchedVariant.price);
          }

          const selectedIdSet = new Set(line.modifierIds ?? []);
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
          const lineTotalPaise = unitPricePaise * line.quantity;
          const taxRate = Number(item.taxRate);
          const lineTaxPaise = computeLineTaxPaise(lineTotalPaise, taxRate);

          subtotalPaise += lineTotalPaise;
          taxTotalPaise += lineTaxPaise;

          orderItemCreates.push({
            restaurant: { connect: { id: restaurantId } },
            menuItem: { connect: { id: item.id } },
            variantId: item.variants.length > 0 ? (line.variantId ?? null) : null,
            nameSnapshot: item.name,
            variantNameSnapshot: variantName,
            unitPrice: paiseToDecimal(unitPricePaise),
            taxRateSnapshot: new Prisma.Decimal(taxRate.toFixed(2)),
            quantity: line.quantity,
            modifiersSnapshot: modifiersSnapshot as unknown as Prisma.InputJsonValue,
            lineTotal: paiseToDecimal(lineTotalPaise),
            status: ItemStatus.PENDING,
            instructions: line.note?.trim() || null,
          });
        }

        const totalPaise = subtotalPaise + taxTotalPaise;

        const lockKey = deriveRestaurantLockKey(restaurantId);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${lockKey})`;

        const lastOrder = await tx.order.findFirst({
          where: { restaurantId },
          orderBy: { orderNo: 'desc' },
          select: { orderNo: true },
        });
        const nextOrderNo = (lastOrder?.orderNo ?? 0) + 1;

        const createdOrder = await tx.order.create({
          data: {
            restaurantId,
            sessionId: activeSession.id,
            tableId: dto.tableId,
            orderNo: nextOrderNo,
            idempotencyKey,
            status: OrderStatus.PLACED,
            subtotal: paiseToDecimal(subtotalPaise),
            taxTotal: paiseToDecimal(taxTotalPaise),
            discountTotal: paiseToDecimal(0),
            total: paiseToDecimal(totalPaise),
            notes: dto.notes?.trim() || null,
            placedByType: ActorType.STAFF,
            placedByUserId: userId,
            items: { create: orderItemCreates },
          },
          include: ORDER_INCLUDE,
        });

        await tx.tableSession.update({
          where: { id: activeSession.id },
          data: { lastActivityAt: new Date() },
        });

        return {
          order: createdOrder,
          idempotentReplay: false,
          tableChanged,
          tableStatus: nextTableStatus,
          sessionId: activeSession.id,
        };
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const winningOrder = await this.prisma.order.findUnique({
          where: {
            restaurantId_idempotencyKey: {
              restaurantId,
              idempotencyKey,
            },
          },
          include: ORDER_INCLUDE,
        });
        if (winningOrder && winningOrder.tableId === dto.tableId) {
          return { order: serializeOrder(winningOrder), idempotentReplay: true };
        }
      }
      throw err;
    }

    const serialized = serializeOrder(createdResult.order);

    if (!createdResult.idempotentReplay) {
      this.realtime.emitToRestaurant(restaurantId, 'order.placed', serialized);
      this.realtime.emitToSession(createdResult.sessionId, 'order.placed', serialized);
      if (createdResult.tableChanged) {
        this.realtime.emitToRestaurant(restaurantId, 'table.updated', {
          tableId: dto.tableId,
          status: createdResult.tableStatus,
          currentSessionId: createdResult.sessionId,
        });
      }
      void this.alerts
        ?.scheduleOrderDelayCheckForNewOrder(restaurantId, serialized.id)
        .catch(() => undefined);
    }

    return { order: serialized, idempotentReplay: createdResult.idempotentReplay };
  }
}
