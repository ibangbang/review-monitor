import { Module } from '@nestjs/common';
import { CommonModule } from '../../common/common.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Application,
  Review,
  ReviewEvent,
  ReviewNote,
  StoreApp,
  StoreConnection,
  User,
} from '../../database/entities';
import { StoresModule } from '../stores/stores.module';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [
    CommonModule,
    StoresModule,
    TypeOrmModule.forFeature([Review, ReviewEvent, ReviewNote, Application, StoreApp, StoreConnection, User]),
  ],
  controllers: [ReviewsController],
  providers: [ReviewsService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
