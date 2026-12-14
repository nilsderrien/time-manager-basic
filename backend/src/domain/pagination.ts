/**
 * Pagination helpers shared by the list use cases and their repositories.
 *
 * The HTTP layer validates `page` and `limit` (PaginationQuerySchema of
 * shared/contracts, with defaults and a maximum limit); repositories turn the
 * request into LIMIT/OFFSET and return the rows plus the total count, and the
 * use case wraps them in the `{ data, page, limit, total }` envelope of the
 * API (backend plan, decision D9).
 */

/** A validated page request (page starts at 1). */
export interface PageRequest {
	page: number;
	limit: number;
}

/** A page of results, serialized as is by the controllers. */
export interface Page<Item> {
	data: Item[];
	page: number;
	limit: number;
	total: number;
}

/** Rows of one page plus the total number of matching rows. */
export interface PageSlice<Item> {
	rows: Item[];
	total: number;
}

/** Converts a page request to SQL LIMIT and OFFSET values. */
export function toLimitOffset({ page, limit }: PageRequest): {
	limit: number;
	offset: number;
} {
	return { limit, offset: (page - 1) * limit };
}

/** Builds the response envelope of a page. */
export function createPage<Item>(
	{ rows, total }: PageSlice<Item>,
	{ page, limit }: PageRequest,
): Page<Item> {
	return { data: rows, page, limit, total };
}

/** Transforms the items of a page (for example to output DTOs). */
export function mapPage<Item, Output>(
	source: Page<Item>,
	transform: (item: Item) => Output,
): Page<Output> {
	return { ...source, data: source.data.map(transform) };
}
