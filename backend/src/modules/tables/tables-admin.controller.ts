import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateTableDto } from './dto/update-table.dto';
import { TablesService } from './tables.service';

@ApiTags('Admin - Tables')
@ApiBearerAuth()
@Controller('admin/tables')
export class TablesAdminController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'List tables for current restaurant' })
  @ApiQuery({ name: 'floorId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  listTables(
    @TenantId() restaurantId: string,
    @Query('floorId', new ParseUUIDPipe({ optional: true })) floorId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.tablesService.listTables(restaurantId, {
      floorId,
      includeInactive: includeInactive === 'true',
    });
  }

  @Get(':id')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'Get table detail (includes QR token)' })
  getTable(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.tablesService.getTableById(restaurantId, id, true);
  }

  @Post()
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Create a table (Owner only)' })
  createTable(@TenantId() restaurantId: string, @Body() dto: CreateTableDto) {
    return this.tablesService.createTable(restaurantId, dto);
  }

  @Put(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Update table properties or floor layout (Owner only)' })
  updateTable(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateTableDto,
  ) {
    return this.tablesService.updateTable(restaurantId, id, dto);
  }

  @Delete(':id')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Deactivate (soft-delete) a table (Owner only)' })
  deactivateTable(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.tablesService.deactivateTable(restaurantId, id);
  }
}
