import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ItemVariant, MenuItem, Modifier, ModifierGroup, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import {
  CreateMenuCategoryDto,
  ReorderCategoriesDto,
  UpdateMenuCategoryDto,
} from './dto/menu-category.dto';
import {
  CreateMenuItemDto,
  ItemVariantInputDto,
  ModifierGroupInputDto,
  UpdateMenuItemDto,
} from './dto/menu-item.dto';

type MenuItemWithRelations = MenuItem & {
  variants: ItemVariant[];
  modifierGroups: Array<ModifierGroup & { modifiers: Modifier[] }>;
};

function serializeMenuItem(item: MenuItemWithRelations, includeAdminFields: boolean) {
  const base = {
    id: item.id,
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    price: Number(item.price),
    taxRate: Number(item.taxRate),
    imageUrl: item.imageUrl,
    isVeg: item.isVeg,
    isAvailable: item.isAvailable,
    prepTimeMin: item.prepTimeMin,
    tags: item.tags,
    sortOrder: item.sortOrder,
    variants: item.variants.map((v) => ({
      id: v.id,
      name: v.name,
      price: Number(v.price),
      sortOrder: v.sortOrder,
    })),
    modifierGroups: item.modifierGroups.map((mg) => ({
      id: mg.id,
      name: mg.name,
      minSelect: mg.minSelect,
      maxSelect: mg.maxSelect,
      sortOrder: mg.sortOrder,
      modifiers: mg.modifiers.map((m) => ({
        id: m.id,
        name: m.name,
        priceDelta: Number(m.priceDelta),
        sortOrder: m.sortOrder,
      })),
    })),
  };

  if (includeAdminFields) {
    return {
      ...base,
      restaurantId: item.restaurantId,
      autoUnavailable: item.autoUnavailable,
      isActive: item.isActive,
    };
  }

  return base;
}

function validateVariants(variants?: ItemVariantInputDto[]): void {
  if (!variants) {
    return;
  }

  const seen = new Set<string>();
  for (const variant of variants) {
    const key = variant.name.trim().toLowerCase();
    if (seen.has(key)) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `Duplicate variant name "${variant.name.trim()}"`,
      });
    }
    seen.add(key);
  }
}

function validateModifierGroups(groups?: ModifierGroupInputDto[]): void {
  if (!groups) {
    return;
  }

  for (const group of groups) {
    const minSelect = group.minSelect ?? 0;
    const maxSelect = group.maxSelect ?? 1;
    if (minSelect > maxSelect) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `Modifier group "${group.name}": minSelect (${minSelect}) cannot exceed maxSelect (${maxSelect})`,
      });
    }
    const modCount = group.modifiers?.length ?? 0;
    if (modCount > 0 && minSelect > modCount) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: `Modifier group "${group.name}": minSelect (${minSelect}) exceeds available modifiers (${modCount})`,
      });
    }
  }
}

const ITEM_RELATIONS_INCLUDE = {
  variants: { orderBy: { sortOrder: 'asc' as const } },
  modifierGroups: {
    orderBy: { sortOrder: 'asc' as const },
    include: {
      modifiers: { orderBy: { sortOrder: 'asc' as const } },
    },
  },
};

@Injectable()
export class MenuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private emitAvailabilityChange(
    restaurantId: string,
    item: Pick<MenuItem, 'id' | 'isAvailable' | 'isActive' | 'autoUnavailable'>,
  ): void {
    this.realtime.emitToRestaurantMenu(restaurantId, 'menu.availability', {
      restaurantId,
      itemId: item.id,
      isAvailable: item.isAvailable,
      isActive: item.isActive,
      autoUnavailable: item.autoUnavailable,
      updatedAt: new Date().toISOString(),
    });
  }

  // ===========================================================================
  // Public Guest Menu (Strictly no cost/margin fields)
  // ===========================================================================

  async getPublicMenu(params: {
    restaurantSlug?: string;
    restaurantId?: string;
    categoryId?: string;
    isVeg?: boolean;
    availableOnly?: boolean;
    q?: string;
  }) {
    const restaurant = await this.resolvePublicRestaurant(
      params.restaurantSlug,
      params.restaurantId,
    );

    if (params.categoryId) {
      await this.assertCategoryBelongsToTenant(params.categoryId, restaurant.id);
    }

    const search = params.q?.trim();
    const categories = await this.prisma.menuCategory.findMany({
      where: {
        restaurantId: restaurant.id,
        isActive: true,
        ...(params.categoryId ? { id: params.categoryId } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        items: {
          where: {
            restaurantId: restaurant.id,
            isActive: true,
            ...(params.isVeg !== undefined ? { isVeg: params.isVeg } : {}),
            ...(params.availableOnly ? { isAvailable: true } : {}),
            ...(search
              ? {
                  OR: [
                    { name: { contains: search, mode: 'insensitive' } },
                    { description: { contains: search, mode: 'insensitive' } },
                    { tags: { has: search.toLowerCase() } },
                  ],
                }
              : {}),
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
          include: ITEM_RELATIONS_INCLUDE,
        },
      },
    });

    return {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
        currency: restaurant.currency,
      },
      categories: categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        sortOrder: cat.sortOrder,
        items: cat.items.map((item) => serializeMenuItem(item, false)),
      })),
    };
  }

  async getPublicMenuItem(
    itemId: string,
    params: { restaurantSlug?: string; restaurantId?: string },
  ) {
    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      include: ITEM_RELATIONS_INCLUDE,
    });

    if (!item || !item.isActive) {
      throw new NotFoundException({
        code: 'MENU_ITEM_NOT_FOUND',
        message: 'Menu item not found',
      });
    }

    if (params.restaurantSlug || params.restaurantId) {
      const restaurant = await this.resolvePublicRestaurant(
        params.restaurantSlug,
        params.restaurantId,
      );
      if (item.restaurantId !== restaurant.id) {
        throw new ForbiddenException({
          code: 'CROSS_TENANT_ACCESS',
          message: 'Menu item does not belong to the requested restaurant',
        });
      }
    }

    return serializeMenuItem(item, false);
  }

  // ===========================================================================
  // Kitchen & Staff Availability Override
  // ===========================================================================

  async setItemAvailability(restaurantId: string, itemId: string, isAvailable: boolean) {
    await this.assertItemBelongsToTenant(itemId, restaurantId);

    const updated = await this.prisma.menuItem.update({
      where: { id: itemId },
      data: {
        isAvailable,
        autoUnavailable: false, // Manual override clears stock-driven flag
      },
      include: ITEM_RELATIONS_INCLUDE,
    });

    this.emitAvailabilityChange(restaurantId, updated);
    return serializeMenuItem(updated, true);
  }

  // ===========================================================================
  // Admin Categories CRUD
  // ===========================================================================

  async listCategories(restaurantId: string, includeInactive: boolean) {
    const categories = await this.prisma.menuCategory.findMany({
      where: {
        restaurantId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { items: { where: { restaurantId, isActive: true } } },
        },
      },
    });

    return {
      categories: categories.map((cat) => ({
        id: cat.id,
        restaurantId: cat.restaurantId,
        name: cat.name,
        sortOrder: cat.sortOrder,
        isActive: cat.isActive,
        activeItemCount: cat._count.items,
      })),
    };
  }

  async createCategory(restaurantId: string, dto: CreateMenuCategoryDto) {
    const name = dto.name.trim();
    const existing = await this.prisma.menuCategory.findUnique({
      where: { restaurantId_name: { restaurantId, name } },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'CATEGORY_ALREADY_EXISTS',
        message: `Category "${name}" already exists in this restaurant`,
      });
    }

    return this.prisma.menuCategory.create({
      data: {
        restaurantId,
        name,
        sortOrder: dto.sortOrder ?? 0,
      },
    });
  }

  async updateCategory(restaurantId: string, categoryId: string, dto: UpdateMenuCategoryDto) {
    await this.assertCategoryBelongsToTenant(categoryId, restaurantId);

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const duplicate = await this.prisma.menuCategory.findFirst({
        where: { restaurantId, name, id: { not: categoryId } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          code: 'CATEGORY_ALREADY_EXISTS',
          message: `Category "${name}" already exists in this restaurant`,
        });
      }
    }

    return this.prisma.menuCategory.update({
      where: { id: categoryId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  async reorderCategories(restaurantId: string, dto: ReorderCategoriesDto) {
    const uniqueIds = Array.from(new Set(dto.orderedIds));
    const found = await this.prisma.menuCategory.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true, restaurantId: true },
    });

    if (found.length !== uniqueIds.length) {
      throw new NotFoundException({
        code: 'CATEGORY_NOT_FOUND',
        message: 'One or more categories were not found',
      });
    }

    if (found.some((cat) => cat.restaurantId !== restaurantId)) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: one or more categories belong to another restaurant',
      });
    }

    await this.prisma.$transaction(
      uniqueIds.map((id, idx) =>
        this.prisma.menuCategory.update({
          where: { id },
          data: { sortOrder: idx + 1 },
        }),
      ),
    );

    return this.listCategories(restaurantId, true);
  }

  async deactivateCategory(restaurantId: string, categoryId: string) {
    await this.assertCategoryBelongsToTenant(categoryId, restaurantId);

    const updated = await this.prisma.menuCategory.update({
      where: { id: categoryId },
      data: { isActive: false },
    });

    return { deactivated: true, category: updated };
  }

  // ===========================================================================
  // Admin Menu Items CRUD (with nested variants & modifier groups)
  // ===========================================================================

  async listAdminItems(
    restaurantId: string,
    options: {
      categoryId?: string;
      isVeg?: boolean;
      isAvailable?: boolean;
      q?: string;
      includeInactive?: boolean;
    },
  ) {
    if (options.categoryId) {
      await this.assertCategoryBelongsToTenant(options.categoryId, restaurantId);
    }

    const search = options.q?.trim();
    const items = await this.prisma.menuItem.findMany({
      where: {
        restaurantId,
        ...(options.categoryId ? { categoryId: options.categoryId } : {}),
        ...(options.isVeg !== undefined ? { isVeg: options.isVeg } : {}),
        ...(options.isAvailable !== undefined ? { isAvailable: options.isAvailable } : {}),
        ...(options.includeInactive ? {} : { isActive: true }),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { description: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: ITEM_RELATIONS_INCLUDE,
    });

    return { items: items.map((item) => serializeMenuItem(item, true)) };
  }

  async getAdminItemById(restaurantId: string, itemId: string) {
    await this.assertItemBelongsToTenant(itemId, restaurantId);

    const item = await this.prisma.menuItem.findFirstOrThrow({
      where: { id: itemId, restaurantId },
      include: ITEM_RELATIONS_INCLUDE,
    });

    return serializeMenuItem(item, true);
  }

  async createItem(restaurantId: string, dto: CreateMenuItemDto) {
    await this.assertCategoryBelongsToTenant(dto.categoryId, restaurantId);
    validateVariants(dto.variants);
    validateModifierGroups(dto.modifierGroups);

    const name = dto.name.trim();
    const existing = await this.prisma.menuItem.findUnique({
      where: { restaurantId_name: { restaurantId, name } },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        code: 'MENU_ITEM_ALREADY_EXISTS',
        message: `Menu item "${name}" already exists in this restaurant`,
      });
    }

    const created = await this.prisma.menuItem.create({
      data: {
        restaurantId,
        categoryId: dto.categoryId,
        name,
        description: dto.description?.trim() ?? null,
        price: new Prisma.Decimal(dto.price),
        taxRate: new Prisma.Decimal(dto.taxRate ?? 5),
        imageUrl: dto.imageUrl?.trim() ?? null,
        isVeg: dto.isVeg ?? true,
        isAvailable: dto.isAvailable ?? true,
        prepTimeMin: dto.prepTimeMin ?? 15,
        tags: dto.tags ? dto.tags.map((t) => t.trim().toLowerCase()).filter(Boolean) : [],
        sortOrder: dto.sortOrder ?? 0,
        ...(dto.variants && dto.variants.length > 0
          ? {
              variants: {
                create: dto.variants.map((v, idx) => ({
                  restaurantId,
                  name: v.name.trim(),
                  price: new Prisma.Decimal(v.price),
                  sortOrder: v.sortOrder ?? idx + 1,
                })),
              },
            }
          : {}),
        ...(dto.modifierGroups && dto.modifierGroups.length > 0
          ? {
              modifierGroups: {
                create: dto.modifierGroups.map((mg, mgIdx) => ({
                  restaurantId,
                  name: mg.name.trim(),
                  minSelect: mg.minSelect ?? 0,
                  maxSelect: mg.maxSelect ?? 1,
                  sortOrder: mg.sortOrder ?? mgIdx + 1,
                  ...(mg.modifiers && mg.modifiers.length > 0
                    ? {
                        modifiers: {
                          create: mg.modifiers.map((m, mIdx) => ({
                            restaurantId,
                            name: m.name.trim(),
                            priceDelta: new Prisma.Decimal(m.priceDelta ?? 0),
                            sortOrder: m.sortOrder ?? mIdx + 1,
                          })),
                        },
                      }
                    : {}),
                })),
              },
            }
          : {}),
      },
      include: ITEM_RELATIONS_INCLUDE,
    });

    return serializeMenuItem(created, true);
  }

  async updateItem(restaurantId: string, itemId: string, dto: UpdateMenuItemDto) {
    await this.assertItemBelongsToTenant(itemId, restaurantId);

    if (dto.categoryId !== undefined) {
      await this.assertCategoryBelongsToTenant(dto.categoryId, restaurantId);
    }

    validateVariants(dto.variants);
    validateModifierGroups(dto.modifierGroups);

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const duplicate = await this.prisma.menuItem.findFirst({
        where: { restaurantId, name, id: { not: itemId } },
        select: { id: true },
      });
      if (duplicate) {
        throw new ConflictException({
          code: 'MENU_ITEM_ALREADY_EXISTS',
          message: `Menu item "${name}" already exists in this restaurant`,
        });
      }
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.variants !== undefined) {
        await tx.itemVariant.deleteMany({ where: { itemId, restaurantId } });
        if (dto.variants.length > 0) {
          await tx.itemVariant.createMany({
            data: dto.variants.map((v, idx) => ({
              restaurantId,
              itemId,
              name: v.name.trim(),
              price: new Prisma.Decimal(v.price),
              sortOrder: v.sortOrder ?? idx + 1,
            })),
          });
        }
      }

      if (dto.modifierGroups !== undefined) {
        await tx.modifierGroup.deleteMany({ where: { itemId, restaurantId } });
        for (let mgIdx = 0; mgIdx < dto.modifierGroups.length; mgIdx++) {
          const mg = dto.modifierGroups[mgIdx];
          await tx.modifierGroup.create({
            data: {
              restaurantId,
              itemId,
              name: mg.name.trim(),
              minSelect: mg.minSelect ?? 0,
              maxSelect: mg.maxSelect ?? 1,
              sortOrder: mg.sortOrder ?? mgIdx + 1,
              ...(mg.modifiers && mg.modifiers.length > 0
                ? {
                    modifiers: {
                      create: mg.modifiers.map((m, mIdx) => ({
                        restaurantId,
                        name: m.name.trim(),
                        priceDelta: new Prisma.Decimal(m.priceDelta ?? 0),
                        sortOrder: m.sortOrder ?? mIdx + 1,
                      })),
                    },
                  }
                : {}),
            },
          });
        }
      }

      return tx.menuItem.update({
        where: { id: itemId },
        data: {
          ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description === null ? null : dto.description.trim() }
            : {}),
          ...(dto.price !== undefined ? { price: new Prisma.Decimal(dto.price) } : {}),
          ...(dto.taxRate !== undefined ? { taxRate: new Prisma.Decimal(dto.taxRate) } : {}),
          ...(dto.imageUrl !== undefined
            ? { imageUrl: dto.imageUrl === null ? null : dto.imageUrl.trim() }
            : {}),
          ...(dto.isVeg !== undefined ? { isVeg: dto.isVeg } : {}),
          ...(dto.isAvailable !== undefined
            ? { isAvailable: dto.isAvailable, autoUnavailable: false }
            : {}),
          ...(dto.prepTimeMin !== undefined ? { prepTimeMin: dto.prepTimeMin } : {}),
          ...(dto.tags !== undefined
            ? { tags: dto.tags.map((t) => t.trim().toLowerCase()).filter(Boolean) }
            : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: ITEM_RELATIONS_INCLUDE,
      });
    });

    if (dto.isAvailable !== undefined || dto.isActive !== undefined) {
      this.emitAvailabilityChange(restaurantId, updated);
    }

    return serializeMenuItem(updated, true);
  }

  async deactivateItem(restaurantId: string, itemId: string) {
    await this.assertItemBelongsToTenant(itemId, restaurantId);

    const updated = await this.prisma.menuItem.update({
      where: { id: itemId },
      data: { isActive: false, isAvailable: false },
      include: ITEM_RELATIONS_INCLUDE,
    });

    this.emitAvailabilityChange(restaurantId, updated);

    return {
      deactivated: true,
      item: serializeMenuItem(updated, true),
    };
  }

  // ===========================================================================
  // Helpers & Tenant Checks
  // ===========================================================================

  private async resolvePublicRestaurant(restaurantSlug?: string, restaurantId?: string) {
    if (restaurantId) {
      const restaurant = await this.prisma.restaurant.findUnique({
        where: { id: restaurantId },
        select: { id: true, name: true, slug: true, currency: true },
      });
      if (!restaurant) {
        throw new NotFoundException({
          code: 'RESTAURANT_NOT_FOUND',
          message: 'Restaurant not found',
        });
      }
      return restaurant;
    }

    if (restaurantSlug) {
      const restaurant = await this.prisma.restaurant.findUnique({
        where: { slug: restaurantSlug.trim().toLowerCase() },
        select: { id: true, name: true, slug: true, currency: true },
      });
      if (!restaurant) {
        throw new NotFoundException({
          code: 'RESTAURANT_NOT_FOUND',
          message: 'Restaurant not found',
        });
      }
      return restaurant;
    }

    const restaurants = await this.prisma.restaurant.findMany({
      take: 2,
      select: { id: true, name: true, slug: true, currency: true },
    });

    if (restaurants.length === 0) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'No restaurant configured',
      });
    }

    if (restaurants.length > 1) {
      throw new BadRequestException({
        code: 'RESTAURANT_REQUIRED',
        message: 'Multiple restaurants exist; specify restaurantSlug or restaurantId',
      });
    }

    return restaurants[0];
  }

  private async assertCategoryBelongsToTenant(
    categoryId: string,
    restaurantId: string,
  ): Promise<void> {
    const category = await this.prisma.menuCategory.findUnique({
      where: { id: categoryId },
      select: { id: true, restaurantId: true },
    });

    if (!category) {
      throw new NotFoundException({
        code: 'CATEGORY_NOT_FOUND',
        message: 'Menu category not found',
      });
    }

    if (category.restaurantId !== restaurantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: category belongs to another restaurant',
      });
    }
  }

  private async assertItemBelongsToTenant(itemId: string, restaurantId: string): Promise<void> {
    const item = await this.prisma.menuItem.findUnique({
      where: { id: itemId },
      select: { id: true, restaurantId: true },
    });

    if (!item) {
      throw new NotFoundException({
        code: 'MENU_ITEM_NOT_FOUND',
        message: 'Menu item not found',
      });
    }

    if (item.restaurantId !== restaurantId) {
      throw new ForbiddenException({
        code: 'CROSS_TENANT_ACCESS',
        message: 'Access denied: menu item belongs to another restaurant',
      });
    }
  }
}
