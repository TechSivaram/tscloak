# Client-owned SMART applications

A TSCloak OAuth client owns one SMART configuration. That parent configuration defines whether SMART is enabled, the supported launch modes, the FHIR audience, and the maximum set of SMART scopes available to applications.

Each child SMART application has a generated UUID (`id`, passed as `appId` during SMART authorization), a name, its own exact redirect URI allowlist, launch-mode subset, scope subset, and enabled flag. Child app scopes and launch modes are validated as subsets of the parent client configuration.

SMART authorization requests continue to use the parent TSCloak `client_id`. They additionally pass `appId` and the app's exact `redirect_uri`. The authorization middleware verifies that the app belongs to the parent client, is enabled, and owns the requested redirect URI. It then validates requested SMART scopes and launch mode against that app. Authentication, user lookup, federation and token identity remain client-scoped using the parent `client_id`; `appId` is only a configuration selector.

Example authorization parameters:

```text
client_id=<parent-tscloak-client-id>
appId=<child-smart-app-uuid>
redirect_uri=https://app.example.com/smart/callback
scope=openid launch/patient patient/Patient.r
```

Existing client-level SMART redirect URI records are lazily migrated: each legacy URI becomes a separate enabled SMART application with the legacy client's currently supported scopes and launch modes. New redirect URI management is available only in the SMART Apps administration page.


### OIDC post-logout redirect URLs

Each SMART application can configure its own `postLogoutRedirectUris` list. TSCloak advertises this app-specific list as the OIDC `post_logout_redirect_uris` metadata for that SMART App ID. The URI supplied to `/session/end` must exactly match one of the configured values. Normal OAuth clients continue using the parent client's `postLogoutRedirectUris`.
