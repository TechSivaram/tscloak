import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ClientsService } from '../../clients/clients.service';
import { Client } from '../../clients/entities/client.entity';
import { ClientSmartConfig } from '../entities/client-smart-config.entity';
import { ClientSmartApplication } from '../entities/client-smart-application.entity';
import {
  ClientSmartLaunchType,
  ClientSmartScope,
} from '../entities/client-smart-config-value.entity';
import { ClientSmartConfigDto } from '../dto/client-smart-config.dto';
import { isSmartScopeAllowed } from '../constants/smart-scopes';

@Injectable()
export class SmartApplicationService {
  constructor(
    private readonly clientsService: ClientsService,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Build the OIDC-facing client representation while keeping SMART-specific
   * redirect URI aggregation and legacy data compatibility inside this module.
   *
   * The base ClientsService remains responsible only for ordinary OIDC client
   * metadata and its standard callback/logout URI rules.
   */
  async findClientForOidc(clientId: string): Promise<Client | null> {
    const [client, clientWithSmartConfig] = await Promise.all([
      this.clientsService.findByClientId(clientId),
      this.findClientWithSmartConfig(clientId),
    ]);

    if (!client) return null;

    const config = clientWithSmartConfig?.smartConfig ?? null;
    if (!config) return client;

    this.hydrateLegacySmartValues(config);
    await this.ensureLegacySmartApplications(config);

    const legacySmartUris = (config.redirectUris ?? [])
      .map((item) => item.value)
      .filter(Boolean);

    const apps = config.enabled
      ? await this.dataSource.getRepository(ClientSmartApplication).find({
          where: { smartConfigId: config.id, enabled: true },
        })
      : [];

    const appUris = apps.flatMap((app) => app.redirectUris ?? []);

    client.smartConfig = config;
    client.redirectUris = [
      ...new Set([
        ...(client.redirectUris ?? []),
        ...legacySmartUris,
        ...appUris,
      ]),
    ];

    return client;
  }

  private async findClientWithSmartConfig(
    clientId: string,
  ): Promise<Client | null> {
    return this.dataSource.getRepository(Client).findOne({
      where: { clientId },
      relations: {
        smartConfig: {
          redirectUris: true,
          launchTypeRecords: true,
          scopeRecords: true,
        },
      },
    });
  }

  async getSmartConfigForClient(
    clientId: string,
  ): Promise<ClientSmartConfig | null> {
    const client = await this.findClientWithSmartConfig(clientId);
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

  async findEnabledSmartApplicationByAppId(appId: string): Promise<{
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
}
