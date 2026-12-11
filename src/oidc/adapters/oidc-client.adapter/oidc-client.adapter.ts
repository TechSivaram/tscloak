import { ConfigService } from '@nestjs/config';
import { ClientsService } from '../../../clients/clients.service';
import {
  expandSmartScopeGrants,
  SMART_SUPPORTED_SCOPES,
} from '../../../smart/constants/smart-scopes';
import { Client } from '../../../clients/entities/client.entity';
import { InteractionMode } from '../../../clients/enums/interaction-mode.enum';
import { oidcRequestContext } from '../../oidc-request-context';

export class OidcClientAdapter {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Find a client by client_id.
   *
   * Called by oidc-provider during:
   * - authorization
   * - token exchange
   * - client authentication
   * - dynamic client registration management
   */
  async find(clientId: string): Promise<Record<string, unknown> | undefined> {
    // Preserve existing OAuth client registrations. SMART App IDs are
    // considered only when no normal OAuth client has this identifier.
    const client =
      await this.clientsService.findByClientIdWithSmartConfig(clientId);

    if (client) {
      if (!client.enabled) return undefined;
      return this.toOidcClient(client);
    }

    // For SMART, client_id carries the SMART App ID. Resolve it together
    // with redirect_uri, then use the owning TSCloak client internally.
    // oidc-provider invokes find() for both /auth and /token; in both cases
    // the request context contains the parsed request parameters.
    const request = oidcRequestContext.getStore();
    const requestPath = (request?.path ?? '').split('?')[0];
    const isEndSessionRequest =
      request?.oidc?.route === 'end_session' ||
      request?.oidc?.route === 'session.end' ||
      requestPath === '/session/end';

    // RP-Initiated Logout has no original redirect_uri parameter. Resolve the
    // app from the ID-token audience (client_id) and expose its own registered
    // post-logout redirect allowlist to oidc-provider.
    if (isEndSessionRequest) {
      const logoutApp =
        await this.clientsService.findEnabledSmartApplicationByAppId(clientId);
      if (!logoutApp) return undefined;

      return this.toOidcClient(logoutApp.parentClient, {
        appId: clientId,
        redirectUris: logoutApp.app.redirectUris ?? [],
        allowedScopes: logoutApp.app.allowedScopes ?? [],
        postLogoutRedirectUris:
          logoutApp.app.postLogoutRedirectUris ?? [],
      });
    }

    const params = request?.oidc?.params ?? {};
    const query = (request as any)?.query ?? {};
    const redirectUri =
      typeof params.redirect_uri === 'string'
        ? params.redirect_uri
        : typeof query.redirect_uri === 'string'
          ? query.redirect_uri
          : undefined;

    if (!redirectUri) return undefined;

    const resolved =
      await this.clientsService.findSmartApplicationByAppIdAndRedirectUri(
        clientId,
        redirectUri,
      );

    if (!resolved) return undefined;

    return this.toOidcClient(resolved.parentClient, {
      appId: clientId,
      redirectUris: resolved.app.redirectUris ?? [],
      allowedScopes: resolved.app.allowedScopes ?? [],
      postLogoutRedirectUris: resolved.app.postLogoutRedirectUris ?? [],
    });
  }

  /**
   * Create or update a dynamically registered client.
   *
   * Called by oidc-provider Dynamic Client Registration endpoint.
   */
  async upsert(
    clientId: string,
    payload: Record<string, unknown>,
    _expiresIn?: number,
  ): Promise<void> {
    let client = await this.clientsService.findByClientId(clientId);

    if (!client) {
      client = new Client();

      client.clientId = clientId;
      client.enabled = true;
    }

    client.clientSecret =
      typeof payload.client_secret === 'string' ? payload.client_secret : null;

    client.name =
      typeof payload.client_name === 'string' ? payload.client_name : clientId;

    client.redirectUris = Array.isArray(payload.redirect_uris)
      ? payload.redirect_uris.map(String)
      : [];

    /*
     * OIDC RP-Initiated Logout
     *
     * Persist the redirect URIs that the client is
     * allowed to use after logout.
     */
    client.postLogoutRedirectUris = Array.isArray(
      payload.post_logout_redirect_uris,
    )
      ? payload.post_logout_redirect_uris.map(String)
      : [];

    client.allowedScopes =
      typeof payload.scope === 'string'
        ? payload.scope.split(' ').filter(Boolean)
        : [];

    client.grantTypes = Array.isArray(payload.grant_types)
      ? payload.grant_types.map(String)
      : ['authorization_code'];

    client.responseTypes = Array.isArray(payload.response_types)
      ? payload.response_types.map(String)
      : ['code'];

    const authMethods = Array.isArray(payload.token_endpoint_auth_methods)
      ? payload.token_endpoint_auth_methods.map(String)
      : typeof payload.token_endpoint_auth_method === 'string'
        ? [payload.token_endpoint_auth_method]
        : ['none'];
    client.tokenEndpointAuthMethods = authMethods;
    client.jwksUri =
      typeof payload.jwks_uri === 'string' ? payload.jwks_uri : null;

    /**
     * TSCloak-specific interaction configuration
     */
    client.interactionMode =
      payload.interaction_mode === InteractionMode.EXTERNAL
        ? InteractionMode.EXTERNAL
        : InteractionMode.HOSTED;

    client.interactionLoginUrl =
      typeof payload.interaction_login_url === 'string'
        ? payload.interaction_login_url
        : null;

    client.interactionConsentUrl =
      typeof payload.interaction_consent_url === 'string'
        ? payload.interaction_consent_url
        : null;

    await this.clientsService.save(client);
  }

  /**
   * Remove a dynamically registered client.
   *
   * Required for Dynamic Client Registration DELETE support.
   */
  async destroy(clientId: string): Promise<void> {
    await this.clientsService.deleteByClientId(clientId);
  }

  /**
   * Convert our domain Client entity into the format expected
   * by oidc-provider.
   */
  private toOidcClient(
    client: Client,
    smartApp?: {
      appId: string;
      redirectUris: string[];
      allowedScopes: string[];
      postLogoutRedirectUris: string[];
    },
  ): Record<string, unknown> {
    return {
      // Externally the SMART App ID is the OAuth client_id. The parent
      // client remains the source of identity, authentication and policy.
      client_id: smartApp?.appId ?? client.clientId,

      ...(client.clientSecret
        ? {
            client_secret: client.clientSecret,
          }
        : {}),

      client_name: client.name,

      redirect_uris: smartApp?.redirectUris ?? client.redirectUris ?? [],

      /*
       * OIDC RP-Initiated Logout
       *
       * oidc-provider uses this list to validate
       * post_logout_redirect_uri.
       */
      post_logout_redirect_uris:
        smartApp?.postLogoutRedirectUris ?? client.postLogoutRedirectUris ?? [],

      // Expose the provider-wide SMART vocabulary so newly selected
      // scopes do not require a client-metadata refresh or server restart.
      // Actual SMART scope grants are restricted per request by
      // getResourceServerInfo using this Client's live database config.
      // oidc-provider validates every client metadata scope against the
      // provider-wide catalogue. Advertise only this client's configured
      // standard scopes plus its SMART grants. Expand wildcard grants so
      // concrete requests (for example user/Patient.rs) pass exact matching.
      scope: [
        ...new Set([
          ...(client.allowedScopes ?? []).filter(
            (scope) =>
              (SMART_SUPPORTED_SCOPES as readonly string[]).includes(scope) ||
              ['profile', 'email', 'roles', 'scim'].includes(scope),
          ),
          ...expandSmartScopeGrants(
            smartApp?.allowedScopes ?? client.smartConfig?.allowedScopes ?? [],
          ),
        ]),
      ].join(' '),

      grant_types: client.grantTypes,

      response_types: client.responseTypes,

      token_endpoint_auth_methods: client.tokenEndpointAuthMethods ?? ['none'],

      token_endpoint_auth_method: this.resolveTokenEndpointAuthMethod(client),

      ...(client.jwksUri ? { jwks_uri: client.jwksUri } : {}),

      /**
       * TSCloak-specific metadata
       */
      interaction_mode: client.interactionMode,

      ...(client.interactionLoginUrl
        ? {
            interaction_login_url: client.interactionLoginUrl,
          }
        : {}),

      ...(client.interactionConsentUrl
        ? {
            interaction_consent_url: client.interactionConsentUrl,
          }
        : {}),
    };
  }

  private resolveTokenEndpointAuthMethod(client: Client): string {
    const methods = client.tokenEndpointAuthMethods ?? ['none'];
    const requestMethod = this.requestedTokenEndpointAuthMethod();

    if (requestMethod) {
      if (
        methods.includes(requestMethod) &&
        (requestMethod !== 'private_key_jwt' || client.jwksUri)
      ) {
        return requestMethod;
      }

      // Make the provider's built-in method check reject this request. The
      // methods offered by the request and this sentinel cannot match.
      return requestMethod === 'none' ? 'client_secret_basic' : 'none';
    }

    // A client that allows the public method must retain public-client
    // protections during authorization, including PKCE requirements.
    if (methods.includes('none')) return 'none';

    if (methods.includes('private_key_jwt') && client.jwksUri) {
      return 'private_key_jwt';
    }
    if (methods.includes('client_secret_basic')) return 'client_secret_basic';
    if (methods.includes('client_secret_post')) return 'client_secret_post';
    if (methods.includes('client_secret_jwt')) return 'client_secret_jwt';
    return 'none';
  }

  private requestedTokenEndpointAuthMethod(): string | undefined {
    const request = oidcRequestContext.getStore();

    if (request?.oidc?.route !== 'token') {
      return undefined;
    }

    const authorization = request.headers?.authorization;

    // client_secret_basic
    if (typeof authorization === 'string' && /^Basic\s/i.test(authorization)) {
      return 'client_secret_basic';
    }

    const params = request.oidc.params ?? {};

    // client_secret_post
    if (
      typeof params.client_secret === 'string' &&
      params.client_secret.length > 0
    ) {
      return 'client_secret_post';
    }

    // client_secret_jwt / private_key_jwt
    if (typeof params.client_assertion === 'string') {
      try {
        const encodedHeader = params.client_assertion.split('.')[0];

        if (!encodedHeader) {
          return undefined;
        }

        const header = JSON.parse(
          Buffer.from(encodedHeader, 'base64url').toString('utf8'),
        ) as { alg?: string };

        const alg = header.alg;

        if (!alg) {
          return undefined;
        }

        // HMAC => client_secret_jwt
        if (/^HS\d+$/i.test(alg)) {
          return 'client_secret_jwt';
        }

        // Asymmetric => private_key_jwt
        if (
          /^RS\d+$/i.test(alg) ||
          /^PS\d+$/i.test(alg) ||
          /^ES\d+$/i.test(alg) ||
          /^EdDSA$/i.test(alg)
        ) {
          return 'private_key_jwt';
        }

        return undefined;
      } catch {
        return undefined;
      }
    }

    // No client authentication
    return 'none';
  }
}
