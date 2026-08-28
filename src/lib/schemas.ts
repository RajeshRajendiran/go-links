import { z } from "zod";

/**
 * Slugs that would collide with the service's own routes.
 * Kept here (not in the router) so validation and routing can't drift apart.
 */
export const RESERVED_SLUGS = new Set(["api", "metrics", "healthz", "assets"]);

/**
 * Slug rules: lowercase letters, digits, hyphens; must start with a letter or
 * digit; 1–64 chars. Users type these by hand, so we keep the alphabet small
 * and case-insensitive (we lowercase on input rather than reject).
 */
export const SlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "slug is required")
  .max(64, "slug must be 64 characters or fewer")
  .regex(
    /^[a-z0-9][a-z0-9-]*$/,
    "slug may only contain lowercase letters, digits and hyphens, and must start with a letter or digit",
  )
  .refine((s) => !RESERVED_SLUGS.has(s), {
    message: "that slug is reserved by the service",
  });

/**
 * Only http(s) targets. We deliberately don't allow javascript:, data:, file:
 * etc. since we issue a redirect to whatever is stored here.
 */
export const TargetUrlSchema = z
  .string()
  .trim()
  .min(1, "url is required")
  .max(2048, "url must be 2048 characters or fewer")
  .refine(
    (value) => {
      try {
        const u = new URL(value);
        return u.protocol === "http:" || u.protocol === "https:";
      } catch {
        return false;
      }
    },
    { message: "url must be an absolute http or https URL" },
  );

export const CreateLinkSchema = z.object({
  slug: SlugSchema,
  url: TargetUrlSchema,
  description: z.string().trim().max(200).optional(),
});
export type CreateLinkInput = z.infer<typeof CreateLinkSchema>;

export const ListLinksQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
});
