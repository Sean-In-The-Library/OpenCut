import { describe, expect, test } from "bun:test";
import {
	hasSafeFetchSite,
	isExactRequestOrigin,
	isLoopbackHostname,
	safeTokenEquals,
} from "./desktop-session";

describe("desktop session security", () => {
	test("accepts only explicit loopback hostnames", () => {
		expect(isLoopbackHostname("127.0.0.1")).toBe(true);
		expect(isLoopbackHostname("localhost")).toBe(true);
		expect(isLoopbackHostname("[::1]")).toBe(true);
		expect(isLoopbackHostname("localhost.attacker.test")).toBe(false);
		expect(isLoopbackHostname("0.0.0.0")).toBe(false);
	});

	test("requires an exact same origin", () => {
		const accepted = new Request("http://127.0.0.1:3210/api/desktop/quit", {
			headers: { origin: "http://127.0.0.1:3210" },
		});
		const wrongPort = new Request("http://127.0.0.1:3210/api/desktop/quit", {
			headers: { origin: "http://127.0.0.1:9999" },
		});
		const missing = new Request("http://127.0.0.1:3210/api/desktop/quit");

		expect(isExactRequestOrigin(accepted)).toBe(true);
		expect(isExactRequestOrigin(wrongPort)).toBe(false);
		expect(isExactRequestOrigin(missing)).toBe(false);
	});

	test("uses the browser Host header when the framework normalizes its URL", () => {
		const normalizedByFramework = new Request(
			"http://localhost:3210/api/desktop/quit",
			{
				headers: {
					host: "127.0.0.1:3210",
					origin: "http://127.0.0.1:3210",
				},
			},
		);

		expect(isExactRequestOrigin(normalizedByFramework)).toBe(true);
	});

	test("rejects cross-site browser requests", () => {
		const sameOrigin = new Request("http://127.0.0.1:3210", {
			headers: { "sec-fetch-site": "same-origin" },
		});
		const crossSite = new Request("http://127.0.0.1:3210", {
			headers: { "sec-fetch-site": "cross-site" },
		});

		expect(hasSafeFetchSite(sameOrigin)).toBe(true);
		expect(hasSafeFetchSite(crossSite)).toBe(false);
	});

	test("compares the complete session token", () => {
		const token = "a".repeat(64);
		expect(safeTokenEquals({ actual: token, expected: token })).toBe(true);
		expect(safeTokenEquals({ actual: "b".repeat(64), expected: token })).toBe(
			false,
		);
		expect(safeTokenEquals({ actual: "a".repeat(63), expected: token })).toBe(
			false,
		);
	});
});
