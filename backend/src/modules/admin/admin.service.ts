import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';

function asPlainObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function stripUndefined(obj: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined));
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async getRestaurant(restaurantId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        phone: true,
        gstin: true,
        currency: true,
        timezone: true,
        settings: true,
        googleReviewUrl: true,
        createdAt: true,
      },
    });

    if (!restaurant) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'Restaurant not found',
      });
    }

    return restaurant;
  }

  async updateRestaurant(restaurantId: string, dto: UpdateRestaurantDto) {
    const existing = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'Restaurant not found',
      });
    }

    return this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.address !== undefined ? { address: dto.address.trim() } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone.trim() } : {}),
        ...(dto.gstin !== undefined ? { gstin: dto.gstin.trim() } : {}),
        ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() } : {}),
        ...(dto.googleReviewUrl !== undefined
          ? { googleReviewUrl: dto.googleReviewUrl.trim() }
          : {}),
      },
      select: {
        id: true,
        name: true,
        slug: true,
        address: true,
        phone: true,
        gstin: true,
        currency: true,
        timezone: true,
        settings: true,
        googleReviewUrl: true,
        createdAt: true,
      },
    });
  }

  async getSettings(restaurantId: string) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, currency: true, timezone: true, settings: true },
    });

    if (!restaurant) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'Restaurant not found',
      });
    }

    return {
      restaurantId: restaurant.id,
      currency: restaurant.currency,
      timezone: restaurant.timezone,
      settings: restaurant.settings,
    };
  }

  async updateSettings(restaurantId: string, dto: UpdateSettingsDto) {
    const restaurant = await this.prisma.restaurant.findUnique({
      where: { id: restaurantId },
      select: { id: true, settings: true },
    });

    if (!restaurant) {
      throw new NotFoundException({
        code: 'RESTAURANT_NOT_FOUND',
        message: 'Restaurant not found',
      });
    }

    const current = asPlainObject(restaurant.settings);
    const currentAlerts = asPlainObject(current.alerts as Prisma.JsonValue | undefined);
    const currentApprovalLimits = asPlainObject(
      current.approvalLimits as Prisma.JsonValue | undefined,
    );

    const merged: Record<string, unknown> = {
      ...current,
      ...(dto.taxRatePercent !== undefined ? { taxRatePercent: dto.taxRatePercent } : {}),
      ...(dto.serviceChargeEnabled !== undefined
        ? { serviceChargeEnabled: dto.serviceChargeEnabled }
        : {}),
      ...(dto.serviceChargePercent !== undefined
        ? { serviceChargePercent: dto.serviceChargePercent }
        : {}),
      ...(dto.businessDayCutoffHour !== undefined
        ? { businessDayCutoffHour: dto.businessDayCutoffHour }
        : {}),
      ...(dto.sessionIdleTimeoutMinutes !== undefined
        ? { sessionIdleTimeoutMinutes: dto.sessionIdleTimeoutMinutes }
        : {}),
      ...(dto.alerts !== undefined
        ? { alerts: { ...currentAlerts, ...stripUndefined(dto.alerts) } }
        : {}),
      ...(dto.approvalLimits !== undefined
        ? { approvalLimits: { ...currentApprovalLimits, ...stripUndefined(dto.approvalLimits) } }
        : {}),
    };

    const updated = await this.prisma.restaurant.update({
      where: { id: restaurantId },
      data: {
        settings: merged as Prisma.InputJsonObject,
      },
      select: {
        id: true,
        currency: true,
        timezone: true,
        settings: true,
      },
    });

    return {
      restaurantId: updated.id,
      currency: updated.currency,
      timezone: updated.timezone,
      settings: updated.settings,
    };
  }
}
