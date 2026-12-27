import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { TablesService } from './tables.service';

@ApiTags('Staff - Floor & Tables')
@ApiBearerAuth()
@Controller()
export class FloorController {
  constructor(private readonly tablesService: TablesService) {}

  @Get('floor')
  @ApiOperation({ summary: 'Get live floor snapshot (floors and active tables)' })
  @ApiQuery({ name: 'floorId', required: false, format: 'uuid' })
  getFloorSnapshot(
    @TenantId() restaurantId: string,
    @Query('floorId', new ParseUUIDPipe({ optional: true })) floorId?: string,
  ) {
    return this.tablesService.getFloorSnapshot(restaurantId, floorId);
  }

  @Get('tables/:id')
  @ApiOperation({ summary: 'Get single table detail for staff (omits QR token)' })
  getTable(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.tablesService.getTableById(restaurantId, id, false);
  }
}
