import { Module } from '@nestjs/common';
import { ClientsModule } from '../clients/clients.module';
import { SmartAuthorizationService } from './services/smart-authorization.service';
import { SmartClientResolutionService } from './services/smart-client-resolution.service';
import { SmartTokenService } from './services/smart-token.service';

@Module({
  imports: [ClientsModule],
  providers: [
    SmartAuthorizationService,
    SmartClientResolutionService,
    SmartTokenService,
  ],
  exports: [
    SmartAuthorizationService,
    SmartClientResolutionService,
    SmartTokenService,
  ],
})
export class SmartModule {}
