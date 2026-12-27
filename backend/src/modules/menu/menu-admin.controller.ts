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
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/decorators/roles.decorator';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import {
  CreateMenuCategoryDto,
  ReorderCategoriesDto,
  UpdateMenuCategoryDto,
} from './dto/menu-category.dto';
import { CreateMenuItemDto, UpdateMenuItemDto } from './dto/menu-item.dto';
import { MenuService } from './menu.service';
import { MAX_IMAGE_SIZE_BYTES, StorageService, UploadedImageFile } from './storage.service';

@ApiTags('Admin - Menu')
@ApiBearerAuth()
@Roles(UserRole.OWNER, UserRole.MANAGER)
@Controller('admin/menu')
export class MenuAdminController {
  constructor(
    private readonly menuService: MenuService,
    private readonly storageService: StorageService,
  ) {}

  // --- Categories ---

  @Get('categories')
  @ApiOperation({ summary: 'List menu categories (Manager+)' })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  listCategories(
    @TenantId() restaurantId: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.menuService.listCategories(restaurantId, includeInactive === 'true');
  }

  @Post('categories')
  @ApiOperation({ summary: 'Create a menu category (Manager+)' })
  createCategory(@TenantId() restaurantId: string, @Body() dto: CreateMenuCategoryDto) {
    return this.menuService.createCategory(restaurantId, dto);
  }

  @Put('categories/reorder')
  @ApiOperation({ summary: 'Reorder menu categories (Manager+)' })
  reorderCategories(@TenantId() restaurantId: string, @Body() dto: ReorderCategoriesDto) {
    return this.menuService.reorderCategories(restaurantId, dto);
  }

  @Put('categories/:id')
  @ApiOperation({ summary: 'Update a menu category (Manager+)' })
  updateCategory(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateMenuCategoryDto,
  ) {
    return this.menuService.updateCategory(restaurantId, id, dto);
  }

  @Delete('categories/:id')
  @ApiOperation({ summary: 'Deactivate (soft-delete) a menu category (Manager+)' })
  deactivateCategory(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.menuService.deactivateCategory(restaurantId, id);
  }

  // --- Items ---

  @Get('items')
  @ApiOperation({ summary: 'List menu items with variants and modifiers (Manager+)' })
  @ApiQuery({ name: 'categoryId', required: false, format: 'uuid' })
  @ApiQuery({ name: 'isVeg', required: false, type: Boolean })
  @ApiQuery({ name: 'isAvailable', required: false, type: Boolean })
  @ApiQuery({ name: 'q', required: false, type: String })
  @ApiQuery({ name: 'includeInactive', required: false, type: Boolean })
  listItems(
    @TenantId() restaurantId: string,
    @Query('categoryId', new ParseUUIDPipe({ optional: true })) categoryId?: string,
    @Query('isVeg') isVeg?: string,
    @Query('isAvailable') isAvailable?: string,
    @Query('q') q?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    return this.menuService.listAdminItems(restaurantId, {
      categoryId,
      isVeg: isVeg === 'true' ? true : isVeg === 'false' ? false : undefined,
      isAvailable: isAvailable === 'true' ? true : isAvailable === 'false' ? false : undefined,
      q,
      includeInactive: includeInactive === 'true',
    });
  }

  @Get('items/:id')
  @ApiOperation({ summary: 'Get menu item detail (Manager+)' })
  getItem(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.menuService.getAdminItemById(restaurantId, id);
  }

  @Post('items')
  @ApiOperation({ summary: 'Create a menu item with variants and modifier groups (Manager+)' })
  createItem(@TenantId() restaurantId: string, @Body() dto: CreateMenuItemDto) {
    return this.menuService.createItem(restaurantId, dto);
  }

  @Put('items/:id')
  @ApiOperation({ summary: 'Update a menu item, variants, and modifier groups (Manager+)' })
  updateItem(
    @TenantId() restaurantId: string,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateMenuItemDto,
  ) {
    return this.menuService.updateItem(restaurantId, id, dto);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Deactivate (soft-delete) a menu item (Manager+)' })
  deactivateItem(@TenantId() restaurantId: string, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.menuService.deactivateItem(restaurantId, id);
  }

  // --- Image Upload ---

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_SIZE_BYTES } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({ summary: 'Upload a menu item image (JPEG/PNG/WebP, max 5 MB)' })
  uploadMenuImage(@TenantId() restaurantId: string, @UploadedFile() file?: UploadedImageFile) {
    return this.storageService.saveMenuImage(restaurantId, file);
  }
}
