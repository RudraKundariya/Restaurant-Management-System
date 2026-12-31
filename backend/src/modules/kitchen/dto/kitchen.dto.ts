import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export const ADVANCE_ORDER_STATUSES = ['PREPARING', 'READY', 'SERVED'] as const;
export type AdvanceOrderStatus = (typeof ADVANCE_ORDER_STATUSES)[number];

export const KITCHEN_ITEM_STATUSES = ['ACCEPTED', 'PREPARING', 'READY', 'SERVED'] as const;
export type KitchenItemStatus = (typeof KITCHEN_ITEM_STATUSES)[number];

export class AdvanceOrderStatusDto {
  @ApiProperty({ enum: ADVANCE_ORDER_STATUSES })
  @IsIn(ADVANCE_ORDER_STATUSES)
  status!: AdvanceOrderStatus;
}

export class UpdateOrderItemStatusDto {
  @ApiProperty({ enum: KITCHEN_ITEM_STATUSES })
  @IsIn(KITCHEN_ITEM_STATUSES)
  status!: KitchenItemStatus;
}
