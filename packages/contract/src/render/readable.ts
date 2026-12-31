import type { z } from "zod";

export const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `value` without those of its optional `parts` that do not parse: each
 *  reads as one that wasn't sent, and costs what is around it nothing. */
export function withoutUnread(value: Record<string, unknown>, parts: Record<string, z.ZodType>): Record<string, unknown> {
  const unread = Object.keys(parts).filter((key) => key in value && !parts[key]!.safeParse(value[key]).success);
  return unread.length ? Object.fromEntries(Object.entries(value).filter(([key]) => !unread.includes(key))) : value;
}

export const readOrNull = (value: unknown, schema: z.ZodType): unknown => schema.safeParse(value).data ?? null;
