import { Module } from '@nestjs/common';
import { ConciergeController } from './concierge.controller';
@Module({ controllers: [ConciergeController] })
export class ConciergeModule {
}
