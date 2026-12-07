import { ApiPropertyOptional } from '@nestjs/swagger';
import { SMART_SUPPORTED_SCOPES } from '../smart-scopes';
import { IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUrl, ArrayUnique } from 'class-validator';

export class ClientSmartConfigDto {
  @ApiPropertyOptional({ example: true, description: 'Enable or disable SMART while retaining its configuration.' })
  @IsOptional() @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ example: ['https://smart.example.com/callback'], type: [String], description: 'SMART application OAuth redirect URIs. Each URI is stored separately.' })
  @IsOptional() @IsArray() @ArrayUnique() @IsString({ each: true })
  redirectUris?: string[];

  @ApiPropertyOptional({ example: ['launch-standalone', 'launch-ehr'], enum: ['launch-ehr', 'launch-standalone'], isArray: true })
  @IsOptional() @IsArray() @ArrayUnique() @IsIn(['launch-ehr', 'launch-standalone'], { each: true })
  launchTypes?: string[];

  @ApiPropertyOptional({ example: ['launch', 'launch/patient', 'patient/*.rs', 'openid', 'fhirUser', 'offline_access'], type: [String], description: 'Select only scopes from TSCloak’s global SMART scope catalogue.' })
  @IsOptional() @IsArray() @ArrayUnique() @IsString({ each: true }) @IsIn([...SMART_SUPPORTED_SCOPES], { each: true })
  allowedScopes?: string[];

  @ApiPropertyOptional({ example: 'https://hospa-fhir.example.com', description: 'Primary FHIR resource-server audience for this EMR deployment.' })
  @IsOptional() @IsString()
  fhirAudience?: string | null;
}
