import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { SmartAuthorizationService } from './services/smart-authorization.service';
import { SmartClientResolutionService } from './services/smart-client-resolution.service';

@Module({
  imports: [ClientsModule],
  providers: [SmartAuthorizationService, SmartClientResolutionService],
  exports: [SmartAuthorizationService, SmartClientResolutionService],
})
export class SmartModule {}
