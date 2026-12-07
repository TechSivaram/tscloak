import {
  Body,
  Controller,
  Get,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { Roles } from 'src/security/decorators/roles.decorator';
import { OidcAuthGuard } from 'src/security/guards/oidc-auth.guard';
import { RolesGuard } from 'src/security/guards/roles.guard';
import type { AuthenticatedRequest } from 'src/security/types/authenticated-request';

import { ClientsService } from './clients.service';
import { ClientSmartConfigDto } from './dto/client-smart-config.dto';
import { ClientSmartConfig } from './entities/client-smart-config.entity';
import { SMART_SUPPORTED_SCOPES } from './smart-scopes';

@ApiTags('Client Admin SMART Configuration')
@Controller('client-admin/smart-config')
@UseGuards(OidcAuthGuard, RolesGuard)
export class ClientAdminSmartConfigController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get('catalogue')
  @Roles('IDP_CLIENT_ADMIN')
  @ApiOperation({ summary: 'Get TSCloak-supported SMART scopes' })
  getScopeCatalogue() {
    return { scopes: SMART_SUPPORTED_SCOPES };
  }

  @Get()
  @Roles('IDP_CLIENT_ADMIN')
  @ApiOperation({
    summary: 'Get SMART configuration for the authenticated client',
  })
  @ApiResponse({
    status: 200,
    description: 'SMART configuration returned; an explicit unconfigured object is returned when no configuration exists.',
  })
  @ApiResponse({
    status: 403,
    description: 'Caller is not a client administrator.',
  })
  async get(@Req() request: AuthenticatedRequest) {
    const config = await this.clientsService.getSmartConfigForClient(
      request.user.clientId,
    );
    // Always return JSON. Nest/Express can serialize a null handler result as an
    // empty 200 response, which causes response.json() to fail in the admin UI.
    return config ? this.toResponse(config) : this.emptyResponse();
  }

  @Patch()
  @Roles('IDP_CLIENT_ADMIN')
  @ApiOperation({
    summary: 'Create or update SMART configuration for the authenticated client',
  })
  @ApiResponse({ status: 200, description: 'SMART configuration saved.' })
  @ApiResponse({
    status: 403,
    description: 'Caller is not a client administrator.',
  })
  async update(
    @Req() request: AuthenticatedRequest,
    @Body() dto: ClientSmartConfigDto,
  ) {
    const config = await this.clientsService.updateSmartConfigForClient(
      request.user.clientId,
      dto,
    );
    return this.toResponse(config);
  }

  private emptyResponse() {
    return {
      configured: false,
      enabled: false,
      redirectUris: [],
      launchTypes: [],
      allowedScopes: [],
      fhirAudience: null,
      createdAt: null,
      updatedAt: null,
    };
  }

  private toResponse(config: ClientSmartConfig) {
    return {
      configured: true,
      enabled: config.enabled,
      redirectUris: (config.redirectUris ?? []).map((item) => item.value),
      launchTypes: config.launchTypes ?? [],
      allowedScopes: config.allowedScopes ?? [],
      fhirAudience: config.fhirAudience ?? null,
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };
  }
}
