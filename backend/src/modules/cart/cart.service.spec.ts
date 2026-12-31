import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import { buildHashedCartLineKey, CartService } from './cart.service';

const AUTH: AuthenticatedGuestSession = {
  sessionId: 'sess-1',
  tableId: 'tbl-1',
  restaurantId: 'rest-1',
  qrTokenHash: 'hash',
};

const PANEER_ITEM = {
  id: 'item-1',
  restaurantId: 'rest-1',
  name: 'Paneer Tikka',
  isVeg: true,
  isActive: true,
  isAvailable: true,
  imageUrl: null,
  price: '260.00',
  variants: [
    { id: 'var-half', name: 'Half', price: '160.00', sortOrder: 1 },
    { id: 'var-full', name: 'Full', price: '260.00', sortOrder: 2 },
  ],
  modifierGroups: [
    {
      id: 'mg-spice',
      name: 'Spice level',
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      modifiers: [
        { id: 'mod-mild', name: 'Mild', priceDelta: '0.00', sortOrder: 1 },
        { id: 'mod-hot', name: 'Spicy', priceDelta: '0.00', sortOrder: 2 },
      ],
    },
    {
      id: 'mg-extra',
      name: 'Extras',
      minSelect: 0,
      maxSelect: 1,
      sortOrder: 2,
      modifiers: [
        { id: 'mod-chutney', name: 'Mint chutney', priceDelta: '20.00', sortOrder: 1 },
        { id: 'mod-cheese', name: 'Cheese dip', priceDelta: '40.00', sortOrder: 2 },
      ],
    },
  ],
};

describe('CartService', () => {
  function setup(cartRows: Array<Record<string, unknown>> = [], menuItem: unknown = PANEER_ITEM) {
    const emitToSession = jest.fn();
    const realtime = { emitToSession } as unknown as RealtimeGateway;
    const cartItemCreate = jest.fn().mockResolvedValue({});
    const cartItemUpdate = jest.fn().mockResolvedValue({});
    const cartItemDelete = jest.fn().mockResolvedValue({});
    const cartItemDeleteMany = jest.fn().mockResolvedValue({ count: 1 });
    const tableSessionUpdate = jest.fn().mockResolvedValue({});

    const tx = {
      cartItem: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: cartItemCreate,
        update: cartItemUpdate,
        delete: cartItemDelete,
        deleteMany: cartItemDeleteMany,
      },
      tableSession: { update: tableSessionUpdate },
    };

    const prisma = {
      menuItem: {
        findFirst: jest.fn().mockResolvedValue(menuItem),
      },
      cartItem: {
        findMany: jest.fn().mockResolvedValue(cartRows),
        findFirst: jest.fn().mockResolvedValue(cartRows[0] ?? null),
        deleteMany: cartItemDeleteMany,
      },
      tableSession: { update: tableSessionUpdate },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    return {
      service: new CartService(prisma, realtime),
      emitToSession,
      tx,
      cartItemCreate,
      cartItemUpdate,
    };
  }

  it('produces fixed 64-char SHA-256 line keys independent of modifier order', () => {
    const k1 = buildHashedCartLineKey('item-1', 'var-1', ['b', 'a'], 'Less Oil ');
    const k2 = buildHashedCartLineKey('item-1', 'var-1', ['a', 'b'], 'less oil');
    expect(k1).toMatch(/^[0-9a-f]{64}$/);
    expect(k1).toBe(k2);
  });

  it('calculates server-side variant + modifier prices and emits cart.updated to session room', async () => {
    const now = new Date('2026-12-31T06:00:00Z');
    const { service, emitToSession, cartItemCreate } = setup([
      {
        id: 'line-1',
        lineKey: 'k1',
        variantId: 'var-half',
        modifierIds: ['mod-hot', 'mod-cheese'],
        note: 'extra crispy',
        quantity: 2,
        addedByLabel: 'Guest 1',
        updatedAt: now,
        menuItem: PANEER_ITEM,
      },
    ]);

    const snapshot = await service.addItem(AUTH, {
      menuItemId: 'item-1',
      variantId: 'var-half',
      modifierIds: ['mod-hot', 'mod-cheese'],
      note: 'extra crispy',
      quantity: 2,
      addedByLabel: 'Guest 1',
    });

    expect(cartItemCreate).toHaveBeenCalledTimes(1);
    expect(snapshot.count).toBe(2);
    // (160 Half + 0 Spicy + 40 Cheese dip) * 2 = 400
    expect(snapshot.items[0].unitPrice).toBe(200);
    expect(snapshot.items[0].lineTotal).toBe(400);
    expect(snapshot.subtotal).toBe(400);
    expect(emitToSession).toHaveBeenCalledWith('sess-1', 'cart.updated', snapshot);
  });

  it('enforces required variant and modifier min/max rules', async () => {
    const { service } = setup();

    await expect(service.addItem(AUTH, { menuItemId: 'item-1' })).rejects.toThrow(
      BadRequestException,
    );

    await expect(
      service.addItem(AUTH, {
        menuItemId: 'item-1',
        variantId: 'var-half',
        modifierIds: [],
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.addItem(AUTH, {
        menuItemId: 'item-1',
        variantId: 'var-half',
        modifierIds: ['mod-hot', 'mod-chutney', 'mod-cheese'],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects sold-out items and missing/cross-tenant items', async () => {
    const soldOut = setup([], { ...PANEER_ITEM, isAvailable: false });
    await expect(
      soldOut.service.addItem(AUTH, {
        menuItemId: 'item-1',
        variantId: 'var-half',
        modifierIds: ['mod-mild'],
      }),
    ).rejects.toThrow(ConflictException);

    const missing = setup([], null);
    await expect(
      missing.service.addItem(AUTH, { menuItemId: 'other-tenant-item' }),
    ).rejects.toThrow(NotFoundException);
  });
});
