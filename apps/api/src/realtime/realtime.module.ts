import { Module } from '@nestjs/common';
import { RealtimeService } from './realtime.service';
import { NotificationsController } from './notifications.controller';
@Module({ providers: [RealtimeService], controllers: [NotificationsController], exports: [RealtimeService] })
export class RealtimeModule { }
