import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class UpdateGuestCountDto {
  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(1)
  @Max(50)
  guestCount!: number;
}
