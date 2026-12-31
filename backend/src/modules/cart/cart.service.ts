import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { AuthenticatedGuestSession } from '../session/interfaces/guest-session-payload.interface';
import { AddCartItemDto } from './dto/cart.dto';

export function buildHashedCartLineKey(
  menuItemId: string,
  variantId: string | null,
  modifierIds: string[],
  note: string,
): string {
  const sortedMods = [...new Set(modifierIds)].sort().join(',');
  const normalizedNote = note.trim().toLowerCase();
  const raw = `${menuItemId}|${variantId ?? 'base'}|${sortedMods}|${normalizedNote}`;
  return createHash('sha256').update(raw).digest('hex');
}

export interface SerializedCartModifier {
  groupId: string;
  groupName: string;
  modifierId: string;
  name: string;
  priceDelta: number;
}

export interface SerializedCartItem {
  id: string;
  lineKey: string;
  itemId: string;
  name: string;
  isVeg: boolean;
  isAvailable: boolean;
  imageUrl: string | null;
  variantId: string | null;
  variantName: string | null;
  baseUnitPrice: number;
  modifiers: SerializedCartModifier[];
  note: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  addedByLabel: string | null;
  updatedAt: string;
}

export interface CartSnapshot {
  sessionId: string;
  tableId: string;
  count: number;
  subtotal: number;
  version: number;
  items: SerializedCartItem[];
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

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async getCartSnapshot(auth: AuthenticatedGuestSession): Promise<CartSnapshot> {
    const rows = await this.prisma.cartItem.findMany({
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

    let count = 0;
    let subtotal = 0;
    let maxUpdatedMs = 0;

    const items: SerializedCartItem[] = rows.map((row) => {
      const menuItem = row.menuItem;
      const variant = row.variantId
        ? (menuItem.variants.find((v) => v.id === row.variantId) ?? null)
        : null;

      // Always compute authoritative prices directly from menu DB rows
      const baseUnitPrice = variant ? Number(variant.price) : Number(menuItem.price);

      const selectedIdSet = new Set(row.modifierIds);
      const modifiers: SerializedCartModifier[] = [];
      let modDeltaSum = 0;

      for (const group of menuItem.modifierGroups) {
        for (const mod of group.modifiers) {
          if (selectedIdSet.has(mod.id)) {
            const priceDelta = Number(mod.priceDelta);
            modDeltaSum += priceDelta;
            modifiers.push({
              groupId: group.id,
              groupName: group.name,
              modifierId: mod.id,
              name: mod.name,
              priceDelta,
            });
          }
        }
      }

      const unitPrice = Math.round((baseUnitPrice + modDeltaSum) * 100) / 100;
      const lineTotal = Math.round(unitPrice * row.quantity * 100) / 100;
      count += row.quantity;
      subtotal += lineTotal;

      const updatedMs = row.updatedAt.getTime();
      if (updatedMs > maxUpdatedMs) maxUpdatedMs = updatedMs;

      return {
        id: row.id,
        lineKey: row.lineKey,
        itemId: menuItem.id,
        name: menuItem.name,
        isVeg: menuItem.isVeg,
        isAvailable: menuItem.isActive && menuItem.isAvailable,
        imageUrl: menuItem.imageUrl,
        variantId: variant?.id ?? null,
        variantName: variant?.name ?? null,
        baseUnitPrice,
        modifiers,
        note: row.note,
        quantity: row.quantity,
        unitPrice,
        lineTotal,
        addedByLabel: row.addedByLabel,
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return {
      sessionId: auth.sessionId,
      tableId: auth.tableId,
      count,
      subtotal: Math.round(subtotal * 100) / 100,
      version: maxUpdatedMs || Date.now(),
      items,
    };
  }

  async addItem(auth: AuthenticatedGuestSession, dto: AddCartItemDto): Promise<CartSnapshot> {
    const menuItem = await this.prisma.menuItem.findFirst({
      where: {
        id: dto.menuItemId,
        restaurantId: auth.restaurantId,
        isActive: true,
      },
      include: MENU_ITEM_WITH_OPTIONS,
    });

    if (!menuItem) {
      throw new NotFoundException({
        code: 'MENU_ITEM_NOT_FOUND',
        message: 'Menu item not found',
      });
    }

    if (!menuItem.isAvailable) {
      throw new ConflictException({
        code: 'ITEM_SOLD_OUT',
        message: `"${menuItem.name}" is currently sold out`,
      });
    }

    // Validate variant selection
    let chosenVariantId: string | null = null;
    if (menuItem.variants.length > 0) {
      if (!dto.variantId) {
        throw new BadRequestException({
          code: 'VARIANT_REQUIRED',
          message: `Please select a portion size for "${menuItem.name}"`,
        });
      }
      const match = menuItem.variants.find((v) => v.id === dto.variantId);
      if (!match) {
        throw new BadRequestException({
          code: 'INVALID_VARIANT',
          message: 'Selected variant does not belong to this item',
        });
      }
      chosenVariantId = match.id;
    } else if (dto.variantId) {
      throw new BadRequestException({
        code: 'INVALID_VARIANT',
        message: 'This item does not have variants',
      });
    }

    // Validate modifier selections against group minSelect / maxSelect
    const uniqueModifierIds = Array.from(new Set(dto.modifierIds ?? []));
    const modToGroupId = new Map<string, string>();
    for (const group of menuItem.modifierGroups) {
      for (const mod of group.modifiers) {
        modToGroupId.set(mod.id, group.id);
      }
    }

    for (const modId of uniqueModifierIds) {
      if (!modToGroupId.has(modId)) {
        throw new BadRequestException({
          code: 'INVALID_MODIFIER',
          message: 'One or more selected modifiers do not belong to this item',
        });
      }
    }

    for (const group of menuItem.modifierGroups) {
      if (group.modifiers.length === 0) continue;
      const selectedInGroup = uniqueModifierIds.filter(
        (id) => modToGroupId.get(id) === group.id,
      ).length;
      if (selectedInGroup < group.minSelect) {
        throw new BadRequestException({
          code: 'MODIFIER_MIN_NOT_MET',
          message: `"${group.name}": select at least ${group.minSelect} option(s)`,
        });
      }
      if (selectedInGroup > group.maxSelect) {
        throw new BadRequestException({
          code: 'MODIFIER_MAX_EXCEEDED',
          message: `"${group.name}": select at most ${group.maxSelect} option(s)`,
        });
      }
    }

    const note = dto.note?.trim() ?? '';
    const quantity = dto.quantity ?? 1;
    const lineKey = buildHashedCartLineKey(menuItem.id, chosenVariantId, uniqueModifierIds, note);
    const addedByLabel = dto.addedByLabel?.trim() || null;

    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.cartItem.findUnique({
        where: {
          sessionId_lineKey: {
            sessionId: auth.sessionId,
            lineKey,
          },
        },
      });

      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: {
            quantity: Math.min(20, existing.quantity + quantity),
            ...(addedByLabel ? { addedByLabel } : {}),
          },
        });
      } else {
        await tx.cartItem.create({
          data: {
            restaurantId: auth.restaurantId,
            sessionId: auth.sessionId,
            menuItemId: menuItem.id,
            variantId: chosenVariantId,
            lineKey,
            modifierIds: uniqueModifierIds.sort(),
            note,
            quantity,
            addedByLabel,
          },
        });
      }

      await tx.tableSession.update({
        where: { id: auth.sessionId },
        data: { lastActivityAt: new Date() },
      });
    });

    const snapshot = await this.getCartSnapshot(auth);
    this.realtime.emitToSession(auth.sessionId, 'cart.updated', snapshot);
    return snapshot;
  }

  async updateItemQuantity(
    auth: AuthenticatedGuestSession,
    cartItemId: string,
    quantity: number,
  ): Promise<CartSnapshot> {
    const existing = await this.prisma.cartItem.findFirst({
      where: {
        id: cartItemId,
        sessionId: auth.sessionId,
        restaurantId: auth.restaurantId,
      },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException({
        code: 'CART_ITEM_NOT_FOUND',
        message: 'Cart item not found in this session',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      if (quantity <= 0) {
        await tx.cartItem.delete({ where: { id: existing.id } });
      } else {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: Math.min(20, quantity) },
        });
      }

      await tx.tableSession.update({
        where: { id: auth.sessionId },
        data: { lastActivityAt: new Date() },
      });
    });

    const snapshot = await this.getCartSnapshot(auth);
    this.realtime.emitToSession(auth.sessionId, 'cart.updated', snapshot);
    return snapshot;
  }

  async removeItem(auth: AuthenticatedGuestSession, cartItemId: string): Promise<CartSnapshot> {
    const deleted = await this.prisma.cartItem.deleteMany({
      where: {
        id: cartItemId,
        sessionId: auth.sessionId,
        restaurantId: auth.restaurantId,
      },
    });

    if (deleted.count === 0) {
      throw new NotFoundException({
        code: 'CART_ITEM_NOT_FOUND',
        message: 'Cart item not found in this session',
      });
    }

    await this.prisma.tableSession.update({
      where: { id: auth.sessionId },
      data: { lastActivityAt: new Date() },
    });

    const snapshot = await this.getCartSnapshot(auth);
    this.realtime.emitToSession(auth.sessionId, 'cart.updated', snapshot);
    return snapshot;
  }

  async clearCart(auth: AuthenticatedGuestSession): Promise<CartSnapshot> {
    await this.prisma.$transaction(async (tx) => {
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
    });

    const snapshot = await this.getCartSnapshot(auth);
    this.realtime.emitToSession(auth.sessionId, 'cart.updated', snapshot);
    return snapshot;
  }
}
