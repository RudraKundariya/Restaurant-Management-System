import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { CreateFloorDto } from './dto/create-floor.dto';
import { UpdateFloorDto } from './dto/update-floor.dto';
import { TablesService } from './tables.service';

@ApiTags('Admin - Floors')
@ApiBearerAuth()
@Controller('admin/floors')
export class FloorsAdminController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'List floors for current restaurant' })
  listFloors(@TenantId() restaurantId: string) {
    return this.tablesService.listFloors(restaurantId);
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'Get floor detail with active tables' })
  getFloor(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.tablesService.getFloorById(restaurantId, id);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Create a floor (Owner only)' })
  createFloor(@TenantId() restaurantId: string, @Body() dto: CreateFloorDto) {
    return this.tablesService.createFloor(restaurantId, dto);
  }

  @Put(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Update a floor (Owner only)' })
  updateFloor(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateFloorDto,
  ) {
    return this.tablesService.updateFloor(restaurantId, id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Delete an empty floor (Owner only)' })
  deleteFloor(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.tablesService.deleteFloor(restaurantId, id);
  }
}
