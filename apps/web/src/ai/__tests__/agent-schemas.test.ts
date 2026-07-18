/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	EDITOR_AGENT_CONVERSATION_TOO_LONG_ERROR,
	editorAgentRequestSchema,
	getBoundedEditorAgentMessages,
	isEditorAgentConversationTooLong,
	MAX_EDITOR_AGENT_MESSAGES,
} from "@/ai/agent-request";
import {
	EDITOR_CONTEXT_PARAM_KEYS,
	MAX_EDITOR_CONTEXT_PARAMS,
	editorAgentContextSchema,
	type EditorAgentContext,
} from "@/ai/editor-context-schema";
import {
	addTextOverlayInputSchema,
	editorToolResultSchema,
	getEditorToolName,
	hasAwaitingEditorToolDecision,
	navigateEditorInputSchema,
	setCanvasFormatInputSchema,
	updateElementsInputSchema,
} from "@/ai/editor-tools";
import {
	getAgentApiKey,
	setAgentApiKey,
	subscribeToAgentApiKeyChanges,
} from "@/ai/agent-secrets";
import type { AgentProvider } from "@/ai/config";

function buildContextFixture(): EditorAgentContext {
	return {
		version: 1,
		scope: "project",
		capturedAt: "2026-07-17T18:00:00.000Z",
		project: {
			name: "Teaching demo",
			canvas: { width: 1_920, height: 1_080 },
			fps: { numerator: 30, denominator: 1 },
		},
		playback: {
			currentSeconds: 4.2,
			totalSeconds: 30,
			isPlaying: false,
		},
		scene: {
			id: "scene-1",
			name: "Main scene",
			tracks: [],
			bookmarks: [],
		},
		media: [],
		diagnostics: [],
		truncated: false,
	};
}

describe("Director request security", () => {
	test("accepts the supported provider envelope", () => {
		const parsed = editorAgentRequestSchema.safeParse({
			id: "director-chat-1",
			trigger: "submit-message",
			messages: [{ id: "message-1", role: "user", parts: [] }],
			provider: "openrouter",
			model: "moonshotai/kimi-k3",
			apiKey: "session-only-key",
			context: buildContextFixture(),
		});

		expect(parsed.success).toBe(true);
	});

	test("accepts only the AI SDK's named chat transport metadata", () => {
		const baseRequest = {
			id: "director-chat-1",
			trigger: "regenerate-message",
			messageId: "message-1",
			messages: [{ id: "message-1", role: "user", parts: [] }],
			provider: "openrouter",
			model: "moonshotai/kimi-k3",
			apiKey: "session-only-key",
			context: buildContextFixture(),
		};

		expect(editorAgentRequestSchema.safeParse(baseRequest).success).toBe(true);
		expect(
			editorAgentRequestSchema.safeParse({
				...baseRequest,
				callbackUrl: "https://example.invalid",
			}).success,
		).toBe(false);
	});

	test("bounds every outbound conversation to the server message limit", () => {
		const messages = Array.from(
			{ length: MAX_EDITOR_AGENT_MESSAGES + 5 },
			(_, index) => ({
				id: `message-${index}`,
				role: index % 2 === 0 ? "user" : "assistant",
			}),
		);

		const bounded = getBoundedEditorAgentMessages({ messages });

		expect(bounded).toHaveLength(MAX_EDITOR_AGENT_MESSAGES - 1);
		expect(bounded[0]).toMatchObject({ id: "message-6", role: "user" });
		expect(bounded.at(-1)?.id).toBe(`message-${MAX_EDITOR_AGENT_MESSAGES + 4}`);
	});

	test("classifies message-count overflow separately from invalid settings", () => {
		const body = {
			messages: Array.from(
				{ length: MAX_EDITOR_AGENT_MESSAGES + 1 },
				(_, index) => ({ id: `message-${index}` }),
			),
		};

		expect(isEditorAgentConversationTooLong({ body })).toBe(true);
		expect(EDITOR_AGENT_CONVERSATION_TOO_LONG_ERROR).toContain(
			"Clear the chat",
		);
	});

	test("rejects unknown providers and extra top-level fields", () => {
		const parsed = editorAgentRequestSchema.safeParse({
			messages: [{ id: "message-1", role: "user", parts: [] }],
			provider: "arbitrary-proxy",
			model: "some-model",
			apiKey: "session-only-key",
			context: buildContextFixture(),
			baseUrl: "https://example.invalid",
		});

		expect(parsed.success).toBe(false);
	});

	test("strips media byte references from context data", () => {
		const parsed = editorAgentContextSchema.parse({
			...buildContextFixture(),
			media: [
				{
					id: "asset-1",
					name: "clip.mov",
					type: "video",
					file: "not-allowed",
					url: "blob:private",
				},
			],
		});

		expect(parsed.media[0]).toEqual({
			id: "asset-1",
			name: "clip.mov",
			type: "video",
		});
	});

	test("shares a bounded context-param allowlist with the serializer", () => {
		expect(MAX_EDITOR_CONTEXT_PARAMS).toBe(EDITOR_CONTEXT_PARAM_KEYS.length);

		const context = buildContextFixture();
		context.scene.tracks = [
			{
				id: "text-track",
				name: "Text",
				type: "text",
				elementCount: 1,
				elements: [
					{
						id: "text-1",
						trackId: "text-track",
						type: "text",
						name: "Title",
						startSeconds: 0,
						durationSeconds: 2,
						endSeconds: 2,
						selected: false,
						params: Object.fromEntries(
							EDITOR_CONTEXT_PARAM_KEYS.map((key) => [key, "allowed"]),
						),
					},
				],
			},
		];

		expect(editorAgentContextSchema.safeParse(context).success).toBe(true);
	});

	test("rejects context parameters outside the serializer allowlist", () => {
		const baseContext = buildContextFixture();
		const context = {
			...baseContext,
			scene: {
				...baseContext.scene,
				tracks: [
					{
						id: "text-track",
						name: "Text",
						type: "text",
						elementCount: 1,
						elements: [
							{
								id: "text-1",
								trackId: "text-track",
								type: "text",
								name: "Title",
								startSeconds: 0,
								durationSeconds: 2,
								endSeconds: 2,
								selected: false,
								params: {
									content: "Allowed",
									exfiltrationUrl: "blocked",
								},
							},
						],
					},
				],
			},
		};

		expect(editorAgentContextSchema.safeParse(context).success).toBe(false);
	});

	test("keeps keys in memory by provider", () => {
		setAgentApiKey({ provider: "anthropic", value: "test-anthropic-key" });
		expect(getAgentApiKey({ provider: "anthropic" })).toBe(
			"test-anthropic-key",
		);
		expect(getAgentApiKey({ provider: "openai" })).toBe("");
		setAgentApiKey({ provider: "anthropic", value: "" });
	});

	test("notifies connection observers when an in-memory key changes", () => {
		const changes: AgentProvider[] = [];
		const unsubscribe = subscribeToAgentApiKeyChanges({
			listener: ({ provider }) => changes.push(provider),
		});

		setAgentApiKey({ provider: "openai", value: "test-openai-key" });
		setAgentApiKey({ provider: "openai", value: "test-openai-key" });
		expect(changes).toEqual(["openai"]);

		unsubscribe();
		setAgentApiKey({ provider: "openai", value: "" });
		expect(changes).toEqual(["openai"]);
	});
});

describe("Director edit proposal schemas", () => {
	test("accepts a bounded text overlay proposal", () => {
		expect(
			addTextOverlayInputSchema.safeParse({
				content: "AI and Legal Tech Studio",
				startSeconds: 2,
				durationSeconds: 4,
				color: "#22d3ee",
			}).success,
		).toBe(true);
	});

	test("rejects an update with no actual changes", () => {
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1" }],
			}).success,
		).toBe(false);
	});

	test("keeps retime proposals within OpenCut's supported range", () => {
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1", playbackRate: 5 }],
			}).success,
		).toBe(true);
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1", playbackRate: 5.01 }],
			}).success,
		).toBe(false);
	});

	test("routes start-time changes through the dedicated move tool", () => {
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1", startSeconds: 3 }],
			}).success,
		).toBe(false);
	});

	test("rejects combined duration and playback-rate changes", () => {
		expect(
			updateElementsInputSchema.safeParse({
				updates: [
					{
						elementId: "element-1",
						durationSeconds: 3,
						playbackRate: 2,
					},
				],
			}).success,
		).toBe(false);
	});

	test("keeps volume proposals within the engine's supported range", () => {
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1", volumeDb: 20 }],
			}).success,
		).toBe(true);
		expect(
			updateElementsInputSchema.safeParse({
				updates: [{ elementId: "element-1", volumeDb: 20.1 }],
			}).success,
		).toBe(false);
	});

	test("allows split results to report both sides for fifty clips", () => {
		expect(
			editorToolResultSchema.safeParse({
				ok: true,
				summary: "Split 50 clips.",
				affectedElementIds: Array.from(
					{ length: 100 },
					(_, index) => `element-${index}`,
				),
			}).success,
		).toBe(true);
	});

	test("uses a structured flag for skipped proposals", () => {
		expect(
			editorToolResultSchema.safeParse({
				ok: false,
				skipped: true,
				summary: "Sean skipped this proposed edit.",
			}).success,
		).toBe(true);
		expect(
			editorToolResultSchema.safeParse({
				ok: true,
				skipped: true,
				summary: "Impossible state.",
			}).success,
		).toBe(false);
	});

	test("requires custom canvas dimensions", () => {
		expect(
			setCanvasFormatInputSchema.safeParse({ format: "custom" }).success,
		).toBe(false);
		expect(
			setCanvasFormatInputSchema.safeParse({
				format: "custom",
				width: 2_160,
				height: 2_160,
			}).success,
		).toBe(true);
	});

	test("requires navigation to contain an action", () => {
		expect(navigateEditorInputSchema.safeParse({}).success).toBe(false);
	});

	test("recognizes only the fixed editor tool set", () => {
		expect(getEditorToolName({ value: "split_elements" })).toBe(
			"split_elements",
		);
		expect(getEditorToolName({ value: "run_shell" })).toBeNull();
	});

	test("blocks follow-up messages until an edit proposal is decided", () => {
		expect(
			hasAwaitingEditorToolDecision({
				messages: [
					{
						parts: [
							{
								type: "tool-update_elements",
								state: "input-available",
							},
						],
					},
				],
			}),
		).toBe(true);
		expect(
			hasAwaitingEditorToolDecision({
				messages: [
					{
						parts: [
							{
								type: "tool-update_elements",
								state: "output-available",
							},
						],
					},
				],
			}),
		).toBe(false);
	});
});
