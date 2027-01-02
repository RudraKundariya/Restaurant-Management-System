import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AlertStatus, AlertType, UserRole } from '@prisma/client';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthRequest } from '../auth/interfaces/jwt-payload.interface';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { GuestSessionGuard, type RequestWithGuestSession } from '../session/guest-session.guard';
import { AlertsService } from './alerts.service';
import { GuestAlertDto } from './dto/alerts.dto';

@ApiTags('Guest - Alerts')
@Public()
@UseGuards(GuestSessionGuard)
@Controller('alerts')
export class GuestAlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Post('call-waiter')
  @ApiOperation({ summary: 'Raise a Call Waiter alert for the active table session' })
  async callWaiter(
    @Req() req: RequestWithGuestSession,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: GuestAlertDto,
  ) {
    const result = await this.alertsService.callWaiter(req.guestSession!, dto.message);
    res.status(result.deduplicated ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  @Post('request-bill')
  @ApiOperation({ summary: 'Raise a Request Bill alert and mark table Payment Pending' })
  async requestBill(
    @Req() req: RequestWithGuestSession,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: GuestAlertDto,
  ) {
    const result = await this.alertsService.requestBill(req.guestSession!, dto.message);
    res.status(result.deduplicated ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  @Get('current')
  @ApiOperation({ summary: 'List active Call Waiter / Request Bill alerts for this session' })
  listCurrent(@Req() req: RequestWithGuestSession) {
    return this.alertsService.listGuestSessionAlerts(req.guestSession!);
  }
}

@ApiTags('Staff - Alerts')
@ApiBearerAuth()
@Controller('alerts')
export class StaffAlertsController {
  constructor(private readonly alertsService: AlertsService) {}

  @Get()
  @Roles(UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER, UserRole.KITCHEN)
  @ApiOperation({ summary: 'List table alerts (Kitchen sees ORDER_DELAYED only)' })
  @ApiQuery({ name: 'status', required: false, enum: [...Object.values(AlertStatus), 'ALL'] })
  @ApiQuery({ name: 'tableId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'type', required: false, enum: AlertType })
  @ApiQuery({ name: 'assignedTo', required: false, type: String })
  listAlerts(
    @TenantId() restaurantId: string,
    @Req() req: AuthRequest,
    @Query('status') status?: AlertStatus | 'ALL',
    @Query('tableId', new ParseUUIDPipe({ optional: true })) tableId?: string,
    @Query('type') type?: AlertType,
    @Query('assignedTo') assignedTo?: string,
  ) {
    return this.alertsService.listStaffAlerts(restaurantId, req.user!.role, req.user!.userId, {
      status,
      tableId,
      type,
      assignedTo,
    });
  }

  @Post(':id/acknowledge')
  @Roles(UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'Acknowledge an OPEN alert and cancel pending manager escalation' })
  acknowledge(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
  ) {
    return this.alertsService.acknowledgeAlert(restaurantId, id, req.user!.userId);
  }

  @Post(':id/resolve')
  @Roles(UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'Resolve an OPEN or ACKNOWLEDGED alert' })
  resolve(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: AuthRequest,
  ) {
    return this.alertsService.resolveAlert(restaurantId, id, req.user!.userId);
  }
}
