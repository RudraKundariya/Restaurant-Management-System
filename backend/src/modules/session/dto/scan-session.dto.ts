import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';

export class ScanSessionDto {
  @ApiProperty({ description: 'Table QR token from /t/{token}' })
  @IsString()
  @Length(16, 64)
  qrToken!: string;

  @ApiPropertyOptional({ example: 4, description: 'Optional guest count (1-50)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  guestCount?: number;

  @ApiPropertyOptional({
    description: 'Client device identifier used for session token binding',
  })
  @IsOptional()
  @IsString()
  @Length(8, 128)
  deviceId?: string;
}
