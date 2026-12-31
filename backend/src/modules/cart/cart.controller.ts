import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { GuestSessionGuard, type RequestWithGuestSession } from '../session/guest-session.guard';
import { CartService } from './cart.service';
import { AddCartItemDto, UpdateCartItemQtyDto } from './dto/cart.dto';

@ApiTags('Guest - Shared Cart')
@Public()
@UseGuards(GuestSessionGuard)
@Controller('cart')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  @Get()
  @ApiOperation({ summary: 'Get shared cart snapshot for the active table session' })
  getCart(@Req() req: RequestWithGuestSession) {
    return this.cartService.getCartSnapshot(req.guestSession!);
  }

  @Post('items')
  @ApiOperation({ summary: 'Add item (with variant/modifiers) to shared table cart' })
  addItem(@Req() req: RequestWithGuestSession, @Body() dto: AddCartItemDto) {
    return this.cartService.addItem(req.guestSession!, dto);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Update cart item quantity (0 removes item)' })
  updateQuantity(
    @Req() req: RequestWithGuestSession,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateCartItemQtyDto,
  ) {
    return this.cartService.updateItemQuantity(req.guestSession!, id, dto.quantity);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Remove a line item from the shared cart' })
  removeItem(@Req() req: RequestWithGuestSession, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.cartService.removeItem(req.guestSession!, id);
  }

  @Delete()
  @ApiOperation({ summary: 'Clear all items from the shared cart' })
  clearCart(@Req() req: RequestWithGuestSession) {
    return this.cartService.clearCart(req.guestSession!);
  }
}
