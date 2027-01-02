import { ConflictException } from '@nestjs/common';
import {
  ActorType,
  AlertStatus,
  AlertType,
  ItemStatus,
  OrderStatus,
  TableStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import { AlertQueueService } from './alert-queue.service';
import { AlertsService, parseAlertThresholds } from './alerts.service';

const AUTH: AuthenticatedGuestSession = {
  sessionId: 'sess-1',
  tableId: 'tbl-1',
  restaurantId: 'rest-1',
  qrTokenHash: 'hash',
};

function makeAlertRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'alt-1',
    restaurantId: 'rest-1',
    tableId: 'tbl-1',
    sessionId: 'sess-1',
    orderItemId: null,
    type: AlertType.CALL_WAITER,
    severity: 2,
    message: 'T04 requested a waiter',
    raisedBy: ActorType.CUSTOMER,
    status: AlertStatus.OPEN,
    assignedToId: 'waiter-1',
    acknowledgedById: null,
    resolvedById: null,
    raisedAt: new Date('2027-01-02T06:00:00Z'),
    acknowledgedAt: null,
    resolvedAt: null,
    escalated: false,
    escalatedAt: null,
    table: { label: 'T04' },
    assignedTo: { name: 'Kiran Verma' },
    acknowledgedBy: null,
    resolvedBy: null,
    ...overrides,
  };
}

describe('AlertsService', () => {
  it('parses configured escalation thresholds with safe defaults', () => {
    expect(parseAlertThresholds({})).toEqual({
      callWaiterEscalateSec: 90,
      requestBillEscalateSec: 120,
      orderDelayWarnMin: 5,
      orderDelayEscalateSec: 600,
    });
    expect(
      parseAlertThresholds({
        alerts: {
          callWaiterEscalateSec: 45,
          requestBillEscalateSec: 60,
          orderDelayWarnMin: 3,
        },
      }),
    ).toEqual({
      callWaiterEscalateSec: 45,
      requestBillEscalateSec: 60,
      orderDelayWarnMin: 3,
      orderDelayEscalateSec: 600,
    });
  });

  it('creates CALL_WAITER alert, schedules configured escalation, and deduplicates repeat taps', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const scheduleEscalation = jest.fn().mockResolvedValue(undefined);
    const realtime = { emitToRestaurant, emitToSession } as unknown as RealtimeGateway;
    const queue = {
      scheduleEscalation,
      cancelEscalation: jest.fn(),
    } as unknown as AlertQueueService;

    const created = makeAlertRow();
    const tx = {
      table: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tbl-1',
          label: 'T04',
          status: TableStatus.OCCUPIED,
          assignedWaiterId: 'waiter-1',
        }),
      },
      tableAlert: {
        create: jest.fn().mockResolvedValue(created),
      },
    };
    const prisma = {
      restaurant: {
        findUnique: jest
          .fn()
          .mockResolvedValue({ settings: { alerts: { callWaiterEscalateSec: 45 } } }),
      },
      tableAlert: {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(created),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new AlertsService(prisma, realtime, queue);
    const first = await service.callWaiter(AUTH);
    expect(first.deduplicated).toBe(false);
    expect(scheduleEscalation).toHaveBeenCalledWith('alt-1', 'rest-1', 45_000);
    expect(emitToRestaurant).toHaveBeenCalledWith('rest-1', 'alert.raised', first.alert);
    expect(emitToSession).toHaveBeenCalledWith('sess-1', 'alert.updated', first.alert);

    const repeat = await service.callWaiter(AUTH);
    expect(repeat.deduplicated).toBe(true);
    expect(scheduleEscalation).toHaveBeenCalledTimes(1);
  });

  it('sets OCCUPIED table to PAYMENT_PENDING and logs status when guest requests bill', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const scheduleEscalation = jest.fn().mockResolvedValue(undefined);
    const tableUpdate = jest.fn().mockResolvedValue({});
    const statusLogCreate = jest.fn().mockResolvedValue({});

    const tx = {
      table: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tbl-1',
          label: 'T04',
          status: TableStatus.OCCUPIED,
          assignedWaiterId: 'waiter-1',
        }),
        update: tableUpdate,
      },
      tableAlert: {
        create: jest.fn().mockResolvedValue(makeAlertRow({ type: AlertType.REQUEST_BILL })),
      },
      tableStatusLog: { create: statusLogCreate },
    };
    const prisma = {
      restaurant: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      tableAlert: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new AlertsService(
      prisma,
      { emitToRestaurant, emitToSession } as unknown as RealtimeGateway,
      { scheduleEscalation } as unknown as AlertQueueService,
    );

    const res = await service.requestBill(AUTH);
    expect(res.alert.type).toBe(AlertType.REQUEST_BILL);
    expect(tableUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: TableStatus.PAYMENT_PENDING }),
      }),
    );
    expect(statusLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          fromStatus: TableStatus.OCCUPIED,
          toStatus: TableStatus.PAYMENT_PENDING,
          reason: 'guest_requested_bill',
        }),
      }),
    );
    expect(scheduleEscalation).toHaveBeenCalledWith('alt-1', 'rest-1', 120_000);
    expect(emitToRestaurant).toHaveBeenCalledWith(
      'rest-1',
      'table.updated',
      expect.objectContaining({ tableId: 'tbl-1', status: TableStatus.PAYMENT_PENDING }),
    );
  });

  it('acknowledges OPEN alert and cancels pending escalation timer; rejects acknowledging RESOLVED', async () => {
    const emitToRestaurant = jest.fn();
    const emitToSession = jest.fn();
    const cancelEscalation = jest.fn().mockResolvedValue(undefined);
    const alertUpdate = jest
      .fn()
      .mockResolvedValue(
        makeAlertRow({ status: AlertStatus.ACKNOWLEDGED, acknowledgedById: 'w-1' }),
      );

    const prisma = {
      tableAlert: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(makeAlertRow({ status: AlertStatus.OPEN }))
          .mockResolvedValueOnce(makeAlertRow({ status: AlertStatus.RESOLVED })),
        update: alertUpdate,
      },
    } as unknown as PrismaService;

    const service = new AlertsService(
      prisma,
      { emitToRestaurant, emitToSession } as unknown as RealtimeGateway,
      { cancelEscalation } as unknown as AlertQueueService,
    );

    const res = await service.acknowledgeAlert('rest-1', 'alt-1', 'w-1');
    expect(res.alert.status).toBe(AlertStatus.ACKNOWLEDGED);
    expect(cancelEscalation).toHaveBeenCalledWith('alt-1');
    expect(emitToRestaurant).toHaveBeenCalledWith('rest-1', 'alert.updated', res.alert);

    await expect(service.acknowledgeAlert('rest-1', 'alt-1', 'w-1')).rejects.toThrow(
      ConflictException,
    );
  });

  it('escalates unacknowledged OPEN alert to manager and ignores ACKNOWLEDGED alerts', async () => {
    const emitToRestaurant = jest.fn();
    const emitToManagers = jest.fn();
    const alertUpdate = jest.fn().mockResolvedValue(makeAlertRow({ escalated: true, severity: 3 }));

    const prisma = {
      tableAlert: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(makeAlertRow({ status: AlertStatus.OPEN, escalated: false }))
          .mockResolvedValueOnce(
            makeAlertRow({ status: AlertStatus.ACKNOWLEDGED, escalated: false }),
          ),
        update: alertUpdate,
      },
    } as unknown as PrismaService;

    const service = new AlertsService(
      prisma,
      { emitToRestaurant, emitToManagers } as unknown as RealtimeGateway,
      {} as AlertQueueService,
    );

    await service.handleEscalationJob({ alertId: 'alt-1', restaurantId: 'rest-1' });
    expect(alertUpdate).toHaveBeenCalledTimes(1);
    expect(emitToManagers).toHaveBeenCalledWith(
      'rest-1',
      'alert.escalated',
      expect.objectContaining({ id: 'alt-1', escalated: true, severity: 3 }),
    );

    await service.handleEscalationJob({ alertId: 'alt-1', restaurantId: 'rest-1' });
    expect(alertUpdate).toHaveBeenCalledTimes(1);
  });

  it('raises ORDER_DELAYED alert once when an item passes prepTimeMin + orderDelayWarnMin', async () => {
    const emitToRestaurant = jest.fn();
    const scheduleEscalation = jest.fn().mockResolvedValue(undefined);
    const alertCreate = jest
      .fn()
      .mockResolvedValue(makeAlertRow({ type: AlertType.ORDER_DELAYED, orderItemId: 'oi-1' }));

    const oldPlacedAt = new Date(Date.now() - 25 * 60_000);
    const prisma = {
      restaurant: { findUnique: jest.fn().mockResolvedValue({ settings: {} }) },
      order: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'ord-1',
          tableId: 'tbl-1',
          sessionId: 'sess-1',
          status: OrderStatus.IN_PROGRESS,
          placedAt: oldPlacedAt,
          table: { label: 'T04', assignedWaiterId: 'waiter-1' },
          items: [
            {
              id: 'oi-1',
              nameSnapshot: 'Paneer Tikka',
              status: ItemStatus.PREPARING,
              menuItem: { prepTimeMin: 15 },
            },
          ],
        }),
      },
      tableAlert: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: alertCreate,
      },
    } as unknown as PrismaService;

    const service = new AlertsService(
      prisma,
      { emitToRestaurant } as unknown as RealtimeGateway,
      { scheduleEscalation, scheduleOrderDelayCheck: jest.fn() } as unknown as AlertQueueService,
    );

    await service.handleOrderDelayJob({ orderId: 'ord-1', restaurantId: 'rest-1' });
    expect(alertCreate).toHaveBeenCalledTimes(1);
    expect(scheduleEscalation).toHaveBeenCalledWith('alt-1', 'rest-1', 600_000);
    expect(emitToRestaurant).toHaveBeenCalledWith(
      'rest-1',
      'alert.raised',
      expect.objectContaining({ type: AlertType.ORDER_DELAYED }),
    );
  });
});
