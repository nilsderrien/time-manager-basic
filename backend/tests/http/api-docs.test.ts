/**
 * Tests of the API documentation: the Swagger UI is served on /api/docs and
 * the OpenAPI specification matches the routes actually exposed (every
 * served route is documented, every documented route is served).
 */
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { logger } from "../../src/config/logger.js";
import { swaggerSpec } from "../../src/config/swagger.js";
import { createApiRouter } from "../../src/routes/index.js";
import { createFakeDependencies } from "../helpers/fake-dependencies.js";
import { startTestServer, type TestServer } from "../helpers/http.js";

/** Minimal view of the Express 5 router internals read by this test. */
interface RouterLayer {
	route?: { path: string; methods: Record<string, boolean> };
	handle?: { stack?: RouterLayer[] };
}

/**
 * Lists the "METHOD /api/path" pairs served by the API router, descending
 * into the resource routers it mounts.
 */
function servedRoutes(stack: RouterLayer[]): string[] {
	const routes: string[] = [];
	for (const layer of stack) {
		if (layer.route) {
			for (const [method, enabled] of Object.entries(layer.route.methods)) {
				if (enabled && method !== "_all") {
					routes.push(`${method.toUpperCase()} /api${layer.route.path}`);
				}
			}
		} else if (layer.handle?.stack) {
			routes.push(...servedRoutes(layer.handle.stack));
		}
	}
	return routes.sort();
}

/**
 * Served routes deliberately left out of the specification, with the reason.
 * Keep this list short: a route leaves it as soon as it is implemented.
 */
const UNDOCUMENTED_ON_PURPOSE = new Map([
	// Placeholder answering 501 NOT_IMPLEMENTED until the users use cases of
	// Phase 4: documenting it now would advertise a contract that does not
	// exist yet (see documentation/tests.md).
	["POST /api/users", "not implemented yet (501)"],
]);

/** Lists the "METHOD /api/path" pairs of the OpenAPI specification. */
function documentedRoutes(): string[] {
	const spec = swaggerSpec as {
		paths?: Record<string, Record<string, unknown>>;
	};
	const methods = new Set(["get", "post", "put", "patch", "delete"]);
	const routes: string[] = [];
	for (const [path, operations] of Object.entries(spec.paths ?? {})) {
		for (const method of Object.keys(operations)) {
			if (methods.has(method)) {
				// OpenAPI writes path parameters as {id}, Express as :id.
				routes.push(
					`${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ":$1")}`,
				);
			}
		}
	}
	return routes.sort();
}

describe("OpenAPI specification", () => {
	const router = createApiRouter({
		dependencies: createFakeDependencies(),
		databaseCheck: async () => {},
		logger,
	}) as unknown as { stack: RouterLayer[] };

	it("documents every route served under /api", () => {
		const served = servedRoutes(router.stack);
		assert.ok(served.length > 0, "the API router exposes no route");
		const documented = new Set(documentedRoutes());
		const undocumented = served.filter(
			(route) => !documented.has(route) && !UNDOCUMENTED_ON_PURPOSE.has(route),
		);
		assert.deepEqual(undocumented, [], "routes missing from the Swagger");
	});

	it("only exempts routes that are still served and undocumented", () => {
		const served = new Set(servedRoutes(router.stack));
		const documented = new Set(documentedRoutes());
		for (const route of UNDOCUMENTED_ON_PURPOSE.keys()) {
			assert.ok(served.has(route), `${route} is no longer served`);
			assert.ok(!documented.has(route), `${route} is now documented`);
		}
	});

	it("documents no route that is not served", () => {
		const served = new Set(servedRoutes(router.stack));
		const stale = documentedRoutes().filter((route) => !served.has(route));
		assert.deepEqual(stale, [], "documented routes that do not exist");
	});
});

describe("GET /api/docs", () => {
	let server: TestServer;

	before(async () => {
		server = await startTestServer();
	});

	after(() => server.close());

	it("serves the Swagger UI page", async () => {
		// The UI lives under /api/docs/ (trailing slash), as swagger-ui-express
		// redirects the bare path there.
		const response = await fetch(`${server.baseUrl}/api/docs/`);
		assert.equal(response.status, 200);
		assert.match(response.headers.get("content-type") ?? "", /text\/html/);
		assert.match(await response.text(), /swagger-ui/i);
	});
});
