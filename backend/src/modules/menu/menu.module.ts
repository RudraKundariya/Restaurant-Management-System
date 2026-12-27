import { Module } from '@nestjs/common';
import { MenuAdminController } from './menu-admin.controller';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';
import { StorageService } from './storage.service';

@Module({
  controllers: [MenuController, MenuAdminController],
  providers: [MenuService, StorageService],
  exports: [MenuService, StorageService],
})
export class MenuModule {}
