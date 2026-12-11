import { Injectable, UnauthorizedException } from '@nestjs/common';

import * as argon2 from 'argon2';

import { ClientsService } from '../clients/clients.service';
import { SmartApplicationService } from '../smart/services/smart-application.service';
import { User } from '../identity/entities/user.entity';
import { IdentityService } from '../identity/identity.service';

@Injectable()
export class AuthenticationService {
  constructor(
    private readonly identityService: IdentityService,
    private readonly clientsService: ClientsService,
    private readonly smartApplicationService: SmartApplicationService,
  ) {}

  async authenticate(
    username: string,
    password: string,
    client_id: string,
    redirect_uri?: string,
  ): Promise<User> {
    // Normal OAuth clients keep the existing authentication path. For SMART
    // authorization, client_id is the SMART App ID, while users are owned by
    // the parent TSCloak client. Resolve the app using the exact redirect URI
    // before looking up the user in the parent client's user directory.
    const normalClient = await this.clientsService.findByClientId(client_id);

    let authenticationClientId = client_id;

    if (!normalClient) {
      const smartResolution = redirect_uri
        ? await this.smartApplicationService.findSmartApplicationByAppIdAndRedirectUri(
            client_id,
            redirect_uri,
          )
        : null;

      if (
        !smartResolution?.app?.enabled ||
        !smartResolution.parentClient?.enabled
      ) {
        throw new UnauthorizedException('Invalid username or password');
      }

      authenticationClientId = smartResolution.parentClient.clientId;
    }

    const user = await this.identityService.findByUsername(
      username,
      authenticationClientId,
    );

    if (!user || !user.enabled) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const validPassword = await argon2.verify(user.passwordHash, password);

    if (!validPassword) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const requiredRole = await this.clientsService.requiredRoleForClient(
      authenticationClientId,
      redirect_uri,
    );

    if (
      requiredRole &&
      !user.roles?.some((role) => role.name === requiredRole)
    ) {
      throw new UnauthorizedException(
        'User is not allowed to access this portal',
      );
    }

    return user;
  }
}
