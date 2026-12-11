import { SmartApplicationService } from './smart-application.service';
import { Client } from '../../clients/entities/client.entity';

describe('SmartApplicationService.findClientForOidc', () => {
  it('returns the ordinary OIDC client unchanged when SMART is not configured', async () => {
    const ordinaryClient = {
      clientId: 'ordinary-client',
      redirectUris: ['https://client.example/callback'],
      postLogoutRedirectUris: ['https://client.example/logout'],
      smartConfig: null,
    } as unknown as Client;

    const clientsService = {
      findByClientId: jest.fn().mockResolvedValue(ordinaryClient),
    };
    const clientRepository = {
      findOne: jest.fn().mockResolvedValue({ smartConfig: null }),
    };
    const dataSource = {
      getRepository: jest.fn().mockReturnValue(clientRepository),
    };

    const service = new SmartApplicationService(
      clientsService as any,
      dataSource as any,
    );

    await expect(service.findClientForOidc('ordinary-client')).resolves.toBe(
      ordinaryClient,
    );
    expect(ordinaryClient.redirectUris).toEqual([
      'https://client.example/callback',
    ]);
  });

  it('adds legacy and enabled SMART application callbacks without losing OIDC callbacks', async () => {
    const smartConfig = {
      id: 'smart-config-1',
      enabled: true,
      redirectUris: [{ value: 'https://legacy.example/callback' }],
      launchTypeRecords: [],
      scopeRecords: [],
      launchTypes: ['launch-ehr'],
      allowedScopes: ['user/*.*'],
      fhirAudience: 'https://fhir.example',
    };
    const clientWithSmartConfig = { smartConfig } as unknown as Client;
    const ordinaryClient = {
      clientId: 'parent-client',
      redirectUris: ['https://oidc.example/callback'],
      postLogoutRedirectUris: ['https://oidc.example/logout'],
      smartConfig: null,
    } as unknown as Client;

    const clientsService = {
      findByClientId: jest.fn().mockResolvedValue(ordinaryClient),
    };
    const clientRepository = {
      findOne: jest.fn().mockResolvedValue(clientWithSmartConfig),
    };
    const smartApplicationRepository = {
      count: jest.fn().mockResolvedValue(1),
      find: jest
        .fn()
        .mockResolvedValue([
          { redirectUris: ['https://smart.example/callback'] },
        ]),
    };
    const dataSource = {
      getRepository: jest.fn((entity: unknown) =>
        entity === Client ? clientRepository : smartApplicationRepository,
      ),
    };

    const service = new SmartApplicationService(
      clientsService as any,
      dataSource as any,
    );

    const result = await service.findClientForOidc('parent-client');

    expect(result).toBe(ordinaryClient);
    expect(result?.smartConfig).toBe(smartConfig);
    expect(result?.redirectUris).toEqual([
      'https://oidc.example/callback',
      'https://legacy.example/callback',
      'https://smart.example/callback',
    ]);
    expect(smartApplicationRepository.count).toHaveBeenCalledWith({
      where: { smartConfigId: 'smart-config-1' },
    });
    expect(smartApplicationRepository.find).toHaveBeenCalledWith({
      where: { smartConfigId: 'smart-config-1', enabled: true },
    });
  });
});
