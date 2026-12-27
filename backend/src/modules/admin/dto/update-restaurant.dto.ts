import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUrl, Length, Matches, MaxLength } from 'class-validator';

export class UpdateRestaurantDto {
  @ApiPropertyOptional({ example: 'Spice Garden Kitchen' })
  @IsOptional()
  @IsString()
  @Length(1, 150)
  name?: string;

  @ApiPropertyOptional({ example: '14 MG Road, Indiranagar, Bengaluru 560038' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  address?: string;

  @ApiPropertyOptional({ example: '+91 80 4123 4567' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;

  @ApiPropertyOptional({ example: '29AABCS1429B1Z5' })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-Z]{15}$/, { message: 'GSTIN must be 15 uppercase alphanumeric characters' })
  gstin?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'Currency must be a 3-letter ISO code (e.g. INR)' })
  currency?: string;

  @ApiPropertyOptional({ example: 'Asia/Kolkata' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  timezone?: string;

  @ApiPropertyOptional({ example: 'https://g.page/r/example/review' })
  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  googleReviewUrl?: string;
}
