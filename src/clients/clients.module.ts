import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Client } from './entities/client.entity';
import { ClientSmartConfig } from './entities/client-smart-config.entity';
import { ClientSmartLaunchType, ClientSmartRedirectUri, ClientSmartScope } from './entities/client-smart-config-value.entity';

import { ClientsController } from './clients.controller';
import { ClientsService } from './clients.service';

import { ClientRepository } from './repositories/client.repository';
import { TypeOrmClientRepository } from './repositories/typeorm-client.repository';
import { SecurityModule } from 'src/security/security.module';
import { IdentityModule } from 'src/identity/identity.module';
import { ClientAdminSettingsController } from './client-admin-settings.controller';
import { ClientAdminSmartConfigController } from './client-admin-smart-config.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Client, ClientSmartConfig, ClientSmartRedirectUri, ClientSmartLaunchType, ClientSmartScope]),
    forwardRef(() => SecurityModule),
    forwardRef(() => IdentityModule),
  ],

  controllers: [
    ClientsController,
    ClientAdminSettingsController,
    ClientAdminSmartConfigController,
  ],

  providers: [
    ClientsService,

    {
      provide: ClientRepository,
      useClass: TypeOrmClientRepository,
    },
  ],

  exports: [ClientsService, ClientRepository],
})
export class ClientsModule {}
