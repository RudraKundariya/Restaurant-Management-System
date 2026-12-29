import { Module } from '@nestjs/common';
import { FloorController } from './floor.controller';
import { FloorsAdminController } from './floors-admin.controller';
import { PublicTablesController } from './public-tables.controller';
import { QrService } from './qr.service';
import { TablesAdminController } from './tables-admin.controller';
import { TablesService } from './tables.service';

@Module({
  controllers: [
    FloorController,
    FloorsAdminController,
    TablesAdminController,
    PublicTablesController,
  ],
  providers: [TablesService, QrService],
  exports: [TablesService, QrService],
})
export class TablesModule {}
