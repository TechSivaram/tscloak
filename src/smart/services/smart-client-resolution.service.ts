import { Injectable } from '@nestjs/common';
import { SmartApplicationService } from './smart-application.service';
import { Client } from '../../clients/entities/client.entity';

export interface ResolvedSmartOidcClient {
  parentClient: Client;
  appId: string;
  redirectUris: string[];
  allowedScopes: string[];
  postLogoutRedirectUris: string[];
}

/**
 * Resolves SMART App Launch application identifiers to their owning TSCloak
 * client. The OIDC adapter remains responsible for resolving ordinary OIDC
 * clients and translating the resulting domain client into provider metadata.
 */
@Injectable()
export class SmartClientResolutionService {
  constructor(
    private readonly smartApplicationService: SmartApplicationService,
  ) {}

  async resolve(
    clientId: string,
    request: any,
  ): Promise<ResolvedSmartOidcClient | null> {
    const requestPath = (request?.path ?? '').split('?')[0];
    const isEndSessionRequest =
      request?.oidc?.route === 'end_session' ||
      request?.oidc?.route === 'session.end' ||
      requestPath === '/session/end';

    // RP-Initiated Logout has no original redirect_uri. Resolve the app from
    // the ID-token audience and expose its own logout redirect allowlist.
    if (isEndSessionRequest) {
      const logoutApp =
        await this.smartApplicationService.findEnabledSmartApplicationByAppId(
          clientId,
        );
      if (!logoutApp) return null;

      return {
        parentClient: logoutApp.parentClient,
        appId: clientId,
        redirectUris: logoutApp.app.redirectUris ?? [],
        allowedScopes: logoutApp.app.allowedScopes ?? [],
        postLogoutRedirectUris: logoutApp.app.postLogoutRedirectUris ?? [],
      };
    }

    const params = request?.oidc?.params ?? {};
    const query = request?.query ?? {};
    const redirectUri =
      typeof params.redirect_uri === 'string'
        ? params.redirect_uri
        : typeof query.redirect_uri === 'string'
          ? query.redirect_uri
          : undefined;

    if (!redirectUri) return null;

    const resolved =
      await this.smartApplicationService.findSmartApplicationByAppIdAndRedirectUri(
        clientId,
        redirectUri,
      );
    if (!resolved) return null;

    return {
      parentClient: resolved.parentClient,
      appId: clientId,
      redirectUris: resolved.app.redirectUris ?? [],
      allowedScopes: resolved.app.allowedScopes ?? [],
      postLogoutRedirectUris: resolved.app.postLogoutRedirectUris ?? [],
    };
  }
}
