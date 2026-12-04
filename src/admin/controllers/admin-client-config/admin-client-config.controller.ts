import {
  Controller,
  Get,
  NotFoundException,
  Query,
  Req,
} from '@nestjs/common';

import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';

import type { Request } from 'express';
import { ClientsService } from '../../../clients/clients.service';

@Controller('admin/config')
@ApiTags('Portal Configuration')
export class AdminClientConfigController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get('oidc')
  @ApiOperation({
    summary: 'Resolve portal OIDC client configuration',
  })
  @ApiQuery({
    name: 'portal',
    enum: ['admin', 'client-admin'],
    required: false,
  })
  @ApiQuery({
    name: 'clientId',
    required: false,
    description:
      'Resolve this specific client instead of searching by callback URL.',
  })
  @ApiResponse({
    status: 200,
    description: 'Public OIDC client configuration returned.',
  })
  @ApiResponse({
    status: 404,
    description: 'Unknown portal or no enabled client.',
  })
  async getOidcClient(
    @Req() req: Request,
    @Query('portal') portal: string = 'admin',
    @Query('clientId') clientId?: string,
  ): Promise<{
    clientId: string;
    redirectUri: string;
    postLogoutRedirectUri?: string;
    issuer: string;
  }> {
    /*
     * The Referer is only a preference, never a source of a new redirect URI.
     * It is accepted only when its origin already appears in this client's
     * registered redirect URI list. Otherwise use the API's own public origin.
     *
     * main.ts enables Express trust proxy, so protocol reflects the HTTPS
     * scheme forwarded by Render.
     */
    const apiOrigin = `${req.protocol}://${req.get('host')}`;
    const refererOrigin = this.getRefererOrigin(req.get('referer'));
    const preferredOrigin = refererOrigin ?? apiOrigin;

    const callbackPath =
      portal === 'idp-client-admin'
        ? '/idp-client-admin/callback.html'
        : portal === 'idp-admin'
          ? '/idp-admin/callback.html'
          : null;

    const client = clientId
      ? await this.clientsService.findByClientId(clientId)
      : callbackPath
        ? await this.clientsService.findClientForCallback(
            `${preferredOrigin}${callbackPath}`,
          )
        : null;

    if (!client || !client.enabled) {
      throw new NotFoundException(
        'No enabled client is registered for this redirect URI or clientId',
      );
    }

    const effectiveOrigin = this.findRegisteredOrigin(
      client.redirectUris ?? [],
      preferredOrigin,
      apiOrigin,
    );

    if (!effectiveOrigin || !callbackPath) {
      throw new NotFoundException(
        'No registered callback URI exists for the Referer domain or the API domain',
      );
    }

    const redirectUri = this.findUriForOriginAndPath(
      client.redirectUris ?? [],
      effectiveOrigin,
      callbackPath,
    );

    if (!redirectUri) {
      throw new NotFoundException(
        'No registered callback URI exists for the selected domain',
      );
    }

    const postLogoutPath =
      portal === 'idp-client-admin'
        ? `/idp-client-admin/${client.clientId}`
        : portal === 'idp-admin'
          ? '/idp-admin'
          : null;

    const postLogoutRedirectUri = postLogoutPath
      ? this.resolvePostLogoutRedirectUri(
          client.postLogoutRedirectUris ?? [],
          preferredOrigin,
          apiOrigin,
          postLogoutPath,
        )
      : undefined;

    return {
      clientId: client.clientId,
      redirectUri,
      postLogoutRedirectUri,
      issuer: process.env.OIDC_ISSUER ?? apiOrigin,
    };
  }

  private getRefererOrigin(referer?: string): string | null {
    if (!referer) {
      return null;
    }

    try {
      const url = new URL(referer);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        return null;
      }
      return url.origin;
    } catch {
      return null;
    }
  }

  /*
   * Return the preferred origin only if it is present in the registered
   * callback list. Otherwise use the API origin, also only if registered.
   */
  private findRegisteredOrigin(
    redirectUris: string[],
    preferredOrigin: string,
    apiOrigin: string,
  ): string | null {
    const hasOrigin = (origin: string) =>
      redirectUris.some((uri) => {
        try {
          return new URL(uri).origin === origin;
        } catch {
          return false;
        }
      });

    if (hasOrigin(preferredOrigin)) {
      return preferredOrigin;
    }

    return hasOrigin(apiOrigin) ? apiOrigin : null;
  }

  private findUriForOriginAndPath(
    uris: string[],
    origin: string,
    path: string,
  ): string | undefined {
    return uris.find((uri) => {
      try {
        const parsed = new URL(uri);
        return (
          parsed.origin === origin &&
          this.normalizePath(parsed.pathname) === this.normalizePath(path)
        );
      } catch {
        return false;
      }
    });
  }

  private normalizePath(path: string): string {
    return path.replace(/\/+$/, '').toLowerCase() || '/';
  }

  private resolvePostLogoutRedirectUri(
    postLogoutRedirectUris: string[],
    preferredOrigin: string,
    apiOrigin: string,
    path: string,
  ): string | undefined {
    return (
      this.findUriForOriginAndPath(
        postLogoutRedirectUris,
        preferredOrigin,
        path,
      ) ??
      this.findUriForOriginAndPath(postLogoutRedirectUris, apiOrigin, path)
    );
  }
}
