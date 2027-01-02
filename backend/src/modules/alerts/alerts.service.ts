import { ConflictException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import {
  ActorType,
  AlertStatus,
  AlertType,
  ItemStatus,
  OrderStatus,
  TableAlert,
  TableStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import {
  AlertQueueService,
  type CheckOrderDelayJobData,
  type EscalateAlertJobData,
} from './alert-queue.service';

export interface AlertThresholds {
  callWaiterEscalateSec: number;
  requestBillEscalateSec: number;
  orderDelayWarnMin: number;
  orderDelayEscalateSec: number;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  callWaiterEscalateSec: 90,
  requestBillEscalateSec: 120,
  orderDelayWarnMin: 5,
  orderDelayEscalateSec: 600,
};

export function parseAlertThresholds(settings: unknown): AlertThresholds {
  const root =
    settings && typeof settings === 'object' ? (settings as Record<string, unknown>) : {};
  const alerts =
    root.alerts && typeof root.alerts === 'object' ? (root.alerts as Record<string, unknown>) : {};

  const numOr = (val: unknown, fallback: number, min: number) => {
    const n = Number(val);
    return Number.isFinite(n) && n >= min ? n : fallback;
  };

  return {
    callWaiterEscalateSec: numOr(
      alerts.callWaiterEscalateSec,
      DEFAULT_ALERT_THRESHOLDS.callWaiterEscalateSec,
      1,
    ),
    requestBillEscalateSec: numOr(
      alerts.requestBillEscalateSec,
      DEFAULT_ALERT_THRESHOLDS.requestBillEscalateSec,
      1,
    ),
    orderDelayWarnMin: numOr(
      alerts.orderDelayWarnMin,
      DEFAULT_ALERT_THRESHOLDS.orderDelayWarnMin,
      1,
    ),
    orderDelayEscalateSec: numOr(
      alerts.orderDelayEscalateSec,
      DEFAULT_ALERT_THRESHOLDS.orderDelayEscalateSec,
      10,
    ),
  };
}

type AlertWithRelations = TableAlert & {
  table?: { label: string } | null;
  assignedTo?: { name: string } | null;
  acknowledgedBy?: { name: string } | null;
  resolvedBy?: { name: string } | null;
};

export interface SerializedAlert {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string | null;
  sessionId: string | null;
  orderItemId: string | null;
  type: AlertType;
  severity: number;
  message: string;
  raisedBy: ActorType;
  status: AlertStatus;
  assignedToId: string | null;
  assignedToName: string | null;
  acknowledgedById: string | null;
  acknowledgedByName: string | null;
  resolvedById: string | null;
  resolvedByName: string | null;
  raisedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  escalated: boolean;
  escalatedAt: string | null;
}

export function serializeAlert(alert: AlertWithRelations): SerializedAlert {
  return {
    id: alert.id,
    restaurantId: alert.restaurantId,
    tableId: alert.tableId,
    tableLabel: alert.table?.label ?? null,
    sessionId: alert.sessionId,
    orderItemId: alert.orderItemId,
    type: alert.type,
    severity: alert.severity,
    message: alert.message,
    raisedBy: alert.raisedBy,
    status: alert.status,
    assignedToId: alert.assignedToId,
    assignedToName: alert.assignedTo?.name ?? null,
    acknowledgedById: alert.acknowledgedById,
    acknowledgedByName: alert.acknowledgedBy?.name ?? null,
    resolvedById: alert.resolvedById,
    resolvedByName: alert.resolvedBy?.name ?? null,
    raisedAt: alert.raisedAt.toISOString(),
    acknowledgedAt: alert.acknowledgedAt ? alert.acknowledgedAt.toISOString() : null,
    resolvedAt: alert.resolvedAt ? alert.resolvedAt.toISOString() : null,
    escalated: alert.escalated,
    escalatedAt: alert.escalatedAt ? alert.escalatedAt.toISOString() : null,
  };
}

const ALERT_INCLUDE = {
  table: { select: { label: true } },
  assignedTo: { select: { name: true } },
  acknowledgedBy: { select: { name: true } },
  resolvedBy: { select: { name: true } },
};

@Injectable()
export class AlertsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly alertQueue: AlertQueueService,
  ) {}

  onModuleInit(): void {
    this.alertQueue.registerHandlers({
      onEscalateAlert: (data) => this.handleEscalationJob(data),
      onCheckOrderDelay: (data) => this.handleOrderDelayJob(data),
    });
  }

  private async getThresholds(restaurantId: string): Promise<AlertThresholds> {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { settings: true },
    });
    return parseAlertThresholds(restaurant?.settings);
  }

  // ===========================================================================
  // Guest Help Bar Actions
  // ===========================================================================

  async callWaiter(
    auth: AuthenticatedGuestSession,
    message?: string,
  ): Promise<{ alert: SerializedAlert; deduplicated: boolean }> {
    return this.raiseGuestAlert(auth, AlertType.CALL_WAITER, message);
  }

  async requestBill(
    auth: AuthenticatedGuestSession,
    message?: string,
  ): Promise<{ alert: SerializedAlert; deduplicated: boolean }> {
    return this.raiseGuestAlert(auth, AlertType.REQUEST_BILL, message);
  }

  private async raiseGuestAlert(
    auth: AuthenticatedGuestSession,
    type: 'CALL_WAITER' | 'REQUEST_BILL',
    customMessage?: string,
  ): Promise<{ alert: SerializedAlert; deduplicated: boolean }> {
    const existing = await this.prisma.tableAlert.findFirst({
      where: {
        restaurantId: auth.restaurantId,
        tableId: auth.tableId,
        sessionId: auth.sessionId,
        type,
        status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
      },
      include: ALERT_INCLUDE,
    });

    if (existing) {
      return { alert: serializeAlert(existing), deduplicated: true };
    }

    const thresholds = await this.getThresholds(auth.restaurantId);
    const txResult = await this.prisma.$transaction(async (tx) => {
      const table = await tx.table.findFirst({
        where: { id: auth.tableId, restaurantId: auth.restaurantId },
        select: { id: true, label: true, status: true, assignedWaiterId: true },
      });
      if (!table) {
        throw new NotFoundException({ code: 'TABLE_NOT_FOUND', message: 'Table not found' });
      }

      const defaultMsg =
        type === AlertType.CALL_WAITER
          ? `${table.label} requested a waiter`
          : `${table.label} requested the bill`;

      const created = await tx.tableAlert.create({
        data: {
          restaurantId: auth.restaurantId,
          tableId: table.id,
          sessionId: auth.sessionId,
          type,
          severity: 2,
          message: customMessage?.trim() || defaultMsg,
          raisedBy: ActorType.CUSTOMER,
          status: AlertStatus.OPEN,
          assignedToId: table.assignedWaiterId,
        },
        include: ALERT_INCLUDE,
      });

      let tableStatusChanged = false;
      if (type === AlertType.REQUEST_BILL && table.status === TableStatus.OCCUPIED) {
        await tx.table.update({
          where: { id: table.id },
          data: { status: TableStatus.PAYMENT_PENDING, statusChangedAt: new Date() },
        });
        await tx.tableStatusLog.create({
          data: {
            restaurantId: auth.restaurantId,
            tableId: table.id,
            fromStatus: TableStatus.OCCUPIED,
            toStatus: TableStatus.PAYMENT_PENDING,
            reason: 'guest_requested_bill',
            actorType: ActorType.CUSTOMER,
          },
        });
        tableStatusChanged = true;
      }

      return { alert: created, tableStatusChanged };
    });

    const serialized = serializeAlert(txResult.alert);
    const escalateSec =
      type === AlertType.CALL_WAITER
        ? thresholds.callWaiterEscalateSec
        : thresholds.requestBillEscalateSec;

    await this.alertQueue.scheduleEscalation(serialized.id, auth.restaurantId, escalateSec * 1000);

    this.realtime.emitToRestaurant(auth.restaurantId, 'alert.raised', serialized);
    this.realtime.emitToSession(auth.sessionId, 'alert.updated', serialized);
    if (txResult.tableStatusChanged) {
      this.realtime.emitToRestaurant(auth.restaurantId, 'table.updated', {
        tableId: auth.tableId,
        status: TableStatus.PAYMENT_PENDING,
        currentSessionId: auth.sessionId,
      });
    }

    return { alert: serialized, deduplicated: false };
  }

  async listGuestSessionAlerts(auth: AuthenticatedGuestSession) {
    const alerts = await this.prisma.tableAlert.findMany({
      where: {
        restaurantId: auth.restaurantId,
        sessionId: auth.sessionId,
        status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
      },
      orderBy: { raisedAt: 'desc' },
      include: ALERT_INCLUDE,
    });
    return { alerts: alerts.map(serializeAlert) };
  }

  // ===========================================================================
  // Staff Alert Listing & Transitions: OPEN -> ACKNOWLEDGED -> RESOLVED
  // ===========================================================================

  async listStaffAlerts(
    restaurantId: string,
    role: UserRole,
    userId: string,
    filters: {
      status?: AlertStatus | 'ALL';
      tableId?: string;
      type?: AlertType;
      assignedTo?: string;
    },
  ) {
    const statusFilter =
      filters.status === 'ALL'
        ? undefined
        : filters.status
          ? filters.status
          : { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] };

    const alerts = await this.prisma.tableAlert.findMany({
      where: {
        restaurantId,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(filters.tableId ? { tableId: filters.tableId } : {}),
        ...(role === UserRole.KITCHEN
          ? { type: AlertType.ORDER_DELAYED }
          : filters.type
            ? { type: filters.type }
            : {}),
        ...(filters.assignedTo === 'me' ? { assignedToId: userId } : {}),
      },
      orderBy: [{ escalated: 'desc' }, { severity: 'desc' }, { raisedAt: 'asc' }],
      include: ALERT_INCLUDE,
    });

    return {
      alerts: alerts.map(serializeAlert),
      queueMode: this.alertQueue.mode,
      serverTime: new Date().toISOString(),
    };
  }

  async acknowledgeAlert(restaurantId: string, alertId: string, userId: string) {
    const existing = await this.prisma.tableAlert.findFirst({
      where: { id: alertId, restaurantId },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Alert not found' });
    }
    if (existing.status === AlertStatus.RESOLVED) {
      throw new ConflictException({
        code: 'ALERT_ALREADY_RESOLVED',
        message: 'Resolved alerts cannot be acknowledged.',
      });
    }
    if (existing.status === AlertStatus.ACKNOWLEDGED) {
      const current = await this.prisma.tableAlert.findFirstOrThrow({
        where: { id: alertId, restaurantId },
        include: ALERT_INCLUDE,
      });
      return { alert: serializeAlert(current) };
    }

    const updated = await this.prisma.tableAlert.update({
      where: { id: alertId },
      data: {
        status: AlertStatus.ACKNOWLEDGED,
        acknowledgedById: userId,
        acknowledgedAt: new Date(),
      },
      include: ALERT_INCLUDE,
    });

    await this.alertQueue.cancelEscalation(alertId);

    const serialized = serializeAlert(updated);
    this.realtime.emitToRestaurant(restaurantId, 'alert.updated', serialized);
    if (serialized.sessionId) {
      this.realtime.emitToSession(serialized.sessionId, 'alert.updated', serialized);
    }

    return { alert: serialized };
  }

  async resolveAlert(restaurantId: string, alertId: string, userId: string) {
    const existing = await this.prisma.tableAlert.findFirst({
      where: { id: alertId, restaurantId },
    });
    if (!existing) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Alert not found' });
    }
    if (existing.status === AlertStatus.RESOLVED) {
      throw new ConflictException({
        code: 'ALERT_ALREADY_RESOLVED',
        message: 'Alert is already resolved.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.tableAlert.update({
      where: { id: alertId },
      data: {
        status: AlertStatus.RESOLVED,
        acknowledgedById: existing.acknowledgedById ?? userId,
        acknowledgedAt: existing.acknowledgedAt ?? now,
        resolvedById: userId,
        resolvedAt: now,
      },
      include: ALERT_INCLUDE,
    });

    await this.alertQueue.cancelEscalation(alertId);

    const serialized = serializeAlert(updated);
    this.realtime.emitToRestaurant(restaurantId, 'alert.updated', serialized);
    if (serialized.sessionId) {
      this.realtime.emitToSession(serialized.sessionId, 'alert.updated', serialized);
    }

    return { alert: serialized };
  }

  // ===========================================================================
  // Delayed Order Monitoring & Automatic Escalation (BullMQ handlers)
  // ===========================================================================

  async scheduleOrderDelayCheckForNewOrder(restaurantId: string, orderId: string): Promise<void> {
    const thresholds = await this.getThresholds(restaurantId);
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, restaurantId },
      include: {
        items: {
          where: { status: { not: ItemStatus.CANCELLED } },
          include: { menuItem: { select: { prepTimeMin: true } } },
        },
      },
    });
    if (!order || order.items.length === 0) return;

    const minPrepMin = Math.min(...order.items.map((i) => i.menuItem?.prepTimeMin ?? 15));
    const delayMs = (minPrepMin + thresholds.orderDelayWarnMin) * 60_000;
    await this.alertQueue.scheduleOrderDelayCheck(orderId, restaurantId, delayMs);
  }

  async handleEscalationJob(data: EscalateAlertJobData): Promise<void> {
    const existing = await this.prisma.tableAlert.findFirst({
      where: { id: data.alertId, restaurantId: data.restaurantId },
    });
    if (!existing || existing.status !== AlertStatus.OPEN || existing.escalated) {
      return;
    }

    const updated = await this.prisma.tableAlert.update({
      where: { id: existing.id },
      data: {
        escalated: true,
        escalatedAt: new Date(),
        severity: 3,
      },
      include: ALERT_INCLUDE,
    });

    const serialized = serializeAlert(updated);
    this.realtime.emitToRestaurant(data.restaurantId, 'alert.updated', serialized);
    this.realtime.emitToManagers(data.restaurantId, 'alert.escalated', serialized);
  }

  async handleOrderDelayJob(data: CheckOrderDelayJobData): Promise<void> {
    const thresholds = await this.getThresholds(data.restaurantId);
    const order = await this.prisma.order.findFirst({
      where: { id: data.orderId, restaurantId: data.restaurantId },
      include: {
        table: { select: { label: true, assignedWaiterId: true } },
        items: {
          include: { menuItem: { select: { prepTimeMin: true } } },
        },
      },
    });

    if (
      !order ||
      order.status === OrderStatus.SERVED ||
      order.status === OrderStatus.READY ||
      order.status === OrderStatus.CANCELLED
    ) {
      return;
    }

    const nowMs = Date.now();
    let nextCheckInMs: number | null = null;

    for (const item of order.items) {
      if (
        item.status === ItemStatus.READY ||
        item.status === ItemStatus.SERVED ||
        item.status === ItemStatus.CANCELLED
      ) {
        continue;
      }

      const prepMin = item.menuItem?.prepTimeMin ?? 15;
      const dueMs = order.placedAt.getTime() + (prepMin + thresholds.orderDelayWarnMin) * 60_000;
      const remainingMs = dueMs - nowMs;

      if (remainingMs > 0) {
        nextCheckInMs = nextCheckInMs === null ? remainingMs : Math.min(nextCheckInMs, remainingMs);
        continue;
      }

      const existingAlert = await this.prisma.tableAlert.findFirst({
        where: {
          restaurantId: data.restaurantId,
          type: AlertType.ORDER_DELAYED,
          orderItemId: item.id,
          status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
        },
      });
      if (existingAlert) continue;

      const created = await this.prisma.tableAlert.create({
        data: {
          restaurantId: data.restaurantId,
          tableId: order.tableId,
          sessionId: order.sessionId,
          orderItemId: item.id,
          type: AlertType.ORDER_DELAYED,
          severity: 2,
          message: `${order.table.label}: ${item.nameSnapshot} is delayed past ${prepMin + thresholds.orderDelayWarnMin} min`,
          raisedBy: ActorType.SYSTEM,
          status: AlertStatus.OPEN,
          assignedToId: order.table.assignedWaiterId,
        },
        include: ALERT_INCLUDE,
      });

      const serialized = serializeAlert(created);
      await this.alertQueue.scheduleEscalation(
        serialized.id,
        data.restaurantId,
        thresholds.orderDelayEscalateSec * 1000,
      );
      this.realtime.emitToRestaurant(data.restaurantId, 'alert.raised', serialized);
    }

    if (nextCheckInMs !== null) {
      await this.alertQueue.scheduleOrderDelayCheck(data.orderId, data.restaurantId, nextCheckInMs);
    }
  }
}
