import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  ArrayUnique,
} from 'class-validator';
import { Roles } from 'src/security/decorators/roles.decorator';
import { OidcAuthGuard } from 'src/security/guards/oidc-auth.guard';
import { RolesGuard } from 'src/security/guards/roles.guard';
import type { AuthenticatedRequest } from 'src/security/types/authenticated-request';
import { SmartApplicationService } from '../services/smart-application.service';

class SmartApplicationDto {
  @IsOptional() @IsString() id?: string;
  @IsString() name: string;
  @IsArray() @ArrayUnique() @IsString({ each: true }) redirectUris: string[];
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  postLogoutRedirectUris?: string[];
  @IsArray() @ArrayUnique() @IsString({ each: true }) launchTypes: string[];
  @IsArray() @ArrayUnique() @IsString({ each: true }) allowedScopes: string[];
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@ApiTags('Client Admin SMART Applications')
@Controller('client-admin/smart-applications')
@UseGuards(OidcAuthGuard, RolesGuard)
export class ClientAdminSmartApplicationsController {
  constructor(private readonly clients: SmartApplicationService) {}

  @Get()
  @Roles('IDP_CLIENT_ADMIN')
  list(
    @Req() req: AuthenticatedRequest,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('search') search?: string,
  ) {
    return this.clients.listSmartApplications(req.user.clientId, {
      page: Number(page) || 1,
      pageSize: Number(pageSize) || 10,
      search: search ?? '',
    });
  }

  @Post()
  @Roles('IDP_CLIENT_ADMIN')
  save(@Req() req: AuthenticatedRequest, @Body() body: SmartApplicationDto) {
    return this.clients.saveSmartApplication(req.user.clientId, body);
  }

  @Delete(':id')
  @Roles('IDP_CLIENT_ADMIN')
  async remove(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    await this.clients.deleteSmartApplication(req.user.clientId, id);
    return { deleted: true };
  }
}
