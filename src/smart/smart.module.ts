import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientsModule } from '../clients/clients.module';
import { IdentityModule } from '../identity/identity.module';
import { SecurityModule } from '../security/security.module';
import { ClientSmartConfig } from './entities/client-smart-config.entity';
import { ClientSmartApplication } from './entities/client-smart-application.entity';
import {
  ClientSmartLaunchType,
  ClientSmartRedirectUri,
  ClientSmartScope,
} from './entities/client-smart-config-value.entity';
import { Client } from '../clients/entities/client.entity';
import { ClientAdminSmartApplicationsController } from './controllers/client-admin-smart-applications.controller';
import { ClientAdminSmartConfigController } from './controllers/client-admin-smart-config.controller';
import { SmartApplicationService } from './services/smart-application.service';
import { SmartAuthorizationService } from './services/smart-authorization.service';
import { SmartClientResolutionService } from './services/smart-client-resolution.service';
import { SmartTokenService } from './services/smart-token.service';

@Module({
  imports: [
    ClientsModule,
    forwardRef(() => IdentityModule),
    SecurityModule,
    TypeOrmModule.forFeature([
      Client,
      ClientSmartConfig,
      ClientSmartApplication,
      ClientSmartRedirectUri,
      ClientSmartLaunchType,
      ClientSmartScope,
    ]),
  ],
  controllers: [
    ClientAdminSmartConfigController,
    ClientAdminSmartApplicationsController,
  ],
  providers: [
    SmartApplicationService,
    SmartAuthorizationService,
    SmartClientResolutionService,
    SmartTokenService,
  ],
  exports: [
    SmartApplicationService,
    SmartAuthorizationService,
    SmartClientResolutionService,
    SmartTokenService,
  ],
})
export class SmartModule {}
