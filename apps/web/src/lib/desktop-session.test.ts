import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
	GET as getDesktopStatus,
	POST as postDesktopStatus,
} from "../app/api/desktop/status/route";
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
			headers: {
				host: "127.0.0.1:3210",
				origin: "http://127.0.0.1:3210",
			},
		});
		const wrongPort = new Request("http://127.0.0.1:3210/api/desktop/quit", {
			headers: {
				host: "127.0.0.1:3210",
				origin: "http://127.0.0.1:9999",
			},
		});
		const missingOrigin = new Request(
			"http://127.0.0.1:3210/api/desktop/quit",
			{ headers: { host: "127.0.0.1:3210" } },
		);
		const missingHost = new Request("http://127.0.0.1:3210/api/desktop/quit", {
			headers: { origin: "http://127.0.0.1:3210" },
		});
		const originWithPath = new Request(
			"http://127.0.0.1:3210/api/desktop/quit",
			{
				headers: {
					host: "127.0.0.1:3210",
					origin: "http://127.0.0.1:3210/not-an-origin",
				},
			},
		);
		const nonLoopbackHost = new Request(
			"http://127.0.0.1:3210/api/desktop/quit",
			{
				headers: {
					host: "attacker.test:3210",
					origin: "http://attacker.test:3210",
				},
			},
		);

		expect(isExactRequestOrigin(accepted)).toBe(true);
		expect(isExactRequestOrigin(wrongPort)).toBe(false);
		expect(isExactRequestOrigin(missingOrigin)).toBe(false);
		expect(isExactRequestOrigin(missingHost)).toBe(false);
		expect(isExactRequestOrigin(originWithPath)).toBe(false);
		expect(isExactRequestOrigin(nonLoopbackHost)).toBe(false);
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

	test("requires an explicit same-origin Fetch Metadata header", () => {
		const sameOrigin = new Request("http://127.0.0.1:3210", {
			headers: { "sec-fetch-site": "same-origin" },
		});
		const crossSite = new Request("http://127.0.0.1:3210", {
			headers: { "sec-fetch-site": "cross-site" },
		});
		const navigation = new Request("http://127.0.0.1:3210", {
			headers: { "sec-fetch-site": "none" },
		});
		const missing = new Request("http://127.0.0.1:3210");

		expect(hasSafeFetchSite(sameOrigin)).toBe(true);
		expect(hasSafeFetchSite(crossSite)).toBe(false);
		expect(hasSafeFetchSite(navigation)).toBe(false);
		expect(hasSafeFetchSite(missing)).toBe(false);
	});

	test("keeps GET token-free and reserves token discovery for strict POST", async () => {
		const originalToken = process.env.OPENCUT_DESKTOP_SESSION_TOKEN;
		const originalQuitFile = process.env.OPENCUT_DESKTOP_QUIT_FILE;
		const token = "a".repeat(64);

		process.env.OPENCUT_DESKTOP_SESSION_TOKEN = token;
		process.env.OPENCUT_DESKTOP_QUIT_FILE = resolve(
			tmpdir(),
			"opencut-director-quit-a11ce.signal",
		);

		try {
			const getResponse = getDesktopStatus(
				new Request("http://127.0.0.1:3210/api/desktop/status"),
			);
			const getPayload = await getResponse.json();

			expect(getResponse.status).toBe(200);
			expect(getPayload).toEqual({ canQuit: true });
			expect(JSON.stringify(getPayload)).not.toContain("sessionToken");

			const unsafePostResponse = postDesktopStatus(
				new Request("http://127.0.0.1:3210/api/desktop/status", {
					method: "POST",
					headers: { host: "127.0.0.1:3210" },
				}),
			);
			const unsafePostPayload = await unsafePostResponse.json();

			expect(unsafePostPayload).toEqual({ canQuit: false });
			expect(JSON.stringify(unsafePostPayload)).not.toContain("sessionToken");

			const postResponse = postDesktopStatus(
				new Request("http://localhost:3210/api/desktop/status", {
					method: "POST",
					headers: {
						host: "127.0.0.1:3210",
						origin: "http://127.0.0.1:3210",
						"sec-fetch-site": "same-origin",
					},
				}),
			);

			expect(postResponse.status).toBe(200);
			expect(await postResponse.json()).toEqual({
				canQuit: true,
				sessionToken: token,
			});
		} finally {
			if (originalToken === undefined) {
				delete process.env.OPENCUT_DESKTOP_SESSION_TOKEN;
			} else {
				process.env.OPENCUT_DESKTOP_SESSION_TOKEN = originalToken;
			}

			if (originalQuitFile === undefined) {
				delete process.env.OPENCUT_DESKTOP_QUIT_FILE;
			} else {
				process.env.OPENCUT_DESKTOP_QUIT_FILE = originalQuitFile;
			}
		}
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
