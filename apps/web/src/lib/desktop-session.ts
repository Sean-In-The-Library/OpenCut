import { timingSafeEqual } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, resolve } from "node:path";

const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
const QUIT_FILE_PATTERN = /^opencut-director-quit-[a-f0-9-]+\.signal$/;

export type DesktopSession = {
	token: string;
	quitFile: string;
};

export function isLoopbackHostname(hostname: string): boolean {
	const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
	return (
		normalized === "localhost" ||
		normalized === "127.0.0.1" ||
		normalized === "::1"
	);
}

export function isExactRequestOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	const requestHost = request.headers.get("host");
	if (!origin || !requestHost || requestHost !== requestHost.trim())
		return false;

	try {
		const requestUrl = new URL(request.url);
		const originUrl = new URL(origin);

		return (
			origin === originUrl.origin &&
			originUrl.protocol === requestUrl.protocol &&
			originUrl.host.toLowerCase() === requestHost.toLowerCase() &&
			isLoopbackHostname(requestUrl.hostname) &&
			isLoopbackHostname(originUrl.hostname)
		);
	} catch {
		return false;
	}
}

export function hasSafeFetchSite(request: Request): boolean {
	return request.headers.get("sec-fetch-site") === "same-origin";
}

export function safeTokenEquals({
	actual,
	expected,
}: {
	actual: string;
	expected: string;
}): boolean {
	const actualBuffer = Buffer.from(actual);
	const expectedBuffer = Buffer.from(expected);

	return (
		actualBuffer.length === expectedBuffer.length &&
		timingSafeEqual(actualBuffer, expectedBuffer)
	);
}

export function getDesktopSession(): DesktopSession | null {
	const token = process.env.OPENCUT_DESKTOP_SESSION_TOKEN;
	const quitFileCandidate = process.env.OPENCUT_DESKTOP_QUIT_FILE;

	if (!token || !TOKEN_PATTERN.test(token) || !quitFileCandidate) return null;

	const quitFile = resolve(quitFileCandidate);
	const expectedTempDirectory = resolve(tmpdir()).toLowerCase();
	const actualDirectory = dirname(quitFile).toLowerCase();

	if (
		actualDirectory !== expectedTempDirectory ||
		!QUIT_FILE_PATTERN.test(basename(quitFile).toLowerCase())
	) {
		return null;
	}

	return { token, quitFile };
}

export async function writeDesktopQuitSignal(
	session: DesktopSession,
): Promise<void> {
	try {
		await writeFile(session.quitFile, session.token, {
			encoding: "utf8",
			flag: "wx",
		});
	} catch (error) {
		if (
			typeof error !== "object" ||
			error === null ||
			!("code" in error) ||
			error.code !== "EEXIST"
		) {
			throw error;
		}
	}
}
