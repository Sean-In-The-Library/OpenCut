import { NextResponse } from "next/server";
import {
	getDesktopSession,
	hasSafeFetchSite,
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
	const canQuit = Boolean(
		session &&
		isLoopbackHostname(requestUrl.hostname) &&
		hasSafeFetchSite(request),
	);

	return NextResponse.json(
		canQuit
			? { canQuit: true, sessionToken: session?.token }
			: { canQuit: false },
		{ headers: RESPONSE_HEADERS },
	);
}
