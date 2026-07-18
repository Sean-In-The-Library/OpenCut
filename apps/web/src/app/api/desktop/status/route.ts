import { NextResponse } from "next/server";
import {
	getDesktopSession,
	hasSafeFetchSite,
	isExactRequestOrigin,
	isLoopbackHostname,
} from "@/lib/desktop-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESPONSE_HEADERS = {
	"Cache-Control": "no-store, max-age=0",
	"Content-Type": "application/json; charset=utf-8",
	"X-Content-Type-Options": "nosniff",
};

export function GET(request: Request) {
	const requestUrl = new URL(request.url);
	const session = getDesktopSession();
	const canQuit = Boolean(session && isLoopbackHostname(requestUrl.hostname));

	// The launcher uses GET only as a readiness probe. Keep it token-free.
	return NextResponse.json({ canQuit }, { headers: RESPONSE_HEADERS });
}

export function POST(request: Request) {
	const requestUrl = new URL(request.url);
	const session = getDesktopSession();
	const canQuit = Boolean(
		session &&
		isLoopbackHostname(requestUrl.hostname) &&
		isExactRequestOrigin(request) &&
		hasSafeFetchSite(request),
	);

	return NextResponse.json(
		canQuit
			? { canQuit: true, sessionToken: session?.token }
			: { canQuit: false },
		{ headers: RESPONSE_HEADERS },
	);
}
