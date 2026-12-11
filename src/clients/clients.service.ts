import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { randomBytes } from 'crypto';

import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { Client } from './entities/client.entity';
import { ClientSmartConfig } from './entities/client-smart-config.entity';
import { ClientSmartApplication } from './entities/client-smart-application.entity';
import {
  ClientSmartLaunchType,
  ClientSmartScope,
} from './entities/client-smart-config-value.entity';
import { ClientSmartConfigDto } from './dto/client-smart-config.dto';
import { InteractionMode } from './enums/interaction-mode.enum';
import { ClientRepository } from './repositories/client.repository';
import { isSmartScopeAllowed } from '../smart/constants/smart-scopes';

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

  async findByClientIdWithSmartConfig(
    clientId: string,
  ): Promise<Client | null> {
    const client = await this.clients.findByClientIdWithSmartConfig(clientId);
    if (client) {
      // SMART callback URLs are deliberately stored separately from the
      // generic OIDC redirect URI list. oidc-provider, however, validates
      // redirect_uri against the client's single redirect_uris metadata
      // property. Expose the union to the provider while keeping the two
      // configuration stores independent.
      if (client.smartConfig) {
        this.hydrateLegacySmartValues(client.smartConfig);
        await this.ensureLegacySmartApplications(client.smartConfig);
      }
      const apps = client.smartConfig?.enabled
        ? await this.dataSource.getRepository(ClientSmartApplication).find({
            where: { smartConfigId: client.smartConfig.id, enabled: true },
          })
        : [];
      const smartRedirectUris = apps.flatMap((app) => app.redirectUris ?? []);
      client.redirectUris = this.resolveRedirectUris(client, smartRedirectUris);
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

  async getSmartConfigForClient(
    clientId: string,
  ): Promise<ClientSmartConfig | null> {
    const client = await this.clients.findByClientIdWithSmartConfig(clientId);
    if (!client) throw new NotFoundException('Client not found');
    const config = client.smartConfig;
    if (!config) return null;
    this.hydrateLegacySmartValues(config);
    return config;
  }

  private hydrateLegacySmartValues(config: ClientSmartConfig): void {
    config.launchTypeRecords ??= [];
    config.scopeRecords ??= [];
    config.launchTypes = config.launchTypeRecords.length
      ? config.launchTypeRecords.map((x) => x.value)
      : (config.launchTypes ?? []);
    config.allowedScopes = config.scopeRecords.length
      ? config.scopeRecords.map((x) => x.value)
      : (config.allowedScopes ?? []);
    config.fhirAudience ??= config.allowedAudiences?.[0] ?? null;
  }

  async updateSmartConfigForClient(
    clientId: string,
    input: ClientSmartConfigDto,
  ): Promise<ClientSmartConfig> {
    return this.dataSource.transaction(async (manager) => {
      const clientRepository = manager.getRepository(Client);
      const configRepository = manager.getRepository(ClientSmartConfig);
      const launchRepository = manager.getRepository(ClientSmartLaunchType);
      const scopeRepository = manager.getRepository(ClientSmartScope);

      const client = await clientRepository.findOne({
        where: { clientId },
        relations: { smartConfig: true },
      });
      if (!client) throw new NotFoundException('Client not found');

      let config = client.smartConfig;
      if (!config) {
        config = configRepository.create({
          client,
          enabled: input.enabled ?? true,
          fhirAudience: null,
          launchTypes: [],
          allowedScopes: [],
          allowedAudiences: [],
        });
        config = await configRepository.save(config);
      } else if (input.enabled !== undefined) {
        config.enabled = input.enabled;
      }

      if (input.fhirAudience !== undefined) {
        config.fhirAudience = input.fhirAudience?.trim() || null;
        config.allowedAudiences = [];
      }

      // Persist each SMART collection explicitly in the same transaction.
      // This avoids ambiguous cascade/orphan handling when the user replaces
      // a collection or saves both launch modes together.
      if (input.launchTypes !== undefined) {
        await launchRepository.delete({ smartConfigId: config.id });
        const values = [...new Set(input.launchTypes)];
        if (values.length) {
          await launchRepository.save(
            values.map((value) =>
              launchRepository.create({
                value,
                smartConfig: config,
                smartConfigId: config.id,
              }),
            ),
          );
        }
        config.launchTypes = [];
      }

      if (input.allowedScopes !== undefined) {
        await scopeRepository.delete({ smartConfigId: config.id });
        const values = [
          ...new Set(input.allowedScopes.map((v) => v.trim()).filter(Boolean)),
        ];
        if (values.length) {
          await scopeRepository.save(
            values.map((value) =>
              scopeRepository.create({
                value,
                smartConfig: config,
                smartConfigId: config.id,
              }),
            ),
          );
        }
        config.allowedScopes = [];
      }

      await configRepository.save(config);
      const saved = await configRepository.findOne({
        where: { id: config.id },
        relations: {
          redirectUris: true,
          launchTypeRecords: true,
          scopeRecords: true,
        },
      });
      if (!saved)
        throw new Error(
          'SMART configuration could not be reloaded after saving',
        );
      this.hydrateLegacySmartValues(saved);
      return saved;
    });
  }

  private async ensureLegacySmartApplications(
    config: ClientSmartConfig,
  ): Promise<void> {
    const repo = this.dataSource.getRepository(ClientSmartApplication);
    const count = await repo.count({ where: { smartConfigId: config.id } });
    if (count > 0) return;
    const legacyUris = (config.redirectUris ?? [])
      .map((item) => item.value)
      .filter(Boolean);
    if (!legacyUris.length) return;
    // Backfill each old client-level callback as its own SMART application.
    // This preserves existing installations while moving future edits to app scope.
    await repo.save(
      legacyUris.map((uri, index) =>
        repo.create({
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

  async listSmartApplications(
    clientId: string,
    options: { page?: number; pageSize?: number; search?: string } = {},
  ): Promise<{
    items: ClientSmartApplication[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
  }> {
    const config = await this.getSmartConfigForClient(clientId);
    if (!config) {
      return { items: [], total: 0, page: 1, pageSize: 10, totalPages: 0 };
    }

    await this.ensureLegacySmartApplications(config);

    // Bound page size to keep the admin endpoint responsive even when a
    // client registers a large number of SMART applications.
    const pageSize = Math.min(
      100,
      Math.max(1, Math.floor(options.pageSize || 10)),
    );
    const page = Math.max(1, Math.floor(options.page || 1));
    const search = String(options.search ?? '').trim();

    const query = this.dataSource
      .getRepository(ClientSmartApplication)
      .createQueryBuilder('app')
      .where('app.smartConfigId = :smartConfigId', {
        smartConfigId: config.id,
      });

    if (search) {
      query.andWhere(
        '(LOWER(app.name) LIKE LOWER(:search) OR LOWER(app.id) LIKE LOWER(:search))',
        { search: `%${search}%` },
      );
    }

    const [initialItems, total] = await query
      .orderBy('app.createdAt', 'ASC')
      .addOrderBy('app.name', 'ASC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    const totalPages = Math.ceil(total / pageSize);
    // If records were deleted from the last page, move to the new last page
    // rather than showing an empty page with a non-zero result count.
    const actualPage = totalPages > 0 ? Math.min(page, totalPages) : 1;
    const items =
      actualPage === page
        ? initialItems
        : await query
            .skip((actualPage - 1) * pageSize)
            .take(pageSize)
            .getMany();

    return {
      items,
      total,
      page: actualPage,
      pageSize,
      totalPages,
    };
  }

  async saveSmartApplication(
    clientId: string,
    input: {
      id?: string;
      name: string;
      redirectUris: string[];
      postLogoutRedirectUris?: string[];
      launchTypes: string[];
      allowedScopes: string[];
      enabled?: boolean;
    },
  ): Promise<ClientSmartApplication> {
    const config = await this.getSmartConfigForClient(clientId);
    if (!config?.enabled)
      throw new NotFoundException(
        'Enable client SMART configuration before creating SMART applications.',
      );
    const supportedScopes = config.allowedScopes ?? [];
    const invalidScopes = input.allowedScopes.filter(
      (scope) => !isSmartScopeAllowed(scope, supportedScopes),
    );
    if (invalidScopes.length)
      throw new ConflictException(
        `Scopes are not enabled for this client: ${invalidScopes.join(' ')}`,
      );
    const supportedLaunchTypes = new Set(config.launchTypes ?? []);
    const invalidLaunchTypes = input.launchTypes.filter(
      (type) => !supportedLaunchTypes.has(type),
    );
    if (invalidLaunchTypes.length)
      throw new ConflictException(
        `Launch types are not enabled for this client: ${invalidLaunchTypes.join(', ')}`,
      );
    const repo = this.dataSource.getRepository(ClientSmartApplication);
    const app = input.id
      ? await repo.findOne({
          where: { id: input.id, smartConfigId: config.id },
        })
      : repo.create({ smartConfigId: config.id });
    if (!app)
      throw new NotFoundException(
        'SMART application not found for this client.',
      );
    app.name = input.name.trim();
    app.redirectUris = [
      ...new Set(input.redirectUris.map((v) => v.trim()).filter(Boolean)),
    ];
    app.postLogoutRedirectUris = [
      ...new Set(
        (input.postLogoutRedirectUris ?? [])
          .map((v) => v.trim())
          .filter(Boolean),
      ),
    ];
    app.launchTypes = [...new Set(input.launchTypes)];
    app.allowedScopes = [...new Set(input.allowedScopes)];
    app.enabled = input.enabled ?? true;
    return repo.save(app);
  }

  async findSmartApplication(
    clientId: string,
    appId: string,
  ): Promise<ClientSmartApplication | null> {
    const config = await this.getSmartConfigForClient(clientId);
    if (!config) return null;
    return this.dataSource.getRepository(ClientSmartApplication).findOne({
      where: { id: appId, smartConfigId: config.id, enabled: true },
    });
  }

  /**
   * Resolve a SMART application presented as OAuth client_id.
   * The redirect URI is part of the lookup so an app identifier alone
   * cannot be used to select an application outside its registered callback.
   */
  async findEnabledSmartApplicationByAppId(
    appId: string,
  ): Promise<{
    app: ClientSmartApplication;
    smartConfig: ClientSmartConfig;
    parentClient: Client;
  } | null> {
    if (!appId) return null;

    const app = await this.dataSource
      .getRepository(ClientSmartApplication)
      .createQueryBuilder('app')
      .innerJoinAndSelect('app.smartConfig', 'smartConfig')
      .innerJoinAndSelect('smartConfig.client', 'parentClient')
      .where('app.id = :appId', { appId })
      .andWhere('app.enabled = :enabled', { enabled: true })
      .andWhere('smartConfig.enabled = :smartEnabled', { smartEnabled: true })
      .getOne();

    if (!app || !app.smartConfig?.client?.enabled) return null;

    return {
      app,
      smartConfig: app.smartConfig,
      parentClient: app.smartConfig.client,
    };
  }

  async findSmartApplicationByAppIdAndRedirectUri(
    appId: string,
    redirectUri: string,
  ): Promise<{
    app: ClientSmartApplication;
    smartConfig: ClientSmartConfig;
    parentClient: Client;
  } | null> {
    if (!appId || !redirectUri) return null;

    const app = await this.dataSource
      .getRepository(ClientSmartApplication)
      .createQueryBuilder('app')
      .innerJoinAndSelect('app.smartConfig', 'smartConfig')
      .innerJoinAndSelect('smartConfig.client', 'parentClient')
      .where('app.id = :appId', { appId })
      .andWhere('app.enabled = :enabled', { enabled: true })
      .andWhere('smartConfig.enabled = :smartEnabled', { smartEnabled: true })
      .getOne();

    if (
      !app ||
      !(app.redirectUris ?? []).some((registered) => registered === redirectUri)
    ) {
      return null;
    }

    const parentClient = app.smartConfig?.client;
    if (!parentClient?.enabled) return null;

    return { app, smartConfig: app.smartConfig, parentClient };
  }

  async deleteSmartApplication(clientId: string, appId: string): Promise<void> {
    const config = await this.getSmartConfigForClient(clientId);
    if (!config) throw new NotFoundException('SMART configuration not found.');
    const result = await this.dataSource
      .getRepository(ClientSmartApplication)
      .delete({ id: appId, smartConfigId: config.id });
    if (!result.affected)
      throw new NotFoundException(
        'SMART application not found for this client.',
      );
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
