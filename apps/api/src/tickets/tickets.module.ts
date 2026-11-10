import { Module } from '@nestjs/common';
import { CryptoService } from '../common/crypto.service';
import { PublicTicketsController, TicketsController } from './tickets.controller';
import { PhotosService } from './photos.service';
import { QuotesService } from './quotes.service';
import { ReceiptService } from './receipt.service';
import { TicketsService } from './tickets.service';

@Module({
  controllers: [TicketsController, PublicTicketsController],
  providers: [TicketsService, QuotesService, PhotosService, ReceiptService, CryptoService],
})
export class TicketsModule {}
