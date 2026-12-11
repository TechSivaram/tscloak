import { Module } from '@nestjs/common';

//import { AuthenticationController } from './authentication.controller';
import { AuthenticationService } from './authentication.service';

import { ClientsModule } from 'src/clients/clients.module';
import { IdentityModule } from '../identity/identity.module';
import { SmartModule } from '../smart/smart.module';

@Module({
  imports: [IdentityModule, ClientsModule, SmartModule],

  providers: [AuthenticationService],

  exports: [AuthenticationService],
})
export class AuthenticationModule {}
