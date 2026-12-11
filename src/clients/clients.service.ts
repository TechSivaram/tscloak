import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { randomBytes } from 'crypto';

import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Client } from './entities/client.entity';
import { ClientSmartApplication } from '../smart/entities/client-smart-application.entity';
import { InteractionMode } from './enums/interaction-mode.enum';
import { ClientRepository } from './repositories/client.repository';

export interface CreateClientInput {
  name: string;

  redirectUris: string[];

  /*
   * OIDC RP-Initiated Logout
   */
  postLogoutRedirectUris?: string[];

  allowedScopes: string[];

  grantTypes: string[];

  responseTypes: string[];

  tokenEndpointAuthMethods: string[];

  jwksUri?: string;

  interactionMode?: InteractionMode;

  interactionLoginUrl?: string;

  interactionConsentUrl?: string;

  enabled?: boolean;
}

export interface CreatedClient {
  client: Client;
  clientSecret: string | null;
}

export type UpdateClientInput = Partial<CreateClientInput>;

export interface UpdatedClient {
  client: Client;
  clientSecret: string | null;
}
export interface ClientStatusUpdate {
  enabled?: boolean;
}

@Injectable()
export class ClientsService {
  async count(): Promise<number> {
    return this.clients.count();
  }

  async findAll(): Promise<Client[]> {
    return this.clients.findAll();
  }

  async findClientForCallback(callbackPath: string): Promise<Client | null> {
    const clients = await this.findAll();
    return (
      clients.find((client) =>
        client.redirectUris.some((uri) => {
          try {
            return (
              new URL(uri).toString().replace(/\/+$/, '').toLowerCase() ===
              callbackPath.toLowerCase().replace(/\/+$/, '')
            );
          } catch {
            return false;
          }
        }),
      ) ?? null
    );
  }

  async requiredRoleForClient(
    clientId: string,
    redirectUri?: string,
  ): Promise<string | null> {
    const client = await this.findByClientId(clientId);

    if (!client) {
      return null;
    }

    const paths = client.redirectUris.map((uri) => {
      try {
        return new URL(uri).pathname;
      } catch {
        return '';
      }
    });

    if (redirectUri?.includes('/idp-admin/callback.html')) {
      return 'IDP_ADMIN';
    }

    if (redirectUri?.includes('/idp-client-admin/callback.html')) {
      return 'IDP_CLIENT_ADMIN';
    }

    return null;
  }

  private hydrateLegacySmartValues(
    config: NonNullable<Client['smartConfig']>,
  ): void {
    config.launchTypeRecords ??= [];
    config.scopeRecords ??= [];
    config.launchTypes = config.launchTypeRecords.length
      ? config.launchTypeRecords.map((item) => item.value)
      : (config.launchTypes ?? []);
    config.allowedScopes = config.scopeRecords.length
      ? config.scopeRecords.map((item) => item.value)
      : (config.allowedScopes ?? []);
    config.fhirAudience ??= config.allowedAudiences?.[0] ?? null;
  }

  /**
   * Compatibility bridge for installations that stored SMART callback URLs
   * directly on the parent configuration before SMART applications existed.
   * The dedicated SMART service owns all new configuration and app writes.
   */
  private async ensureLegacySmartApplications(
    config: NonNullable<Client['smartConfig']>,
  ): Promise<void> {
    const repository = this.dataSource.getRepository(ClientSmartApplication);
    const existingCount = await repository.count({
      where: { smartConfigId: config.id },
    });
    if (existingCount > 0) return;

    const legacyUris = (config.redirectUris ?? [])
      .map((item) => item.value)
      .filter(Boolean);
    if (!legacyUris.length) return;

    await repository.save(
      legacyUris.map((uri, index) =>
        repository.create({
          smartConfigId: config.id,
          name: `Migrated SMART app ${index + 1}`,
          redirectUris: [uri],
          launchTypes: config.launchTypes ?? [],
          allowedScopes: config.allowedScopes ?? [],
          enabled: true,
        }),
      ),
    );
  }

  async findByClientIdWithSmartConfig(
    clientId: string,
  ): Promise<Client | null> {
    const client = await this.clients.findByClientIdWithSmartConfig(clientId);
    if (client) {
      // SMART redirect URIs remain separate from generic OIDC client metadata.
      // Expose the union to oidc-provider without moving SMART administration
      // back into the generic ClientsService.
      if (client.smartConfig) {
        this.hydrateLegacySmartValues(client.smartConfig);
        await this.ensureLegacySmartApplications(client.smartConfig);
      }
      const legacySmartUris = (client.smartConfig?.redirectUris ?? [])
        .map((item) => item.value)
        .filter(Boolean);
      const apps = client.smartConfig?.enabled
        ? await this.dataSource.getRepository(ClientSmartApplication).find({
            where: { smartConfigId: client.smartConfig.id, enabled: true },
          })
        : [];
      const appUris = apps.flatMap((app) => app.redirectUris ?? []);
      client.redirectUris = this.resolveRedirectUris(client, [
        ...legacySmartUris,
        ...appUris,
      ]);
      client.postLogoutRedirectUris =
        this.resolvePostLogoutRedirectUris(client);
    }
    return client;
  }

  async findByClientId(clientId: string): Promise<Client | null> {
    const client = await this.clients.findByClientId(clientId);

    if (client) {
      client.redirectUris = this.resolveRedirectUris(client);
      client.postLogoutRedirectUris =
        this.resolvePostLogoutRedirectUris(client);
    }

    return client;
  }

  private resolveRedirectUris(
    client: Client,
    additionalRedirectUris: string[] = [],
  ): string[] {
    const registered = [
      ...(client.redirectUris ?? []),
      ...additionalRedirectUris,
    ];

    const issuer = this.config.get<string>('OIDC_ISSUER');

    if (!issuer) {
      return [...new Set(registered)];
    }

    const idpClientAdminCallback =
      `${issuer.replace(/\/+$/, '')}` + `/idp-client-admin/callback.html`;

    return [...new Set([...registered, idpClientAdminCallback])];
  }

  private resolvePostLogoutRedirectUris(client: Client): string[] {
    const registered = client.postLogoutRedirectUris ?? [];

    const issuer = this.config.get<string>('OIDC_ISSUER');

    if (!issuer) {
      return registered;
    }

    const idpClientAdminUri =
      `${issuer.replace(/\/+$/, '')}` +
      `/idp-client-admin/${encodeURIComponent(client.clientId)}`;

    return [...new Set([...registered, idpClientAdminUri])];
  }

  async save(client: Client): Promise<Client> {
    return this.clients.save(client);
  }

  async deleteByClientId(clientId: string): Promise<void> {
    await this.clients.deleteByClientId(clientId);
  }

  async updateClient(
    clientId: string,
    input: UpdateClientInput & ClientStatusUpdate,
  ): Promise<UpdatedClient> {
    const client = await this.findByClientId(clientId);

    if (!client) {
      throw new NotFoundException('Client not found');
    }

    if (input.name !== undefined) client.name = input.name;
    if (input.redirectUris !== undefined)
      client.redirectUris = input.redirectUris;
    if (input.postLogoutRedirectUris !== undefined)
      client.postLogoutRedirectUris = input.postLogoutRedirectUris;
    if (input.allowedScopes !== undefined)
      client.allowedScopes = input.allowedScopes;
    if (input.grantTypes !== undefined) client.grantTypes = input.grantTypes;
    if (input.responseTypes !== undefined)
      client.responseTypes = input.responseTypes;
    if (input.tokenEndpointAuthMethods !== undefined)
      client.tokenEndpointAuthMethods = input.tokenEndpointAuthMethods;
    if (input.jwksUri !== undefined) client.jwksUri = input.jwksUri || null;
    if (input.interactionMode !== undefined)
      client.interactionMode = input.interactionMode;
    if (input.interactionLoginUrl !== undefined)
      client.interactionLoginUrl = input.interactionLoginUrl || null;
    if (input.interactionConsentUrl !== undefined)
      client.interactionConsentUrl = input.interactionConsentUrl || null;
    if (input.enabled !== undefined) client.enabled = input.enabled;

    // A client_credentials-enabled client needs a client credential available
    // for token requests. Preserve an existing secret; generate one only when
    // the client does not already have one. Selecting a token endpoint
    // authentication method that uses a client secret has the same behavior.
    let generatedClientSecret: string | null = null;
    const requiresClientSecret =
      client.grantTypes?.includes('client_credentials') ||
      client.tokenEndpointAuthMethods?.some((method) =>
        [
          'client_secret_basic',
          'client_secret_post',
          'client_secret_jwt',
        ].includes(method),
      );

    if (requiresClientSecret && !client.clientSecret) {
      generatedClientSecret = randomBytes(48).toString('base64url');
      client.clientSecret = generatedClientSecret;
    }

    const saved = await this.save(client);

    return {
      client: saved,
      clientSecret: generatedClientSecret,
    };
  }
  constructor(
    private readonly clients: ClientRepository,
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  async createClient(input: CreateClientInput): Promise<CreatedClient> {
    const clientId = randomBytes(24).toString('hex');

    const existing = await this.clients.findByClientId(clientId);

    if (existing) {
      throw new ConflictException('Client ID collision');
    }

    let clientSecret: string | null = null;

    const requiresClientSecret =
      input.grantTypes?.includes('client_credentials') ||
      input.tokenEndpointAuthMethods?.some((method) =>
        [
          'client_secret_basic',
          'client_secret_post',
          'client_secret_jwt',
        ].includes(method),
      );

    if (requiresClientSecret) {
      clientSecret = randomBytes(48).toString('base64url');
    }

    const client = new Client();

    client.clientId = clientId;

    client.clientSecret = clientSecret;

    client.name = input.name;

    client.redirectUris = input.redirectUris;

    /*
     * OIDC RP-Initiated Logout
     */
    client.postLogoutRedirectUris = input.postLogoutRedirectUris ?? [];

    client.allowedScopes = input.allowedScopes;

    client.grantTypes = input.grantTypes;

    client.responseTypes = input.responseTypes;

    client.tokenEndpointAuthMethods = input.tokenEndpointAuthMethods;

    client.jwksUri = input.jwksUri ?? null;

    client.interactionMode = input.interactionMode ?? InteractionMode.HOSTED;

    client.interactionLoginUrl = input.interactionLoginUrl ?? null;

    client.interactionConsentUrl = input.interactionConsentUrl ?? null;

    client.enabled = input.enabled ?? true;

    const saved = await this.save(client);

    return {
      client: saved,
      clientSecret,
    };
  }
}
