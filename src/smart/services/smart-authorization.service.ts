import { Injectable } from '@nestjs/common';
import { ClientsService } from '../../clients/clients.service';
import { isSmartScope, isSmartScopeAllowed } from '../constants/smart-scopes';

/** Handles SMART App Launch authorization validation within the OIDC lifecycle. */
@Injectable()
export class SmartAuthorizationService {
  constructor(private readonly clientsService: ClientsService) {}

  async handleAuthorizationRequest(ctx: any, next: () => Promise<any>) {
    if (ctx.method !== 'GET' || ctx.path !== '/auth') return next();

    const clientId =
      typeof ctx.query.client_id === 'string' ? ctx.query.client_id : undefined;
    if (!clientId) return next();

    const scopeValue =
      typeof ctx.query.scope === 'string' ? ctx.query.scope : '';
    const requestedScopes = scopeValue.split(/\s+/).filter(Boolean);
    const smartScopes = requestedScopes.filter(
      (scope) =>
        isSmartScope(scope) && !['openid', 'offline_access'].includes(scope),
    );

    const launchValue = ctx.query.launch;
    const audValue = ctx.query.aud;
    const resourceValue = ctx.query.resource;
    const isSmartRequest =
      launchValue !== undefined ||
      audValue !== undefined ||
      smartScopes.length > 0 ||
      ctx.query.appId !== undefined;

    if (!isSmartRequest) return next();

    const requestedRedirect =
      typeof ctx.query.redirect_uri === 'string' ? ctx.query.redirect_uri : '';
    const normalClient =
      await this.clientsService.findByClientIdWithSmartConfig(clientId);

    // A normal OAuth client keeps its existing behavior. If it does
    // not exist, interpret client_id as a SMART App ID and resolve the
    // parent client using the exact appId + redirect_uri combination.
    const smartResolution = normalClient
      ? null
      : await this.clientsService.findSmartApplicationByAppIdAndRedirectUri(
          clientId,
          requestedRedirect,
        );
    const client = normalClient ?? smartResolution?.parentClient ?? null;
    // The resolver loads the SMART config through the app relation. Do not
    // assume parentClient.smartConfig is hydrated as an inverse relation.
    const smartConfig = smartResolution?.smartConfig ?? client?.smartConfig;
    const fail = (description: string) => {
      ctx.status = 400;
      ctx.type = 'application/json';
      ctx.body = {
        error: 'invalid_request',
        error_description: description,
      };
    };

    if (!client?.enabled || !smartConfig?.enabled) {
      fail('SMART is not enabled for this client.');
      return;
    }

    // For SMART App IDs, the app was resolved using client_id +
    // exact redirect_uri. Normal OAuth clients are not allowed to
    // borrow a child app's permissions.
    const smartApp = smartResolution?.app ?? null;
    if (!smartApp || !smartApp.enabled) {
      fail(
        'The client_id and redirect_uri do not identify an enabled SMART application.',
      );
      return;
    }
    if (!requestedRedirect) {
      fail('A registered SMART redirect_uri is required.');
      return;
    }

    if (!smartConfig.fhirAudience) {
      fail('A FHIR audience must be configured for this client.');
      return;
    }

    if (
      audValue !== undefined &&
      (typeof audValue !== 'string' || !audValue.trim())
    ) {
      fail('SMART aud must be a single non-empty URL.');
      return;
    }

    if (
      resourceValue !== undefined &&
      (typeof resourceValue !== 'string' || !resourceValue.trim())
    ) {
      fail('resource must be a single non-empty URL.');
      return;
    }

    const aud = typeof audValue === 'string' ? audValue : undefined;
    const resource =
      typeof resourceValue === 'string' ? resourceValue : undefined;

    if (
      (!aud && !resource) ||
      (aud && aud !== smartConfig.fhirAudience) ||
      (resource && resource !== smartConfig.fhirAudience) ||
      (aud && resource && aud !== resource)
    ) {
      fail(
        "The requested audience does not match this client's configured FHIR audience.",
      );
      return;
    }

    // SMART uses `aud`; oidc-provider selects the resource server using
    // RFC 8707's `resource` parameter.
    if (aud && !resource) ctx.query.resource = aud;

    // The SMART App's selected scopes are the runtime authorization
    // boundary. Parent-client scopes are used when configuring the app
    // (to constrain what can be selected), not as a second runtime grant.
    const configuredSmartGrants = smartApp.allowedScopes ?? [];
    const disallowedScopes = smartScopes.filter(
      (scope) => !isSmartScopeAllowed(scope, configuredSmartGrants),
    );
    if (disallowedScopes.length > 0) {
      fail(
        `The client is not permitted to request these SMART scopes: ${disallowedScopes.join(' ')}.`,
      );
      return;
    }

    if (launchValue !== undefined) {
      if (
        typeof launchValue !== 'string' ||
        !launchValue.trim() ||
        launchValue.length > 2048
      ) {
        fail(
          'The EHR launch parameter must be a non-empty string no longer than 2048 characters.',
        );
        return;
      }

      if (!(smartApp.launchTypes ?? []).includes('launch-ehr')) {
        fail('EHR launch is not enabled for this client.');
        return;
      }

      if (!requestedScopes.includes('launch')) {
        fail('An EHR launch request must include the launch scope.');
        return;
      }

      // Preserve any other claims requested by the SMART app while
      // binding the EHR-provided value to this authorization code.
      let claimsRequest: Record<string, any> = {};
      const rawClaims = ctx.query.claims;
      if (rawClaims !== undefined) {
        if (typeof rawClaims !== 'string') {
          fail('The claims parameter must be a single JSON object.');
          return;
        }
        try {
          const parsed = JSON.parse(rawClaims);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('claims must be an object');
          }
          claimsRequest = parsed as Record<string, any>;
        } catch {
          fail('The claims parameter must contain valid JSON.');
          return;
        }
      }

      // OIDC claims requests only permit `userinfo` and `id_token`
      // members. Use the standards-valid UserInfo member as transient
      // authorization-code transport; extraTokenClaims promotes this
      // value to the SMART access token. TSCloak does not resolve or
      // independently persist launch context.
      const userInfoClaims = claimsRequest.userinfo ?? {};
      if (
        !userInfoClaims ||
        typeof userInfoClaims !== 'object' ||
        Array.isArray(userInfoClaims)
      ) {
        fail('The userinfo claims request must be a JSON object.');
        return;
      }

      userInfoClaims.launch = {
        value: launchValue,
        essential: true,
      };
      claimsRequest.userinfo = userInfoClaims;
      ctx.query.claims = JSON.stringify(claimsRequest);
    } else {
      if (requestedScopes.includes('launch')) {
        fail('The launch scope requires an EHR-provided launch parameter.');
        return;
      }

      if (
        !requestedScopes.some((scope) =>
          ['launch/patient', 'launch/encounter'].includes(scope),
        )
      ) {
        fail(
          'A standalone SMART launch must request launch/patient or launch/encounter.',
        );
        return;
      }

      if (!(smartApp.launchTypes ?? []).includes('launch-standalone')) {
        fail('Standalone launch is not enabled for this client.');
        return;
      }

      // A client must not be able to manufacture a launch claim for a
      // standalone authorization request.
      if (typeof ctx.query.claims === 'string') {
        try {
          const requestedClaims = JSON.parse(ctx.query.claims);
          if (
            requestedClaims?.userinfo?.launch !== undefined ||
            requestedClaims?.id_token?.launch !== undefined
          ) {
            fail(
              'The launch claim can only be supplied by the EHR launch parameter.',
            );
            return;
          }
        } catch {
          fail('The claims parameter must contain valid JSON.');
          return;
        }
      }
    }

    await next();
  }

  /** Adds the EHR launch context to SMART access tokens at issuance/refresh. */
  getExtraTokenClaims(ctx: any): Record<string, string> | undefined {
    const source =
      ctx.oidc.entities.AuthorizationCode ?? ctx.oidc.entities.RefreshToken;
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
}
