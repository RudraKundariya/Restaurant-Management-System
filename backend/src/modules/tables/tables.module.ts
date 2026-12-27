import { Module } from '@nestjs/common';
import { FloorController } from './floor.controller';
import { FloorsAdminController } from './floors-admin.controller';
import { TablesAdminController } from './tables-admin.controller';
import { TablesService } from './tables.service';

@Module({
  controllers: [FloorController, FloorsAdminController, TablesAdminController],
  providers: [TablesService],
  exports: [TablesService],
})
export class TablesModule {}
