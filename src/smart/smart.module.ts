import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { SmartAuthorizationService } from './services/smart-authorization.service';

@Module({
  imports: [ClientsModule],
  providers: [SmartAuthorizationService],
  exports: [SmartAuthorizationService],
})
export class SmartModule {}
