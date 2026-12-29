import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { CreateTableDto } from './dto/create-table.dto';
import { UpdateTableDto } from './dto/update-table.dto';
import type { QrSheetLayout } from './qr.service';
import { TablesService } from './tables.service';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

  @Get('qr-sheet.pdf')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download printable QR sheet PDF (one card per table)' })
  @ApiQuery({ name: 'floorId', required: false, format: 'uuid' })
  @ApiQuery({
    name: 'tableIds',
    required: false,
    description: 'Comma-separated table UUIDs',
  })
  @ApiQuery({ name: 'layout', required: false, enum: ['grid', 'single'] })
  @ApiQuery({ name: 'baseUrl', required: false, type: String })
  @ApiQuery({ name: 'inline', required: false, type: Boolean })
  async downloadQrSheet(
    @TenantId() restaurantId: string,
    @Res() res: Response,
    @Query('floorId', new ParseUUIDPipe({ optional: true })) floorId?: string,
    @Query('tableIds') tableIdsRaw?: string,
    @Query('layout') layoutRaw?: string,
    @Query('baseUrl') baseUrl?: string,
    @Query('inline') inline?: string,
  ) {
    let tableIds: string[] | undefined;
    if (tableIdsRaw && tableIdsRaw.trim().length > 0) {
      const parts = tableIdsRaw
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
      if (parts.some((id) => !UUID_REGEX.test(id))) {
        throw new BadRequestException({
          code: 'INVALID_TABLE_IDS',
          message: 'tableIds must be a comma-separated list of valid UUIDs',
        });
      }
      tableIds = parts;
    }

    const layout: QrSheetLayout = layoutRaw === 'single' ? 'single' : 'grid';
    const { filename, buffer } = await this.tablesService.generateQrSheetPdf(restaurantId, {
      floorId,
      tableIds,
      layout,
      baseUrl,
    });

    const disposition = inline === 'true' ? 'inline' : 'attachment';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }

  @Get(':id/qr')
  @Roles(UserRole.OWNER, UserRole.MANAGER)
  @ApiOperation({ summary: 'Get table QR preview SVG, token, and /t/{token} deep link' })
  @ApiQuery({ name: 'baseUrl', required: false, type: String })
  getTableQr(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('baseUrl') baseUrl?: string,
  ) {
    return this.tablesService.getTableQr(restaurantId, id, baseUrl);
  }

  @Post(':id/rotate-qr')
  @Roles(UserRole.OWNER)
  @ApiOperation({ summary: 'Rotate table QR token, invalidating the old QR (Owner only)' })
  @ApiQuery({ name: 'baseUrl', required: false, type: String })
  rotateTableQr(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('baseUrl') baseUrl?: string,
  ) {
    return this.tablesService.rotateTableQrToken(restaurantId, id, baseUrl);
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
