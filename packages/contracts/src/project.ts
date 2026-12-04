import { z } from 'zod';
import { DisplayName, HttpUrl, Id, Timestamp } from './common.js';

export const ProjectType = z.enum([
  'website',
  'web_app',
  'ecommerce',
  'api',
  'mobile',
  'repository',
]);
export type ProjectType = z.infer<typeof ProjectType>;

/** Platform knowledge layered on the web engine (ADR-006). Not an engine. */
export const PlatformProfile = z.enum([
  'generic',
  'shopify',
  'wordpress',
  'wix',
  'react',
  'nextjs',
  'angular',
  'vue',
]);
export type PlatformProfile = z.infer<typeof PlatformProfile>;

export const Project = z.object({
  id: Id,
  name: DisplayName,
  description: z.string().max(2000).optional(),
  projectType: ProjectType,
  platformProfile: PlatformProfile,
  createdAt: Timestamp,
  updatedAt: Timestamp,
  archivedAt: Timestamp.optional(),
});
export type Project = z.infer<typeof Project>;

export const EnvironmentKind = z.enum(['development', 'staging', 'production', 'custom']);
export type EnvironmentKind = z.infer<typeof EnvironmentKind>;

export const Environment = z.object({
  id: Id,
  projectId: Id,
  name: DisplayName,
  kind: EnvironmentKind,
  baseUrl: HttpUrl,
  /** Drives stricter safety defaults. True for kind "production"; may also be set for custom kinds. */
  isProduction: z.boolean(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Environment = z.infer<typeof Environment>;

/** An origin such as `https://shop.example.com` (scheme + host + optional port, no path). */
export const Origin = z
  .string()
  .regex(/^https?:\/\/[^/\s?#]+$/, 'must be an origin like https://example.com');

/** What the agent may touch in an environment, and the user's authorization attestation. */
export const TargetScope = z.object({
  environmentId: Id,
  allowedOrigins: z.array(Origin).min(1),
  /** Path prefixes that must never be visited, e.g. `/admin`, `/account/delete`. */
  excludedPaths: z.array(z.string().startsWith('/')).default([]),
  authorizationAttested: z.boolean(),
  attestedAt: Timestamp.optional(),
  allowStateChanging: z.boolean(),
  allowSensitive: z.boolean(),
  allowDestructive: z.boolean(),
});
export type TargetScope = z.infer<typeof TargetScope>;

export const EnvironmentCreateInput = z.object({
  name: DisplayName,
  kind: EnvironmentKind,
  baseUrl: HttpUrl,
});
export type EnvironmentCreateInput = z.infer<typeof EnvironmentCreateInput>;

export const ProjectCreateInput = z.object({
  name: DisplayName,
  description: z.string().max(2000).optional(),
  projectType: ProjectType.default('website'),
  platformProfile: PlatformProfile.default('generic'),
  environment: EnvironmentCreateInput,
});
export type ProjectCreateInput = z.infer<typeof ProjectCreateInput>;

export const ScopeAttestationInput = z.object({
  environmentId: Id,
  allowedOrigins: z.array(Origin).min(1),
  excludedPaths: z.array(z.string().startsWith('/')).default([]),
  /** The user must explicitly confirm they own or are authorized to test the target. */
  confirmAuthorized: z.literal(true),
});
export type ScopeAttestationInput = z.infer<typeof ScopeAttestationInput>;

/** The safety switches of an environment (AI_AGENT_ARCHITECTURE §7). All off by default. */
export const SafetyPermissionsInput = z
  .object({
    environmentId: Id,
    /** Production: run actions that change data (add to cart, save) without asking. */
    allowStateChanging: z.boolean(),
    /** Logins, messages, posts and uploads: asked instead of blocked on production, run elsewhere. */
    allowSensitive: z.boolean(),
    /** Production: ask before deleting or cancelling instead of blocking. Payments stay blocked. */
    allowDestructive: z.boolean(),
  })
  .strict();
export type SafetyPermissionsInput = z.infer<typeof SafetyPermissionsInput>;

/** The exact statement the user confirms; stored with the scope so the record shows what was agreed. */
export const AUTHORIZATION_STATEMENT =
  'I own this website or have written permission from its owner to test it, within the origins listed. I understand QEVRITHO will visit and interact with these pages automatically.';

export const ProjectUpdateInput = z
  .object({
    projectId: Id,
    name: DisplayName.optional(),
    description: z.string().max(2000).optional(),
    projectType: ProjectType.optional(),
    platformProfile: PlatformProfile.optional(),
  })
  .strict();
export type ProjectUpdateInput = z.infer<typeof ProjectUpdateInput>;

export const EnvironmentAddInput = EnvironmentCreateInput.extend({ projectId: Id }).strict();
export type EnvironmentAddInput = z.infer<typeof EnvironmentAddInput>;

export const EnvironmentUpdateInput = z
  .object({
    environmentId: Id,
    name: DisplayName.optional(),
    kind: EnvironmentKind.optional(),
    baseUrl: HttpUrl.optional(),
  })
  .strict();
export type EnvironmentUpdateInput = z.infer<typeof EnvironmentUpdateInput>;

/** A saved test login. Only metadata: the username and password live in the secret vault. */
export const CredentialSummary = z
  .object({
    id: Id,
    environmentId: Id,
    label: z.string(),
    /** False once either secret has been revoked; the login can't be used until it's saved again. */
    usable: z.boolean(),
    createdAt: Timestamp,
  })
  .strict();
export type CredentialSummary = z.infer<typeof CredentialSummary>;

export const TestLoginSetInput = z
  .object({
    environmentId: Id,
    label: z.string().trim().min(1).max(60),
    username: z.string().min(1).max(256),
    password: z.string().min(1).max(1024),
  })
  .strict();
export type TestLoginSetInput = z.infer<typeof TestLoginSetInput>;

export const EnvironmentDetail = Environment.extend({
  scope: TargetScope.nullable(),
  credentials: z.array(CredentialSummary),
});
export type EnvironmentDetail = z.infer<typeof EnvironmentDetail>;

export const ProjectSummary = Project.extend({
  environmentCount: z.number().int().nonnegative(),
  /** Environments whose scope the user has attested; runs can only start in these. */
  authorizedEnvironmentCount: z.number().int().nonnegative(),
});
export type ProjectSummary = z.infer<typeof ProjectSummary>;
