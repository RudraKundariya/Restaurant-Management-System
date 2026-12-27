import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { AdminService } from './admin.service';
import { UpdateRestaurantDto } from './dto/update-restaurant.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';

@ApiTags('Admin - Restaurant & Settings')
@ApiBearerAuth()
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('restaurant')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'Get current restaurant profile and settings' })
  getRestaurant(@TenantId() restaurantId: string) {
    return this.adminService.getRestaurant(restaurantId);
  }

  @Put('restaurant')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Update restaurant profile (Owner only)' })
  updateRestaurant(@TenantId() restaurantId: string, @Body() dto: UpdateRestaurantDto) {
    return this.adminService.updateRestaurant(restaurantId, dto);
  }

  @Get('settings')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'Get restaurant operational settings' })
  getSettings(@TenantId() restaurantId: string) {
    return this.adminService.getSettings(restaurantId);
  }

  @Put('settings')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Update restaurant settings (Owner only)' })
  updateSettings(@TenantId() restaurantId: string, @Body() dto: UpdateSettingsDto) {
    return this.adminService.updateSettings(restaurantId, dto);
  }
}
