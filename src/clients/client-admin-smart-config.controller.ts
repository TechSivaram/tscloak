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

@ApiTags('Client Admin SMART Configuration')
@Controller('client-admin/smart-config')
@UseGuards(OidcAuthGuard, RolesGuard)
export class ClientAdminSmartConfigController {
  constructor(private readonly clientsService: ClientsService) {}

  @Get()
  @Roles('IDP_CLIENT_ADMIN')
  @ApiOperation({
    summary: 'Get SMART configuration for the authenticated client',
  })
  @ApiResponse({
    status: 200,
    description: 'SMART configuration returned, or null when not configured.',
  })
  @ApiResponse({
    status: 403,
    description: 'Caller is not a client administrator.',
  })
  async get(@Req() request: AuthenticatedRequest) {
    const config = await this.clientsService.getSmartConfigForClient(
      request.user.clientId,
    );
    return config ? this.toResponse(config) : null;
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

  private toResponse(config: ClientSmartConfig) {
    return {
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
