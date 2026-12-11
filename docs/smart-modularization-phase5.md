# SMART on FHIR modularization — Phase 5

## Scope

SMART application and client-level SMART configuration management now belongs to
`src/smart/` rather than the generic Clients feature.

## SMART module ownership

- `src/smart/controllers/`: SMART configuration and application admin endpoints.
- `src/smart/dto/`: SMART configuration request DTO.
- `src/smart/entities/`: SMART configuration, SMART application, launch-type,
  redirect-URI, and scope persistence entities.
- `src/smart/services/smart-application.service.ts`: SMART configuration CRUD,
  application CRUD/listing, validation, and SMART App ID lookups.
- `src/smart/constants/`: SMART scope catalogue and grant helpers.

## OIDC and Clients integration

- OIDC authorization, authentication, token, consent, and client-resolution
  paths call `SmartApplicationService` for SMART application/configuration data.
- `ClientsService` remains responsible for generic OIDC clients. Its
  `findByClientIdWithSmartConfig` method is retained as a compatibility bridge
  because oidc-provider needs the combined redirect URI allowlist.
- Legacy SMART redirect URI backfill and launch/scope hydration are retained
  in that bridge to avoid changing existing installations.
- Existing database table names and entity column definitions are unchanged.

## API compatibility

The existing admin route paths remain:
- `client-admin/smart-config`
- `client-admin/smart-config/catalogue`
- `client-admin/smart-applications`

No database migration or table rename is introduced by this refactor.
