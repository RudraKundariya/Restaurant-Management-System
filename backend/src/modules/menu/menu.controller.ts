import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { UpdateAvailabilityDto } from './dto/menu-item.dto';
import { MenuService } from './menu.service';

@ApiTags('Menu (Public & Kitchen)')
@Controller('menu')
export class MenuController {
  constructor(private readonly menuService: MenuService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Public guest menu (categories, items, variants, modifiers; no costs)' })
  @ApiQuery({ name: 'restaurantSlug', required: false, type: String })
  @ApiQuery({ name: 'restaurantId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'categoryId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'isVeg', required: false, type: Boolean })
  @ApiQuery({ name: 'availableOnly', required: false, type: Boolean })
  @ApiQuery({ name: 'q', required: false, type: String })
  getPublicMenu(
    @Query('restaurantSlug') restaurantSlug?: string,
    @Query('restaurantId', new ParseUUIDPipe({ optional: true })) restaurantId?: string,
    @Query('categoryId', new ParseUUIDPipe({ optional: true })) categoryId?: string,
    @Query('isVeg') isVeg?: string,
    @Query('availableOnly') availableOnly?: string,
    @Query('q') q?: string,
  ) {
    return this.menuService.getPublicMenu({
      restaurantSlug,
      restaurantId,
      categoryId,
      isVeg: isVeg === 'true' ? true : isVeg === 'false' ? false : undefined,
      availableOnly: availableOnly === 'true',
      q,
    });
  }

  @Public()
  @Get('items/:id')
  @ApiOperation({ summary: 'Public guest menu item detail (no costs)' })
  @ApiQuery({ name: 'restaurantSlug', required: false, type: String })
  @ApiQuery({ name: 'restaurantId', required: false, format: 'uuid' })
  getPublicItem(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Query('restaurantSlug') restaurantSlug?: string,
    @Query('restaurantId', new ParseUUIDPipe({ optional: true })) restaurantId?: string,
  ) {
    return this.menuService.getPublicMenuItem(id, { restaurantSlug, restaurantId });
  }

  @Patch('items/:id/availability')
  @ApiBearerAuth()
  @Roles(UserRole.KITCHEN, UserRole.MANAGER, UserRole.OWNER)
  @ApiOperation({ summary: 'Mark menu item sold out or available (Kitchen+)' })
  updateAvailability(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateAvailabilityDto,
  ) {
    return this.menuService.setItemAvailability(restaurantId, id, dto.isAvailable);
  }
}
