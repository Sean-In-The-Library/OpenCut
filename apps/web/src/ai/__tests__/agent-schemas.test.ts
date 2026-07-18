/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { editorAgentRequestSchema } from "@/ai/agent-request";
import {
	editorAgentContextSchema,
	type EditorAgentContext,
} from "@/ai/editor-context-schema";
import {
	addTextOverlayInputSchema,
	editorToolResultSchema,
	getEditorToolName,
	navigateEditorInputSchema,
	setCanvasFormatInputSchema,
	updateElementsInputSchema,
} from "@/ai/editor-tools";
import { getAgentApiKey, setAgentApiKey } from "@/ai/agent-secrets";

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

	test("keeps keys in memory by provider", () => {
		setAgentApiKey({ provider: "anthropic", value: "test-anthropic-key" });
		expect(getAgentApiKey({ provider: "anthropic" })).toBe(
			"test-anthropic-key",
		);
		expect(getAgentApiKey({ provider: "openai" })).toBe("");
		setAgentApiKey({ provider: "anthropic", value: "" });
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
});
