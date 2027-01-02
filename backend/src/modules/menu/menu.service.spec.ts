import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { MenuService } from './menu.service';

function makeMenuItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    restaurantId: 'rest-1',
    categoryId: 'cat-1',
    name: 'Paneer Tikka',
    description: 'Smoked paneer',
    price: new Prisma.Decimal('260.00'),
    taxRate: new Prisma.Decimal('5.00'),
    imageUrl: null,
    isVeg: true,
    isAvailable: false,
    autoUnavailable: false,
    isActive: true,
    prepTimeMin: 15,
    tags: ['spicy'],
    sortOrder: 1,
    variants: [],
    modifierGroups: [],
    ...overrides,
  };
}

describe('MenuService realtime availability broadcasts', () => {
  it('emits menu.availability to the tenant menu room when toggled sold out', async () => {
    const emitToRestaurantMenu = jest.fn();
    const realtime = { emitToRestaurantMenu } as unknown as RealtimeGateway;
    const prisma = {
      menuItem: {
        findUnique: jest.fn().mockResolvedValue({ id: 'item-1', restaurantId: 'rest-1' }),
        update: jest.fn().mockResolvedValue(makeMenuItemRow({ isAvailable: false })),
      },
    } as unknown as PrismaService;

    const service = new MenuService(prisma, realtime);
    const result = await service.setItemAvailability('rest-1', 'item-1', false);

    expect(result.isAvailable).toBe(false);
    expect(emitToRestaurantMenu).toHaveBeenCalledTimes(1);
    expect(emitToRestaurantMenu).toHaveBeenCalledWith(
      'rest-1',
      'menu.availability',
      expect.objectContaining({
        restaurantId: 'rest-1',
        itemId: 'item-1',
        isAvailable: false,
        isActive: true,
        autoUnavailable: false,
      }),
    );
  });

  it('rejects cross-tenant availability toggles without emitting', async () => {
    const emitToRestaurantMenu = jest.fn();
    const realtime = { emitToRestaurantMenu } as unknown as RealtimeGateway;
    const prisma = {
      menuItem: {
        findUnique: jest.fn().mockResolvedValue({ id: 'item-1', restaurantId: 'other-rest' }),
      },
    } as unknown as PrismaService;

    const service = new MenuService(prisma, realtime);
    await expect(service.setItemAvailability('rest-1', 'item-1', false)).rejects.toThrow(
      ForbiddenException,
    );
    expect(emitToRestaurantMenu).not.toHaveBeenCalled();
  });

  it('emits menu.availability from updateItem only when availability or active state is updated', async () => {
    const emitToRestaurantMenu = jest.fn();
    const realtime = { emitToRestaurantMenu } as unknown as RealtimeGateway;
    const tx = {
      menuItem: {
        update: jest.fn().mockResolvedValue(makeMenuItemRow({ isAvailable: true })),
      },
    };
    const prisma = {
      menuItem: {
        findUnique: jest.fn().mockResolvedValue({ id: 'item-1', restaurantId: 'rest-1' }),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      $transaction: jest.fn(async (cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaService;

    const service = new MenuService(prisma, realtime);

    await service.updateItem('rest-1', 'item-1', { description: 'Updated text' });
    expect(emitToRestaurantMenu).not.toHaveBeenCalled();

    await service.updateItem('rest-1', 'item-1', { isAvailable: true });
    expect(emitToRestaurantMenu).toHaveBeenCalledWith(
      'rest-1',
      'menu.availability',
      expect.objectContaining({ itemId: 'item-1', isAvailable: true, isActive: true }),
    );
  });

  it('emits menu.availability with isActive=false when deactivating an item', async () => {
    const emitToRestaurantMenu = jest.fn();
    const realtime = { emitToRestaurantMenu } as unknown as RealtimeGateway;
    const prisma = {
      menuItem: {
        findUnique: jest.fn().mockResolvedValue({ id: 'item-1', restaurantId: 'rest-1' }),
        update: jest
          .fn()
          .mockResolvedValue(makeMenuItemRow({ isAvailable: false, isActive: false })),
      },
    } as unknown as PrismaService;

    const service = new MenuService(prisma, realtime);
    await service.deactivateItem('rest-1', 'item-1');

    expect(emitToRestaurantMenu).toHaveBeenCalledWith(
      'rest-1',
      'menu.availability',
      expect.objectContaining({ itemId: 'item-1', isAvailable: false, isActive: false }),
    );
  });
});
