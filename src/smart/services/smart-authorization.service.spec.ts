import { SmartAuthorizationService } from './smart-authorization.service';
import { SmartApplicationService } from './smart-application.service';

describe('SmartAuthorizationService', () => {
  let service: SmartAuthorizationService;
  let smartApplicationService: jest.Mocked<
    Pick<
      SmartApplicationService,
      'findClientForOidc' | 'findSmartApplicationByAppIdAndRedirectUri'
    >
  >;

  const fhirAudience = 'https://fhir.example.test';
  const redirectUri = 'https://app.example.test/callback';

  beforeEach(() => {
    smartApplicationService = {
      findClientForOidc: jest.fn().mockResolvedValue(null),
      findSmartApplicationByAppIdAndRedirectUri: jest.fn().mockResolvedValue({
        parentClient: { enabled: true },
        smartConfig: { enabled: true, fhirAudience },
        app: {
          enabled: true,
          allowedScopes: ['patient/*.read'],
          launchTypes: ['launch-standalone'],
        },
      } as any),
    };

    service = new SmartAuthorizationService(
      smartApplicationService as unknown as SmartApplicationService,
    );
  });

  function createPostContext(body: Record<string, unknown>) {
    return {
      method: 'POST',
      path: '/auth',
      query: {},
      request: { body },
      status: 200,
      type: undefined as string | undefined,
      body: undefined as unknown,
    };
  }

  it('validates SMART parameters supplied in an authorization POST body', async () => {
    const ctx = createPostContext({
      client_id: 'smart-app-id',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid launch/patient patient/*.read',
      aud: fhirAudience,
    });
    const next = jest.fn().mockResolvedValue(undefined);

    await service.handleAuthorizationRequest(ctx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(ctx.request.body).toHaveProperty('resource', fhirAudience);
    expect(
      smartApplicationService.findSmartApplicationByAppIdAndRedirectUri,
    ).toHaveBeenCalledWith('smart-app-id', redirectUri);
  });

  it('rejects a SMART POST whose audience does not match the configured FHIR audience', async () => {
    const ctx = createPostContext({
      client_id: 'smart-app-id',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid launch/patient patient/*.read',
      aud: 'https://other-fhir.example.test',
    });
    const next = jest.fn().mockResolvedValue(undefined);

    await service.handleAuthorizationRequest(ctx, next);

    expect(next).not.toHaveBeenCalled();
    expect(ctx.status).toBe(400);
    expect(ctx.body).toMatchObject({ error: 'invalid_request' });
  });

  it('continues to ignore ordinary non-SMART POST authorization requests', async () => {
    const ctx = createPostContext({
      client_id: 'ordinary-oidc-client',
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid profile',
    });
    const next = jest.fn().mockResolvedValue(undefined);

    await service.handleAuthorizationRequest(ctx, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(
      smartApplicationService.findClientForOidc,
    ).not.toHaveBeenCalled();
  });
});
