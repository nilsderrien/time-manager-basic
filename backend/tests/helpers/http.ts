/**
 * HTTP helpers for the API tests: start an application on a random port and
 * send JSON requests to it with `fetch`, optionally authenticated with a
 * bearer token.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import { createApp } from "../../src/app.js";

// Secret used to sign tokens during the tests (never a real one). Set here
// because every API test goes through this module.
process.env.JWT_SECRET ??= "test-only-jwt-secret";

/** HTTP methods used by the API. */
export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Options of a test request. */
export interface RequestOptions {
	/** JSON body (serialized by the helper). */
	body?: unknown;
	/** Access token sent as `Authorization: Bearer <token>`. */
	token?: string;
	headers?: Record<string, string>;
	/**
	 * "manual" returns a 3xx response as is instead of following it (the
	 * Microsoft sign-in redirects, KAN-38). Follows redirects by default.
	 */
	redirect?: "follow" | "manual";
}

/**
 * A decoded response: status, headers and body (parsed when JSON, raw text
 * otherwise, undefined when empty).
 */
export interface TestResponse {
	status: number;
	headers: Headers;
	// biome-ignore lint/suspicious/noExplicitAny: tests assert on any shape.
	body: any;
}

/** A running test server. */
export interface TestServer {
	baseUrl: string;
	request(
		method: HttpMethod,
		path: string,
		options?: RequestOptions,
	): Promise<TestResponse>;
	close(): Promise<void>;
}

/** Sends one request and decodes the answer (204 has no body). */
async function send(
	baseUrl: string,
	method: HttpMethod,
	path: string,
	{ body, token, headers = {}, redirect = "follow" }: RequestOptions = {},
): Promise<TestResponse> {
	const response = await fetch(`${baseUrl}${path}`, {
		method,
		headers: {
			...(body === undefined ? {} : { "Content-Type": "application/json" }),
			...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
			...headers,
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
		redirect,
	});
	const text = await response.text();
	const isJson = /json/.test(response.headers.get("content-type") ?? "");
	return {
		status: response.status,
		headers: response.headers,
		body: text.length === 0 ? undefined : isJson ? JSON.parse(text) : text,
	};
}

/**
 * Starts `app` (by default the real application with a stubbed database
 * health probe) on a random local port.
 */
export async function startTestServer(
	app: Express = createApp(async () => {}),
): Promise<TestServer> {
	const server: Server = await new Promise((resolve) => {
		const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
	});
	const { port } = server.address() as AddressInfo;
	const baseUrl = `http://127.0.0.1:${port}`;

	return {
		baseUrl,
		request: (method, path, options) => send(baseUrl, method, path, options),
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((error) => (error ? reject(error) : resolve()));
			}),
	};
}
