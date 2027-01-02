import { Body, Controller, Get, Headers, HttpStatus, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import type { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthRequest } from '../auth/interfaces/jwt-payload.interface';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { PlaceStaffOrderDto } from './dto/waiter.dto';
import { WaiterService } from './waiter.service';

@ApiTags('Staff - Waiter')
@ApiBearerAuth()
@Controller('waiter')
@Roles(UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
export class WaiterController {
  constructor(private readonly waiterService: WaiterService) {}

  @Get('tables')
  @ApiOperation({ summary: 'Floor map + table list with active session and ready-item summaries' })
  getTables(@TenantId() restaurantId: string, @Req() req: AuthRequest) {
    return this.waiterService.getTablesOverview(restaurantId, req.user!.userId);
  }

  @Get('orders')
  @ApiOperation({ summary: 'List active orders and today served orders across tables' })
  listOrders(@TenantId() restaurantId: string) {
    return this.waiterService.listOrders(restaurantId);
  }

  @Post('orders')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique key (8–80 chars) so duplicate taps never create two orders',
  })
  @ApiOperation({ summary: 'Place a fast waiter order for a table (opens session if needed)' })
  async placeOrder(
    @TenantId() restaurantId: string,
    @Req() req: AuthRequest,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: PlaceStaffOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.waiterService.placeOrder(
      restaurantId,
      req.user!.userId,
      dto,
      idempotencyKey,
    );
    res.status(result.idempotentReplay ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }
}
