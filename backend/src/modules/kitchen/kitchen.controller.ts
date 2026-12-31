import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthRequest } from '../auth/interfaces/jwt-payload.interface';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { AdvanceOrderStatusDto, UpdateOrderItemStatusDto } from './dto/kitchen.dto';
import { KitchenService } from './kitchen.service';

@ApiTags('Staff - Kitchen Display (KDS)')
@ApiBearerAuth()
@Controller()
export class KitchenController {
  constructor(private readonly kitchenService: KitchenService) {}

  @Get('kitchen/tickets')
  @Roles(UserRole.KITCHEN, UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'List active KDS tickets and real-time kitchen stats' })
  getTickets(@TenantId() restaurantId: string) {
    return this.kitchenService.getTickets(restaurantId);
  }

  @Patch('kitchen/orders/:id/status')
  @Roles(UserRole.KITCHEN, UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'One-tap ticket status transition (Preparing / Ready / Served)' })
  advanceOrder(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AdvanceOrderStatusDto,
    @Req() req: AuthRequest,
  ) {
    return this.kitchenService.advanceOrderStatus(restaurantId, id, dto.status, req.user!.role);
  }

  @Patch('order-items/:id/status')
  @Roles(UserRole.KITCHEN, UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'Update individual order item status (Kitchen/Waiter RBAC)' })
  updateItemStatus(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateOrderItemStatusDto,
    @Req() req: AuthRequest,
  ) {
    return this.kitchenService.updateItemStatus(restaurantId, id, dto.status, req.user!.role);
  }
}
