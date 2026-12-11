import { RealtimeModule } from './realtime/realtime.module';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from './common/auth/auth.guard';
import { CoreModule } from './core/core.module';
import { DatabaseModule } from './database/database.module';
import { ConciergeModule } from './modules/concierge/concierge.module';
import { AdminModule } from './modules/admin/admin.module';
import { CustomerModule } from './modules/customer/customer.module';
import { SharedModule } from './modules/shared/shared.module';

@Module({
  imports: [DatabaseModule, CoreModule, SharedModule, CustomerModule, AdminModule, RealtimeModule, ConciergeModule],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule { }
