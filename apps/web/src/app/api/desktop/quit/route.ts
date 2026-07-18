import { NextResponse } from "next/server";
import {
	getDesktopSession,
	hasSafeFetchSite,
	isExactRequestOrigin,
	isLoopbackHostname,
	safeTokenEquals,
	writeDesktopQuitSignal,
} from "@/lib/desktop-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESPONSE_HEADERS = {
	"Cache-Control": "no-store, max-age=0",
	"Content-Type": "application/json; charset=utf-8",
	"X-Content-Type-Options": "nosniff",
};

function jsonError({ message, status }: { message: string; status: number }) {
	return NextResponse.json(
		{ error: message },
		{ status, headers: RESPONSE_HEADERS },
	);
}

export async function POST(request: Request) {
	const session = getDesktopSession();
	const requestUrl = new URL(request.url);
	const suppliedToken = request.headers.get("x-opencut-desktop-token") ?? "";

	if (!session || !isLoopbackHostname(requestUrl.hostname)) {
		return jsonError({ message: "Desktop quit is unavailable.", status: 404 });
	}

	if (!isExactRequestOrigin(request) || !hasSafeFetchSite(request)) {
		return jsonError({
			message: "Desktop quit rejected this request origin.",
			status: 403,
		});
	}

	if (!safeTokenEquals({ actual: suppliedToken, expected: session.token })) {
		return jsonError({
			message: "Desktop quit rejected this session token.",
			status: 403,
		});
	}

	try {
		await writeDesktopQuitSignal(session);
	} catch {
		return jsonError({
			message: "OpenCut could not create its shutdown signal.",
			status: 500,
		});
	}

	// The launcher normally stops the complete process tree. This fallback also
	// handles an orphaned local server if the hidden launcher was interrupted.
	const fallbackShutdown = setTimeout(() => {
		process.kill(process.pid, "SIGTERM");
	}, 1_500);
	fallbackShutdown.unref();

	return NextResponse.json({ ok: true }, { headers: RESPONSE_HEADERS });
}
