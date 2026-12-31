import {
  Body,
  Controller,
  Get,
  Headers,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { GuestSessionGuard, type RequestWithGuestSession } from '../session/guest-session.guard';
import { CancelOrderItemDto, PlaceOrderDto } from './dto/orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('Guest - Orders')
@Public()
@UseGuards(GuestSessionGuard)
@Controller('orders')
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Unique key (8–80 chars) so duplicate taps never create two orders',
  })
  @ApiOperation({ summary: 'Place order from shared cart (server-priced, idempotent)' })
  async placeOrder(
    @Req() req: RequestWithGuestSession,
    @Res({ passthrough: true }) res: Response,
    @Body() dto: PlaceOrderDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    const result = await this.ordersService.placeOrderFromCart(
      req.guestSession!,
      dto,
      idempotencyKey,
    );
    res.status(result.idempotentReplay ? HttpStatus.OK : HttpStatus.CREATED);
    return result;
  }

  @Get()
  @ApiOperation({ summary: 'List all order rounds and item statuses for the active session' })
  listSessionOrders(@Req() req: RequestWithGuestSession) {
    return this.ordersService.listSessionOrders(req.guestSession!);
  }

  @Post('items/:id/cancel')
  @ApiOperation({ summary: 'Cancel an order item while still Pending or Accepted' })
  cancelItem(
    @Req() req: RequestWithGuestSession,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CancelOrderItemDto,
  ) {
    return this.ordersService.cancelOrderItem(req.guestSession!, id, dto.reason);
  }
}
