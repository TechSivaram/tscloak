/**
 * SMART on FHIR scopes understood by TSCloak.
 * This is the provider-wide catalogue; it does not grant any scope to a Client.
 * Client grants are selected independently in ClientSmartConfig.
 */
export const SMART_SUPPORTED_SCOPES = [
  'launch',
  'launch/patient',
  'launch/encounter',
  'patient/*.read',
  'patient/*.write',
  'patient/*.rs',
  'patient/*.cruds',
  'user/*.read',
  'user/*.write',
  'user/*.rs',
  'user/*.cruds',
  'system/*.read',
  'system/*.write',
  'system/*.rs',
  'system/*.cruds',
  'openid',
  'fhirUser',
  'offline_access',
] as const;

export type SmartSupportedScope = (typeof SMART_SUPPORTED_SCOPES)[number];
