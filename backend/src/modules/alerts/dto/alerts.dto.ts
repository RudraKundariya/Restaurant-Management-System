import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class GuestAlertDto {
  @ApiPropertyOptional({ maxLength: 200, example: 'Extra water please' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  message?: string;
}
