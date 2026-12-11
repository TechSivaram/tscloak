# SMART POST authorization and OIDC cookies

TSCloak enables the OIDC authorization endpoint's form-encoded POST method by default. Configure cookie behavior per deployment environment.

## Local HTTP development

Use the same hostname (`localhost`) for TSCloak and the FHIR server, even if their ports differ. `localhost` on different ports is same-site for cookie SameSite evaluation.

```env
OIDC_POST_AUTHORIZATION=true
OIDC_COOKIE_SAME_SITE=lax
OIDC_COOKIE_SECURE=false
```

## Production HTTPS

For deployments where the SMART client/FHIR server and TSCloak are cross-site, use:

```env
OIDC_POST_AUTHORIZATION=true
OIDC_COOKIE_SAME_SITE=none
OIDC_COOKIE_SECURE=true
```

`SameSite=None` requires `Secure`; TSCloak rejects this invalid combination during startup. Production must be served over HTTPS when secure cookies are enabled.

## Defaults

If not specified, POST authorization is enabled. Cookie defaults are `Lax` and non-Secure outside `NODE_ENV=production`, and `None` and Secure when `NODE_ENV=production`.

`OIDC_POST_AUTHORIZATION=false` can disable POST authorization, but SMART App Launch conformance requires authorization servers to support both GET and POST. Do not disable it in a SMART production deployment.
