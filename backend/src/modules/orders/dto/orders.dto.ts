import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';

export class PlaceOrderDto {
  @ApiPropertyOptional({ maxLength: 500, example: 'Please bring starters first' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @ApiPropertyOptional({
    maxLength: 80,
    description: 'Fallback if Idempotency-Key header is omitted',
  })
  @IsOptional()
  @IsString()
  @Length(8, 80)
  @Matches(/^[a-zA-Z0-9._:-]+$/, {
    message: 'Idempotency key may only contain letters, digits, ., _, :, and -',
  })
  idempotencyKey?: string;
}

export class CancelOrderItemDto {
  @ApiPropertyOptional({ maxLength: 250, example: 'Ordered by mistake' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  reason?: string;
}
