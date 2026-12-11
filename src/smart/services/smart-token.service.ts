import { Injectable } from '@nestjs/common';
import { ClientsService } from '../../clients/clients.service';
import { SmartApplicationService } from './smart-application.service';
import { expandSmartScopeGrants } from '../constants/smart-scopes';

/** Owns SMART-specific access-token claims and FHIR resource-server policy. */
@Injectable()
export class SmartTokenService {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly smartApplicationService: SmartApplicationService,
  ) {}

  /** Adds the opaque EHR launch context to SMART access tokens at issuance/refresh. */
  getExtraTokenClaims(ctx: any): Record<string, string> | undefined {
    const source =
      ctx?.oidc?.entities?.AuthorizationCode ??
      ctx?.oidc?.entities?.RefreshToken;
    const claims = source?.claims as
      { userinfo?: { launch?: string | { value?: unknown } } } | undefined;
    const requestedLaunch = claims?.userinfo?.launch;
    const launch =
      typeof requestedLaunch === 'string'
        ? requestedLaunch
        : requestedLaunch?.value;

    return typeof launch === 'string' && launch.length > 0
      ? { launch }
      : undefined;
  }

  /** Resolves the resource-server metadata for ordinary OIDC and SMART FHIR tokens. */
  async getResourceServerInfo(
    ctx: any,
    resourceIndicator: string,
    client: any,
  ): Promise<{ audience: string; scope: string; accessTokenFormat: 'jwt' }> {
    // For SMART requests oidc-provider's client_id is the SMART App ID,
    // not the parent Client ID. Resolve the app again using the same
    // appId + redirect_uri pair supplied at token exchange.
    const oidcParams = ctx?.oidc?.params ?? {};
    const requestBody = ctx?.request?.body ?? {};
    const tokenRedirectUri =
      typeof oidcParams.redirect_uri === 'string'
        ? oidcParams.redirect_uri
        : typeof requestBody.redirect_uri === 'string'
          ? requestBody.redirect_uri
          : undefined;
    const smartResolution = tokenRedirectUri
      ? await this.smartApplicationService.findSmartApplicationByAppIdAndRedirectUri(
          client.clientId,
          tokenRedirectUri,
        )
      : null;
    const registeredClient = smartResolution?.parentClient
      ? {
          ...smartResolution.parentClient,
          smartConfig: smartResolution.smartConfig,
        }
      : await this.clientsService.findByClientIdWithSmartConfig(
          client.clientId,
        );

    const clientResource = `urn:tscloak:client:${encodeURIComponent(client.clientId)}`;

    // Preserve the default TSCloak resource for ordinary OIDC.
    if (resourceIndicator === clientResource) {
      return {
        audience: client.clientId,
        scope:
          registeredClient?.allowedScopes.join(' ') ??
          'openid profile email offline_access roles',
        accessTokenFormat: 'jwt',
      };
    }

    // Non-default resources must match this Client's enabled SMART FHIR audience.
    if (
      !registeredClient?.smartConfig?.enabled ||
      !registeredClient.smartConfig.fhirAudience ||
      resourceIndicator !== registeredClient.smartConfig.fhirAudience
    ) {
      throw new Error('Unregistered SMART FHIR audience');
    }

    if (!smartResolution?.app) {
      throw new Error('Unregistered SMART application');
    }

    return {
      audience: registeredClient.smartConfig.fhirAudience,
      // Issue only the grants selected for this SMART App.
      scope: expandSmartScopeGrants(
        smartResolution.app.allowedScopes ?? [],
      ).join(' '),
      accessTokenFormat: 'jwt',
    };
  }
}
