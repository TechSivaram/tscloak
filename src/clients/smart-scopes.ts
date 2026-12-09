/**
 * SMART on FHIR scopes understood by TSCloak.
 * This is the provider-wide vocabulary; it does not itself grant scopes to a Client.
 * Client grants are evaluated separately against ClientSmartConfig.
 */
const SMART_SCOPE_PATTERNS = [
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

const FHIR_R4_RESOURCE_TYPES = [
  'Account', 'ActivityDefinition', 'AdverseEvent', 'AllergyIntolerance', 'Appointment', 'AppointmentResponse', 'AuditEvent', 'Basic', 'Binary', 'BiologicallyDerivedProduct', 'BodyStructure', 'Bundle', 'CapabilityStatement', 'CarePlan', 'CareTeam', 'CatalogEntry', 'ChargeItem', 'ChargeItemDefinition', 'Claim', 'ClaimResponse', 'ClinicalImpression', 'CodeSystem', 'Communication', 'CommunicationRequest', 'CompartmentDefinition', 'Composition', 'ConceptMap', 'Condition', 'Consent', 'Contract', 'Coverage', 'CoverageEligibilityRequest', 'CoverageEligibilityResponse', 'DetectedIssue', 'Device', 'DeviceDefinition', 'DeviceMetric', 'DeviceRequest', 'DeviceUseStatement', 'DiagnosticReport', 'DocumentManifest', 'DocumentReference', 'EffectEvidenceSynthesis', 'Encounter', 'Endpoint', 'EnrollmentRequest', 'EnrollmentResponse', 'EpisodeOfCare', 'EventDefinition', 'Evidence', 'EvidenceVariable', 'ExampleScenario', 'ExplanationOfBenefit', 'FamilyMemberHistory', 'Flag', 'Goal', 'GraphDefinition', 'Group', 'GuidanceResponse', 'HealthcareService', 'ImagingStudy', 'Immunization', 'ImmunizationEvaluation', 'ImmunizationRecommendation', 'ImplementationGuide', 'InsurancePlan', 'Invoice', 'Library', 'Linkage', 'List', 'Location', 'Measure', 'MeasureReport', 'Media', 'Medication', 'MedicationAdministration', 'MedicationDispense', 'MedicationKnowledge', 'MedicationRequest', 'MedicationStatement', 'MedicinalProduct', 'MedicinalProductAuthorization', 'MedicinalProductContraindication', 'MedicinalProductIndication', 'MedicinalProductIngredient', 'MedicinalProductInteraction', 'MedicinalProductManufactured', 'MedicinalProductPackaged', 'MedicinalProductPharmaceutical', 'MedicinalProductUndesirableEffect', 'MessageDefinition', 'MessageHeader', 'MolecularSequence', 'NamingSystem', 'NutritionOrder', 'Observation', 'ObservationDefinition', 'OperationDefinition', 'OperationOutcome', 'Organization', 'OrganizationAffiliation', 'Parameters', 'Patient', 'PaymentNotice', 'PaymentReconciliation', 'Person', 'PlanDefinition', 'Practitioner', 'PractitionerRole', 'Procedure', 'Provenance', 'Questionnaire', 'QuestionnaireResponse', 'RelatedPerson', 'RequestGroup', 'ResearchDefinition', 'ResearchElementDefinition', 'ResearchStudy', 'ResearchSubject', 'RiskAssessment', 'RiskEvidenceSynthesis', 'Schedule', 'SearchParameter', 'ServiceRequest', 'Slot', 'Specimen', 'SpecimenDefinition', 'StructureDefinition', 'StructureMap', 'Subscription', 'Substance', 'SubstanceNucleicAcid', 'SubstancePolymer', 'SubstanceProtein', 'SubstanceReferenceInformation', 'SubstanceSourceMaterial', 'SubstanceSpecification', 'SupplyDelivery', 'SupplyRequest', 'Task', 'TerminologyCapabilities', 'TestReport', 'TestScript', 'ValueSet', 'VisionPrescription', 'Account', 'ActivityDefinition', 'AdverseEvent', 'AllergyIntolerance', 'Appointment', 'AppointmentResponse', 'AuditEvent', 'Basic', 'Binary', 'BiologicallyDerivedProduct', 'BodyStructure', 'Bundle', 'CapabilityStatement', 'CarePlan', 'CareTeam', 'CatalogEntry', 'ChargeItem', 'ChargeItemDefinition', 'Claim', 'ClaimResponse', 'ClinicalImpression', 'CodeSystem', 'Communication', 'CommunicationRequest', 'CompartmentDefinition', 'Composition', 'ConceptMap', 'Condition', 'Consent', 'Contract', 'Coverage', 'CoverageEligibilityRequest', 'CoverageEligibilityResponse', 'DetectedIssue', 'Device', 'DeviceDefinition', 'DeviceMetric', 'DeviceRequest', 'DeviceUseStatement', 'DiagnosticReport', 'DocumentManifest', 'DocumentReference', 'EffectEvidenceSynthesis', 'Encounter', 'Endpoint', 'EnrollmentRequest', 'EnrollmentResponse', 'EpisodeOfCare', 'EventDefinition', 'Evidence', 'EvidenceVariable', 'ExampleScenario', 'ExplanationOfBenefit', 'FamilyMemberHistory', 'Flag', 'Goal', 'GraphDefinition', 'Group', 'GuidanceResponse', 'HealthcareService', 'ImagingStudy', 'Immunization', 'ImmunizationEvaluation', 'ImmunizationRecommendation', 'ImplementationGuide', 'InsurancePlan', 'Invoice', 'Library', 'Linkage', 'List', 'Location', 'Measure', 'MeasureReport', 'Media', 'Medication', 'MedicationAdministration', 'MedicationDispense', 'MedicationKnowledge', 'MedicationRequest', 'MedicationStatement', 'MedicinalProduct', 'MedicinalProductAuthorization', 'MedicinalProductContraindication', 'MedicinalProductIndication', 'MedicinalProductIngredient', 'MedicinalProductInteraction', 'MedicinalProductManufactured', 'MedicinalProductPackaged', 'MedicinalProductPharmaceutical', 'MedicinalProductUndesirableEffect', 'MessageDefinition', 'MessageHeader', 'MolecularSequence', 'NamingSystem', 'NutritionOrder', 'Observation', 'ObservationDefinition', 'OperationDefinition', 'OperationOutcome', 'Organization', 'OrganizationAffiliation', 'Parameters', 'Patient', 'PaymentNotice', 'PaymentReconciliation', 'Person', 'PlanDefinition', 'Practitioner', 'PractitionerRole', 'Procedure', 'Provenance', 'Questionnaire', 'QuestionnaireResponse', 'RelatedPerson', 'RequestGroup', 'ResearchDefinition', 'ResearchElementDefinition', 'ResearchStudy', 'ResearchSubject', 'RiskAssessment', 'RiskEvidenceSynthesis', 'Schedule', 'SearchParameter', 'ServiceRequest', 'Slot', 'Specimen', 'SpecimenDefinition', 'StructureDefinition', 'StructureMap', 'Subscription', 'Substance', 'SubstanceNucleicAcid', 'SubstancePolymer', 'SubstanceProtein', 'SubstanceReferenceInformation', 'SubstanceSourceMaterial', 'SubstanceSpecification', 'SupplyDelivery', 'SupplyRequest', 'Task', 'TerminologyCapabilities', 'TestReport', 'TestScript', 'ValueSet', 'VisionPrescription',
] as const;
const SMART_CONTEXTS = ['patient', 'user', 'system'] as const;
const SMART_PERMISSIONS = ['read', 'write', 'rs', 'cruds'] as const;

/** Concrete resource scopes accepted by oidc-provider's exact scope validator. */
export const SMART_CONCRETE_RESOURCE_SCOPES = SMART_CONTEXTS.flatMap((context) =>
  [...new Set(FHIR_R4_RESOURCE_TYPES)].flatMap((resourceType) =>
    SMART_PERMISSIONS.map((permission) => `${context}/${resourceType}.${permission}`),
  ),
);

/** Provider-wide scope vocabulary: wildcard SMART patterns plus concrete R4 scopes. */
export const SMART_SUPPORTED_SCOPES = [
  ...SMART_SCOPE_PATTERNS,
  ...SMART_CONCRETE_RESOURCE_SCOPES,
] as const;

export type SmartSupportedScope = (typeof SMART_SUPPORTED_SCOPES)[number];

/** Expand a configured wildcard grant into the concrete resource scopes it permits. */
export function expandSmartScopeGrants(scopes: readonly string[] = []): string[] {
  const expanded = new Set<string>();
  for (const scope of scopes) {
    expanded.add(scope);
    const match = /^(patient|user|system)\/\*\.(read|write|rs|cruds)$/.exec(scope);
    if (!match) continue;
    const [, context, permission] = match;
    for (const resourceType of FHIR_R4_RESOURCE_TYPES) {
      expanded.add(`${context}/${resourceType}.${permission}`);
    }
  }
  return [...expanded];
}

/** True when a scope is a supported SMART scope (including concrete FHIR R4 scopes). */
export function isSmartScope(scope: string): boolean {
  return (SMART_SUPPORTED_SCOPES as readonly string[]).includes(scope);
}

/** Match an exact requested scope against exact or wildcard client grants. */
export function isSmartScopeAllowed(requestedScope: string, configuredGrants: readonly string[] = []): boolean {
  if (configuredGrants.includes(requestedScope)) return true;
  const match = /^(patient|user|system)\/([^/]+)\.(read|write|rs|cruds)$/.exec(requestedScope);
  if (!match || match[2] === '*') return false;
  const [, context, , permission] = match;
  return configuredGrants.includes(`${context}/*.${permission}`);
}
