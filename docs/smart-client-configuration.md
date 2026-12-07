# SMART on FHIR client configuration

TSCloak stores optional SMART settings separately from the core OIDC client.
SMART configuration is managed by the owning client administrator. This
refactor is deliberately limited to SMART-specific settings; generic OIDC
redirect URIs, post-logout redirect URIs, scopes, grant types and response types
remain unchanged.

## Persistence

`client_smart_configs` is a one-to-one extension of `clients`, joined through
`clients.clientId`. Its scalar settings are:

- `enabled`: disables SMART without deleting its configuration.
- `fhirAudience`: the primary FHIR resource-server audience for this EMR
  deployment.

SMART values that can have multiple entries are stored one value per row:

- `client_smart_redirect_uris`: SMART application callback URLs.
- `client_smart_launch_types`: `launch-ehr` and/or `launch-standalone`.
- `client_smart_scopes`: SMART scope allowlist.

Each child table has a foreign key to `client_smart_configs` and a unique
constraint on `(smartConfigId, value)`. Deleting the SMART config or owning
Client cascades to its child records. The API continues to expose arrays for
redirect URIs, launch types and scopes, so clients do not need to understand the
relational storage layout.

The former JSON columns (`launchTypes`, `allowedScopes`, `allowedAudiences`)
are retained temporarily for backwards-compatible reads and data migration.
Legacy audience arrays are interpreted using their first value as the primary
FHIR audience. Saving the corresponding normalized field writes the new
relational/scalar representation. These legacy columns can be removed in a
later migration after deployed databases have been verified.

The current TypeORM configuration uses `synchronize: true`, so new tables and
relations are created automatically when the application starts. Back up the
SQLite database before deploying schema changes.

## Client administrator API

These endpoints require an authenticated `IDP_CLIENT_ADMIN` role. The target
client is derived from the authenticated identity.

- `GET /api/client-admin/smart-config` returns the current configuration, or
  `null` when SMART has not yet been configured.
- `PATCH /api/client-admin/smart-config` creates or partially updates it.

Example request:

```json
{
  "enabled": true,
  "redirectUris": ["https://smart.example.com/callback"],
  "launchTypes": ["launch-ehr", "launch-standalone"],
  "allowedScopes": ["launch/patient", "openid", "fhirUser"],
  "fhirAudience": "https://hospa-fhir.example.com"
}
```

Omitting a property preserves its existing value. Sending an empty array clears
the corresponding collection. Set `enabled` to `false` to disable SMART while
retaining its configuration.

The SMART scope allowlist is configuration only at this stage; authorization
request enforcement, SMART discovery, launch-context handling, PKCE policy and
FHIR token claims remain separate protocol-integration work.

## Global SMART scope catalogue

TSCloak exposes a provider-wide SMART scope catalogue in
`src/clients/smart-scopes.ts`. This catalogue describes scopes understood by
TSCloak; it does not grant them to every Client. Each Client Administrator
selects a subset in the SMART Configuration page. The API validates selections
against the catalogue, and the OIDC client adapter exposes only that Client's
selected SMART scopes to the provider. FHIR resource-server scope metadata is
also derived from that Client's current SMART configuration.

The catalogue is intentionally static and does not require a database scan of
all Clients. Client-specific selections are read by client ID.
