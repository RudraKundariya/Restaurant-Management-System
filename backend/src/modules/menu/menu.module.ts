import { Module } from '@nestjs/common';
import { RealtimeModule } from '../realtime/realtime.module';
import { MenuAdminController } from './menu-admin.controller';
import { MenuController } from './menu.controller';
import { MenuService } from './menu.service';
import { StorageService } from './storage.service';

@Module({
  imports: [RealtimeModule],
  controllers: [MenuController, MenuAdminController],
  providers: [MenuService, StorageService],
  exports: [MenuService, StorageService],
})
export class MenuModule {}
