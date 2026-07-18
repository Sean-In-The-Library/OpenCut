import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import {
	convertToModelMessages,
	stepCountIs,
	streamText,
	validateUIMessages,
	type LanguageModel,
} from "ai";
import type { NextRequest } from "next/server";
import type { EditorAgentRequest } from "@/ai/agent-request";
import {
	EDITOR_AGENT_CONVERSATION_TOO_LONG_ERROR,
	editorAgentRequestSchema,
	isEditorAgentConversationTooLong,
} from "@/ai/agent-request";
import { buildEditorAgentSystemPrompt } from "@/ai/editor-agent-prompt";
import { editorTools, type EditorAgentUIMessage } from "@/ai/editor-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_REQUEST_BYTES = 1_000_000;
const MAX_REQUESTS_PER_MINUTE = 30;
const MAX_CONCURRENT_PROVIDER_REQUESTS = 2;
const PROVIDER_TIMEOUT_MS = 90_000;
const requestHistoryByClient = new Map<string, number[]>();
const activeRequestsByClient = new Map<string, number>();

function noStoreJson({
	body,
	status,
	headers,
}: {
	body: { error: string };
	status: number;
	headers?: HeadersInit;
}): Response {
	return Response.json(body, {
		status,
		headers: {
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
			...headers,
		},
	});
}

function isSameOrigin({ request }: { request: NextRequest }): boolean {
	const origin = request.headers.get("origin");
	if (!origin) {
		return false;
	}

	try {
		return new URL(origin).origin === new URL(request.url).origin;
	} catch {
		return false;
	}
}

function isJsonRequest({ request }: { request: NextRequest }): boolean {
	const mediaType = request.headers
		.get("content-type")
		?.split(";", 1)[0]
		.trim()
		.toLowerCase();
	return mediaType === "application/json";
}

function getClientKey({ request }: { request: NextRequest }): string {
	return (
		request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() ||
		request.headers.get("x-real-ip")?.trim() ||
		"local"
	);
}

function reserveRateSlot({ clientKey }: { clientKey: string }): boolean {
	const now = Date.now();
	const windowStart = now - 60_000;

	if (requestHistoryByClient.size > 1_000) {
		for (const [key, timestamps] of requestHistoryByClient) {
			if (timestamps.every((timestamp) => timestamp < windowStart)) {
				requestHistoryByClient.delete(key);
			}
		}
	}

	if (
		requestHistoryByClient.size > 1_000 &&
		!requestHistoryByClient.has(clientKey)
	) {
		return false;
	}

	const recent = (requestHistoryByClient.get(clientKey) ?? []).filter(
		(timestamp) => timestamp >= windowStart,
	);
	if (recent.length >= MAX_REQUESTS_PER_MINUTE) {
		requestHistoryByClient.set(clientKey, recent);
		return false;
	}

	recent.push(now);
	requestHistoryByClient.set(clientKey, recent);
	return true;
}

function reserveProviderSlot({ clientKey }: { clientKey: string }): boolean {
	const active = activeRequestsByClient.get(clientKey) ?? 0;
	if (active >= MAX_CONCURRENT_PROVIDER_REQUESTS) {
		return false;
	}
	activeRequestsByClient.set(clientKey, active + 1);
	return true;
}

function releaseProviderSlot({ clientKey }: { clientKey: string }): void {
	const active = activeRequestsByClient.get(clientKey) ?? 0;
	if (active <= 1) {
		activeRequestsByClient.delete(clientKey);
		return;
	}
	activeRequestsByClient.set(clientKey, active - 1);
}

async function readJsonBody({
	request,
}: {
	request: NextRequest;
}): Promise<
	{ ok: true; body: unknown } | { ok: false; reason: "invalid" | "too_large" }
> {
	if (!request.body) {
		return { ok: false, reason: "invalid" };
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let totalBytes = 0;

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			totalBytes += value.byteLength;
			if (totalBytes > MAX_REQUEST_BYTES) {
				await reader.cancel();
				return { ok: false, reason: "too_large" };
			}
			chunks.push(value);
		}

		const bytes = new Uint8Array(totalBytes);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}

		return {
			ok: true,
			body: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
		};
	} catch {
		return { ok: false, reason: "invalid" };
	} finally {
		reader.releaseLock();
	}
}

function createAgentModel({
	provider,
	model,
	apiKey,
}: Pick<EditorAgentRequest, "provider" | "model" | "apiKey">): LanguageModel {
	switch (provider) {
		case "openai":
			return createOpenAI({ apiKey })(model);
		case "anthropic":
			return createAnthropic({ apiKey })(model);
		case "openrouter":
			return createOpenRouter({
				apiKey,
				compatibility: "strict",
				appName: "Sean // OpenCut Director",
			})(model);
	}
}

function sanitizeStreamingError({ error }: { error: unknown }): string {
	const message = error instanceof Error ? error.message.toLowerCase() : "";
	if (
		message.includes("401") ||
		message.includes("403") ||
		message.includes("api key") ||
		message.includes("authentication")
	) {
		return "The provider rejected this API key. Check the key in Director settings.";
	}
	if (message.includes("429") || message.includes("rate limit")) {
		return "The provider rate limit was reached. Wait a moment or choose another model.";
	}
	if (message.includes("model") && message.includes("not")) {
		return "That model is unavailable for this provider. Check the model identifier.";
	}
	return "The AI provider could not complete this request.";
}

export async function POST(request: NextRequest): Promise<Response> {
	if (!isSameOrigin({ request })) {
		return noStoreJson({
			body: { error: "Request origin rejected." },
			status: 403,
		});
	}
	if (!isJsonRequest({ request })) {
		return noStoreJson({
			body: { error: "Agent requests must use application/json." },
			status: 415,
		});
	}

	const clientKey = getClientKey({ request });
	if (!reserveRateSlot({ clientKey })) {
		return noStoreJson({
			body: { error: "Too many Director requests. Wait a moment and retry." },
			status: 429,
			headers: { "Retry-After": "60" },
		});
	}

	const contentLength = Number(request.headers.get("content-length") ?? "0");
	if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
		return noStoreJson({
			body: { error: "Agent request is too large." },
			status: 413,
		});
	}

	const bodyResult = await readJsonBody({ request });
	if (!bodyResult.ok) {
		if (bodyResult.reason === "too_large") {
			return noStoreJson({
				body: { error: "Agent request is too large." },
				status: 413,
			});
		}
		return noStoreJson({
			body: { error: "Invalid JSON request." },
			status: 400,
		});
	}

	if (isEditorAgentConversationTooLong({ body: bodyResult.body })) {
		return noStoreJson({
			body: { error: EDITOR_AGENT_CONVERSATION_TOO_LONG_ERROR },
			status: 400,
		});
	}

	const parsed = editorAgentRequestSchema.safeParse(bodyResult.body);
	if (!parsed.success) {
		return noStoreJson({
			body: {
				error: "The provider, model, key, or editor context is invalid.",
			},
			status: 400,
		});
	}

	let releaseProviderReservation: (() => void) | undefined;
	try {
		const messages = await validateUIMessages<EditorAgentUIMessage>({
			messages: parsed.data.messages,
			tools: editorTools,
		});
		if (
			messages.some((message) =>
				message.parts.some((part) => part.type === "file"),
			)
		) {
			return noStoreJson({
				body: { error: "Director does not accept uploaded media or files." },
				status: 400,
			});
		}
		const modelMessages = await convertToModelMessages(messages, {
			tools: editorTools,
		});
		if (!reserveProviderSlot({ clientKey })) {
			return noStoreJson({
				body: {
					error:
						"Two Director requests are already running. Wait for one to finish.",
				},
				status: 429,
				headers: { "Retry-After": "5" },
			});
		}

		let providerSlotReleased = false;
		const releaseProviderSlotOnce = () => {
			if (providerSlotReleased) {
				return;
			}
			providerSlotReleased = true;
			releaseProviderSlot({ clientKey });
		};
		releaseProviderReservation = releaseProviderSlotOnce;

		const result = streamText({
			model: createAgentModel(parsed.data),
			system: buildEditorAgentSystemPrompt({ context: parsed.data.context }),
			messages: modelMessages,
			tools: editorTools,
			stopWhen: stepCountIs(4),
			maxOutputTokens: 4_000,
			abortSignal: request.signal,
			timeout: { totalMs: PROVIDER_TIMEOUT_MS },
			onError: () => {
				releaseProviderSlotOnce();
			},
			onAbort: () => {
				releaseProviderSlotOnce();
			},
			onFinish: () => {
				releaseProviderSlotOnce();
			},
		});

		return result.toUIMessageStreamResponse({
			headers: {
				"Cache-Control": "no-store",
				"X-Content-Type-Options": "nosniff",
			},
			onError: (error) => sanitizeStreamingError({ error }),
		});
	} catch (error) {
		releaseProviderReservation?.();
		return noStoreJson({
			body: { error: sanitizeStreamingError({ error }) },
			status: 502,
		});
	}
}
