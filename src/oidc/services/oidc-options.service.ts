import { Injectable } from '@nestjs/common';
import {
  expandSmartScopeGrants,
  isSmartScope,
  isSmartScopeAllowed,
  SMART_SUPPORTED_SCOPES,
} from '../../smart/constants/smart-scopes';
import { ConfigService } from '@nestjs/config';
import { readFile } from 'fs/promises';
import { interactionPolicy } from 'oidc-provider';
import { join } from 'path';

import {
  OidcModuleOptions,
  OidcModuleOptionsFactory,
} from 'nest-oidc-provider';

import { IdentityService } from 'src/identity/identity.service';
import { OidcTokenService } from 'src/security/services/oidc-token.service';
import { SecurityPolicyService } from 'src/security/services/security-policy/security-policy.service';
import { SigningKeyService } from 'src/signing-keys/services/signing-key/signing-key.service';

import { ClientsService } from '../../clients/clients.service';
import { OidcClientAdapter } from '../adapters/oidc-client.adapter/oidc-client.adapter';
import { OidcAdapter } from '../adapters/oidc.adapter/oidc.adapter';
import { oidcRequestContext } from '../oidc-request-context';
import { OidcRepository } from '../repositories/oidc.repository';
import { ClientRegistrationPolicyService } from './client-registration-policy/client-registration-policy.service';

@Injectable()
export class OidcOptionsService implements OidcModuleOptionsFactory {
  constructor(
    private readonly config: ConfigService,
    private readonly identityService: IdentityService,
    private readonly oidcTokenService: OidcTokenService,
    private readonly oidcRepository: OidcRepository,
    private readonly signingKeyService: SigningKeyService,
    private readonly securityPolicyService: SecurityPolicyService,
    private readonly clientRegistrationPolicyService: ClientRegistrationPolicyService,
    private readonly clientsService: ClientsService,
  ) {}

  /**
   * OIDC Provider configuration.
   *
   * The security policy is loaded from the database during
   * provider initialization.
   *
   * oidc-provider TTL callbacks are synchronous, therefore
   * database access cannot happen inside the TTL callbacks.
   *
   * The policy values are loaded once during startup and captured
   * by the synchronous TTL callback closures.
   */
  async createModuleOptions(): Promise<OidcModuleOptions> {
    /**
     * Load server security policy from database.
     *
     * getPolicy() automatically creates the default policy
     * if one does not already exist.
     */
    const securityPolicy = await this.securityPolicyService.getPolicy();

    /**
     * Get validated private JWKS.
     *
     * The private keys are used internally by oidc-provider
     * to sign tokens.
     *
     * oidc-provider automatically exposes only the public
     * components through the JWKS endpoint.
     */
    const jwks = this.signingKeyService.getPrivateJwks();

    return {
      factory: ({ issuer, config, module }) => {
        const provider = new module.Provider(issuer, config);

        /**
         * Expose authentication method information from the
         * established OIDC session to oidc-provider.
         *
         * The interaction controller stores AMR values in the
         * login result:
         *
         *   password only  -> ['pwd']
         *   password + MFA -> ['pwd', 'otp']
         *
         * oidc-provider reads these values from the OIDC context
         * when constructing the ID token claims.
         */
        Object.defineProperties(provider.OIDCContext.prototype, {
          acr: {
            get() {
              return this.session.acr;
            },
          },
          amr: {
            get() {
              return this.session.amr;
            },
          },
        });

        // Keep the current request available to the client adapter. The
        // provider parses token endpoint auth parameters before it loads the
        // client, so the adapter can choose the matching registered method.
        provider.use((ctx, next) => {
          return oidcRequestContext.run(ctx, () => next());
        });

        /**
         * Validate SMART App Launch requests and translate SMART's `aud`
         * parameter to oidc-provider's RFC 8707 `resource` parameter.
         *
         * The opaque EHR `launch` value is never interpreted or stored in a
         * TSCloak-specific table. We bind it to the authorization code using
         * the standard OIDC `claims` request, then add it to the resulting
         * SMART access token at token issuance. The authorization code (and
         * refresh-token chain, when enabled) is the normal short-lived OIDC
         * grant state required to complete the protocol.
         */
        provider.use(async (ctx, next) => {
          if (ctx.method !== 'GET' || ctx.path !== '/auth') return next();

          const clientId =
            typeof ctx.query.client_id === 'string'
              ? ctx.query.client_id
              : undefined;
          if (!clientId) return next();

          const scopeValue =
            typeof ctx.query.scope === 'string' ? ctx.query.scope : '';
          const requestedScopes = scopeValue.split(/\s+/).filter(Boolean);
          const smartScopes = requestedScopes.filter(
            (scope) =>
              isSmartScope(scope) &&
              !['openid', 'offline_access'].includes(scope),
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
            typeof ctx.query.redirect_uri === 'string'
              ? ctx.query.redirect_uri
              : '';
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
                if (
                  !parsed ||
                  typeof parsed !== 'object' ||
                  Array.isArray(parsed)
                ) {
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
              fail(
                'The launch scope requires an EHR-provided launch parameter.',
              );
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

            if (
              !(smartApp.launchTypes ?? []).includes('launch-standalone')
            ) {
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
        });

        /**
         * oidc-provider's built-in UserInfo endpoint rejects every access
         * token with an audience. Our JWT access tokens are audience-bound,
         * so validate them here and return the same scope-filtered UserInfo
         * claims from the enabled account record.
         */
        provider.use(async (ctx, next) => {
          if (!['GET', 'POST'].includes(ctx.method) || ctx.path !== '/me') {
            return next();
          }

          const authorization = ctx.get('authorization');
          const match = /^Bearer\s+(.+)$/i.exec(authorization);
          const accessToken = match?.[1];

          // Preserve the provider's standard UserInfo behavior for opaque
          // access tokens and malformed/non-bearer requests.
          if (!accessToken || !accessToken.includes('.')) {
            return next();
          }

          const unauthorized = (error: string) => {
            ctx.status = 401;
            ctx.set('WWW-Authenticate', 'Bearer error="invalid_token"');
            ctx.body = { error };
          };

          let tokenInfo;

          try {
            tokenInfo = await this.oidcTokenService.validate(accessToken);
          } catch {
            unauthorized('invalid_token');
            return;
          }

          const scopes = new Set(tokenInfo.scope?.split(' ').filter(Boolean));

          if (!scopes.has('openid')) {
            ctx.status = 403;
            ctx.set(
              'WWW-Authenticate',
              'Bearer error="insufficient_scope", scope="openid"',
            );
            ctx.body = {
              error: 'insufficient_scope',
            };
            return;
          }

          const user = await this.identityService.findById(
            tokenInfo.sub,
            tokenInfo.clientId ?? '',
          );

          if (!user) {
            unauthorized('invalid_token');
            return;
          }

          const claims: Record<string, unknown> = {
            sub: user.id,
          };

          if (scopes.has('profile')) {
            claims.name = user.username;
            claims.preferred_username = user.username;
          }

          if (scopes.has('email')) {
            claims.email = user.email;
            claims.email_verified = true;
          }

          if (scopes.has('roles')) {
            claims.roles = user.roles?.map((role) => role.name) ?? [];
          }

          ctx.status = 200;
          ctx.type = 'application/json';
          ctx.body = claims;
        });

        /**
         * When a browser already has an authenticated OIDC
         * session for another client, start a fresh session
         * for the requested client.
         *
         * Same-client requests continue to use normal OIDC SSO.
         */
        provider.use(async (ctx, next) => {
          if (ctx.method === 'GET' && ctx.path === '/auth') {
            const requestedClientId =
              typeof ctx.query.client_id === 'string'
                ? ctx.query.client_id
                : undefined;

            if (requestedClientId) {
              try {
                const session = await provider.Session.get(ctx);

                if (session?.accountId) {
                  const clientSessionId = session.sidFor(requestedClientId);

                  if (!clientSessionId) {
                    await session.destroy();

                    const { maxAge, ...cookieOptions } =
                      provider.configuration('cookies.long');

                    ctx.cookies.set(
                      provider.cookieName('session'),
                      null,
                      cookieOptions,
                    );

                    ctx.redirect(ctx.originalUrl);

                    return;
                  }
                }
              } catch {
                // Allow oidc-provider to handle the request
                // normally if the existing session cannot be read.
              }
            }
          }

          await next();
        });

        provider.on('registration_create.success', async (ctx) => {
          const initialAccessToken = ctx.oidc.entities.InitialAccessToken;

          if (initialAccessToken) {
            await initialAccessToken.destroy();
          }
        });

        provider.on('server_error', (ctx, error) => {
          console.error('========== OIDC SERVER ERROR ==========');
          console.error('URL:', ctx?.request?.url);
          console.error('Method:', ctx?.request?.method);
          console.error('Error:', error);
          console.error('Stack:', error?.stack);
          console.error('========================================');
        });

        provider.on('authorization.error', (ctx, error) => {
          console.error('========== OIDC AUTHORIZATION ERROR ==========');
          console.error('URL:', ctx?.request?.url);
          console.error('Error:', error);
          console.error('Stack:', error?.stack);
          console.error('==============================================');
        });

        provider.on('grant.error', (ctx, error) => {
          console.error('========== OIDC GRANT ERROR ==========');
          console.error('URL:', ctx?.request?.url);
          console.error('Error:', error);
          console.error('Stack:', error?.stack);
          console.error('======================================');
        });

        return provider;
      },

      issuer: this.config.get<string>('OIDC_ISSUER') ?? 'http://localhost:3000',
      proxy: true,

      path: '',

      oidc: {
        /**
         * No static clients.
         *
         * Clients are dynamically resolved using
         * OidcClientAdapter.
         */
        clients: [],

        /**
         * Signing keys.
         *
         * Contains private JWKs internally.
         *
         * Supports multiple keys for key rotation.
         */
        jwks,

        tokenEndpointAuthMethods: [
          'none',
          'client_secret_basic',
          'client_secret_post',
          'client_secret_jwt',
          'private_key_jwt',
        ],

        formats: {
          default: 'opaque',

          customizers: {
            jwt: async (_ctx, token, structuredToken) => {
              const scopes = new Set(
                (typeof structuredToken.payload.scope === 'string'
                  ? structuredToken.payload.scope
                  : ''
                )
                  .split(' ')
                  .filter(Boolean),
              );

              if (!scopes.has('roles') || typeof token.accountId !== 'string') {
                return;
              }

              const user = await this.identityService.findByIdForOidc(
                token.accountId,
              );

              if (user) {
                structuredToken.payload.roles =
                  user.roles?.map((role) => role.name) ?? [];
              }
            },
          },
        },

        conformIdTokenClaims: false,

        /**
         * TOKEN AND SESSION LIFETIMES
         *
         * Values are loaded dynamically from SecurityPolicy
         * during OIDC provider initialization.
         *
         * oidc-provider invokes these callbacks synchronously.
         */
        ttl: {
          /**
           * Access Token lifetime.
           */
          AccessToken: () => securityPolicy.accessTokenTtl,
          ClientCredentials: () => securityPolicy.accessTokenTtl,

          /**
           * ID Token lifetime.
           */
          IdToken: () => securityPolicy.idTokenTtl,

          /**
           * Authorization Code lifetime.
           */
          AuthorizationCode: () => securityPolicy.authorizationCodeTtl,

          /**
           * Refresh Token lifetime.
           */
          RefreshToken: () => securityPolicy.refreshTokenTtl,

          /**
           * OIDC Session lifetime.
           */
          Session: () => securityPolicy.sessionTtl,

          /**
           * Login / Consent interaction lifetime.
           */
          Interaction: () => securityPolicy.interactionTtl,

          InitialAccessToken: () => securityPolicy.initialAccessTokenTtl,

          RegistrationAccessToken: () =>
            securityPolicy.registrationAccessTokenTtl,
        },

        /**
         * Recognize the SMART EHR launch parameter and carry it through the
         * provider's authorization interaction. Its value is copied into the
         * standard authorization-code claims payload by the SMART middleware.
         */
        extraParams: ['launch'],

        /**
         * Add the EHR launch context to SMART access tokens. On authorization
         * code exchange, oidc-provider exposes the source code as an OIDC
         * entity. Refresh-token exchanges expose the source refresh token,
         * whose standard claims payload carries the same request context.
         */
        extraTokenClaims: async (ctx) => {
          const source =
            ctx.oidc.entities.AuthorizationCode ??
            ctx.oidc.entities.RefreshToken;
          const claims = source?.claims as
            | { userinfo?: { launch?: string | { value?: unknown } } }
            | undefined;
          const requestedLaunch = claims?.userinfo?.launch;
          const launch =
            typeof requestedLaunch === 'string'
              ? requestedLaunch
              : requestedLaunch?.value;

          return typeof launch === 'string' && launch.length > 0
            ? { launch }
            : undefined;
        },

        /**
         * Additional dynamic client metadata.
         *
         * Used to configure how login and consent
         * interactions are handled for a client.
         */
        extraClientMetadata: {
          properties: [
            'interaction_mode',
            'interaction_login_url',
            'interaction_consent_url',
            'token_endpoint_auth_methods',
          ],
        },

        /**
         * ACCOUNT LOOKUP
         *
         * Called by oidc-provider when it needs
         * account claims for a subject.
         */
        findAccount: async (ctx, accountId) => {
          if (typeof accountId !== 'string' || !accountId) {
            throw new Error(`Invalid OIDC accountId: ${accountId}`);
          }

          const clientId =
            ctx.oidc.client?.clientId ?? ctx.oidc.params?.client_id;

          if (!clientId) {
            throw new Error(
              'Unable to determine the OIDC client for account lookup',
            );
          }

          const user = await this.identityService.findByIdForOidc(accountId);

          if (!user) {
            throw new Error(`OIDC account not found: ${accountId}`);
          }

          const requiredRole = await this.clientsService.requiredRoleForClient(
            clientId,
            ctx.oidc.params?.redirect_uri,
          );

          if (
            requiredRole &&
            !user.roles?.some((role) => role.name === requiredRole)
          ) {
            throw new Error(
              'OIDC account is not allowed to access this portal',
            );
          }

          return {
            accountId: user.id,

            claims: async () => ({
              sub: user.id,
              name: user.username,
              preferred_username: user.username,
              email: user.email,
              email_verified: true,
              roles: user.roles.map((role) => role.name),
            }),
          };
        },

        /**
         * OIDC FEATURES
         */
        features: {
          /**
           * Allow authorization requests to explicitly request
           * standalone OIDC claims such as amr.
           */
          claimsParameter: {
            enabled: true,
          },

          /**
           * Issue JWT access tokens for the provider's
           * default API resource.
           *
           * oidc-provider 9 selects token format through
           * ResourceServer metadata rather than the legacy
           * formats.AccessToken option.
           */
          resourceIndicators: {
            enabled: true,

            defaultResource: async (_ctx, client) =>
              `urn:tscloak:client:${encodeURIComponent(client.clientId)}`,

            // Carry the default resource from the authorization
            // request into the code-exchange access token,
            // including OpenID scope requests.
            useGrantedResource: async () => true,

            getResourceServerInfo: async (ctx, resourceIndicator, client) => {
              // For SMART requests oidc-provider's client_id is the SMART App ID,
              // not the parent Client ID. Resolve the app again using the same
              // appId + redirect_uri pair supplied at token exchange.
              const oidcParams = (ctx as any)?.oidc?.params ?? {};
              const requestBody = (ctx as any)?.request?.body ?? {};
              const tokenRedirectUri =
                typeof oidcParams.redirect_uri === 'string'
                  ? oidcParams.redirect_uri
                  : typeof requestBody.redirect_uri === 'string'
                    ? requestBody.redirect_uri
                    : undefined;
              const smartResolution = tokenRedirectUri
                ? await this.clientsService.findSmartApplicationByAppIdAndRedirectUri(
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

              const clientResource = `urn:tscloak:client:${encodeURIComponent(
                client.clientId,
              )}`;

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

              // Non-default resources must match this Client's enabled SMART
              // FHIR audience; arbitrary Resource Indicators are not accepted.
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
                // Issue only the grants selected for this SMART App. Do not
                // widen the token to every scope enabled on the parent client.
                scope: expandSmartScopeGrants(
                  smartResolution.app.allowedScopes ?? [],
                ).join(' '),
                accessTokenFormat: 'jwt',
              };
            },
          },

          /**
           * Token revocation endpoint.
           */
          revocation: {
            enabled: true,
          },

          clientCredentials: {
            enabled: true,
          },

          /**
           * Disable oidc-provider's built-in
           * development interaction pages.
           *
           * TSCloak handles interactions itself.
           */
          devInteractions: {
            enabled: false,
          },

          /**
           * Token introspection endpoint.
           */
          introspection: {
            enabled: true,
          },

          /**
           * RP-Initiated Logout.
           */
          rpInitiatedLogout: {
            enabled: true,

            logoutSource: async (ctx, form) => {
              // oidc-provider has already resolved and validated the client
              // from the ID token hint. Prefer that resolved client identifier:
              // RP-Initiated Logout commonly omits client_id from the URL.
              const oidcClient = (ctx.oidc as any).client;
              const clientId =
                oidcClient?.clientId ??
                oidcClient?.client_id ??
                ctx.oidc.params?.client_id;

              // SMART App IDs are not rows in the normal Clients table.
              // Resolve them from the SMART Applications table first so the
              // confirmation page displays the registered SMART app name.
              const smartApp = clientId
                ? await this.clientsService.findEnabledSmartApplicationByAppId(
                    clientId,
                  )
                : null;

              // Preserve the existing behavior for ordinary OAuth clients.
              const client = !smartApp && clientId
                ? await this.clientsService.findByClientId(clientId)
                : null;

              const applicationName =
                smartApp?.app.name ?? client?.name ?? 'TSCloak';

              // Escape the configured name before inserting it into HTML.
              const htmlEscapes: Record<string, string> = {
                '&': '&amp;',
                '<': '&lt;',
                '>': '&gt;',
                '"': '&quot;',
                "'": '&#39;',
              };
              const safeApplicationName = applicationName.replace(
                /[&<>"']/g,
                (character) => htmlEscapes[character] ?? character,
              );

              const template = await readFile(
                join(process.cwd(), 'src', 'oidc', 'views', 'logout.html'),
                'utf8',
              );

              ctx.body = template
                .replace('{{APPLICATION_NAME}}', safeApplicationName)
                .replace('{{LOGOUT_FORM}}', form);
            },
          },

          /**
           * Dynamic Client Registration.
           */
          registration: {
            enabled: true,
            initialAccessToken: true,

            policies: this.clientRegistrationPolicyService.getPolicies(),
          },

          registrationManagement: {
            enabled: true,
          },
        },

        /**
         * OIDC INTERACTIONS
         *
         * All login and consent interactions
         * are routed through our interaction controller.
         */
        interactions: {
          policy: this.createInteractionPolicy(),

          url(ctx, interaction) {
            return `/interaction/${interaction.uid}`;
          },
        },

        /**
         * PROVIDER SUPPORTED SCOPES
         *
         * Client-specific permissions are validated
         * from the dynamically loaded client.
         */
        scopes: [
          'openid',
          'profile',
          'email',
          'offline_access',
          'roles',
          'scim',
          ...SMART_SUPPORTED_SCOPES.filter(
            (scope) => !['openid', 'offline_access'].includes(scope),
          ),
        ],

        /**
         * CLAIMS ASSOCIATED WITH SCOPES
         */
        claims: {
          /**
           * OpenID Connect subject identifier.
           */
          openid: ['sub', 'amr'],

          /**
           * Basic user profile information.
           */
          profile: ['name', 'preferred_username'],

          /**
           * User email information.
           */
          email: ['email', 'email_verified'],

          /**
           * Application roles.
           */
          roles: ['roles'],

          /**
           * Authentication Methods References.
           *
           * This is a standalone OIDC claim and is requested
           * through the authorization `claims` parameter.
           *
           * Values are supplied by the OIDC authentication
           * session:
           *
           *   password only  -> ['pwd']
           *   password + TOTP -> ['pwd', 'otp']
           */
          // SMART launch is added to access tokens by extraTokenClaims above.
          // AMR is exposed through the standard OpenID scope claim mapping.
        },
      },
    };
  }

  /**
   * Creates the OIDC interaction policy used by TSCloak.
   *
   * Client-session switching is handled by the provider
   * pre-middleware before oidc-provider starts processing
   * the authorization request.
   */
  private createInteractionPolicy() {
    return interactionPolicy.base();
  }

  /**
   * OIDC Adapter Factory.
   *
   * Client:
   *   Dynamically resolved through ClientsService.
   *
   * Other OIDC runtime models:
   *   Persisted through OidcRepository.
   */
  createAdapterFactory() {
    return (modelName: string) => {
      /**
       * Dynamic client resolution.
       *
       * GET /auth?client_id=...
       *
       * oidc-provider
       *      ↓
       * AdapterFactory('Client')
       *      ↓
       * OidcClientAdapter
       *      ↓
       * ClientsService
       */
      if (modelName === 'Client') {
        return new OidcClientAdapter(this.clientsService, this.config);
      }

      /**
       * Runtime OIDC models.
       *
       * Examples:
       *
       * AuthorizationCode
       * AccessToken
       * RefreshToken
       * Session
       * Grant
       * Interaction
       *
       * All persisted through OidcRepository.
       */
      return new OidcAdapter(modelName, this.oidcRepository);
    };
  }
}
