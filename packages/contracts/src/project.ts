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
