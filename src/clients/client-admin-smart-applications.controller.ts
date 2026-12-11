/**
 * SMART application administration was moved to SmartModule.
 *
 * The active controller is now:
 *   src/smart/controllers/client-admin-smart-applications.controller.ts
 *
 * This compatibility tombstone intentionally exports no controller. It also
 * overwrites this legacy path when the updated source is extracted over an
 * existing checkout, preventing stale ClientsService method references from
 * being compiled.
 */
export {};
