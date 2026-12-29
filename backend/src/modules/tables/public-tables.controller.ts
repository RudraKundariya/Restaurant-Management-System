import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { TablesService } from './tables.service';

@ApiTags('Public - Tables (QR Deep Link)')
@Controller('public/tables')
export class PublicTablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Public()
  @Get('by-token/:token')
  @ApiOperation({ summary: 'Resolve active table and restaurant from QR token (public)' })
  resolveByToken(@Param('token') token: string) {
    return this.tablesService.resolveTableByQrToken(token);
  }
}
