/**
 * Reusable input and output building blocks shared by the backend and the
 * frontend: resource ids taken from URL params, pagination query parameters
 * and the envelope of paginated lists (backend plan, decisions D8 and D9).
 *
 * URL params and query strings are always strings, so the numeric schemas
 * coerce them; anything that is not a strictly positive integer is rejected.
 */
import { z } from 'zod';

/** Largest value of a PostgreSQL `integer` column (ids are int4). */
export const MAX_DATABASE_ID = 2_147_483_647;

/** Default number of items per page when `limit` is omitted. */
export const PAGINATION_DEFAULT_LIMIT = 20;

/** Largest accepted `limit`, to bound the cost of a single request. */
export const PAGINATION_MAX_LIMIT = 100;

/** Largest accepted `page`, to bound the SQL OFFSET. */
export const PAGINATION_MAX_PAGE = 100_000;

/**
 * A resource id coming from a URL param ("42" -> 42). Values above the int4
 * range are rejected here instead of failing in PostgreSQL.
 */
export const IdSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(MAX_DATABASE_ID);

/**
 * Builds the strict params schema of a route with a single id param, for
 * example `idParamsSchema('userId')` for `/users/:userId`.
 */
export function idParamsSchema<const Name extends string>(name: Name) {
  const shape = { [name]: IdSchema } as Record<Name, typeof IdSchema>;
  return z.strictObject(shape);
}

/**
 * Pagination fields, to spread into a list query schema:
 * `z.strictObject({ ...paginationFields, role: UserRoleSchema.optional() })`.
 */
export const paginationFields = {
  page: z.coerce.number().int().min(1).max(PAGINATION_MAX_PAGE).default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_MAX_LIMIT)
    .default(PAGINATION_DEFAULT_LIMIT),
};

/** Query schema of a list that only accepts `page` and `limit`. */
export const PaginationQuerySchema = z.strictObject(paginationFields);

/** Builds the schema of a paginated list response `{ data, page, limit, total }`. */
export function paginatedResponseSchema<Item extends z.ZodType>(item: Item) {
  return z.object({
    data: z.array(item),
    page: z.number().int().min(1),
    limit: z.number().int().min(1).max(PAGINATION_MAX_LIMIT),
    total: z.number().int().nonnegative(),
  });
}

export type PaginationQuery = z.infer<typeof PaginationQuerySchema>;

/** A page of results as returned by every paginated list route. */
export interface Paginated<Item> {
  data: Item[];
  page: number;
  limit: number;
  total: number;
}
