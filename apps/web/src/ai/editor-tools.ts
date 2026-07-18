import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";

export const editorToolResultSchema = z
	.object({
		ok: z.boolean(),
		skipped: z.literal(true).optional(),
		summary: z.string().min(1).max(500),
		affectedElementIds: z.array(z.string().min(1).max(100)).max(100).optional(),
	})
	.refine((result) => !result.skipped || !result.ok, {
		message: "A skipped editor proposal cannot be successful.",
	});

export type EditorToolResult = z.infer<typeof editorToolResultSchema>;

const elementIdSchema = z.string().min(1).max(100);
const secondsSchema = z.number().finite().min(0).max(86_400);
const durationSchema = z.number().finite().min(0.05).max(86_400);
const colorSchema = z
	.string()
	.regex(/^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/, "Use a hex color");

export const addTextOverlayInputSchema = z
	.object({
		content: z.string().trim().min(1).max(2_000),
		startSeconds: secondsSchema,
		durationSeconds: durationSchema,
		name: z.string().trim().min(1).max(120).optional(),
		fontSize: z.number().finite().min(1).max(500).optional(),
		color: colorSchema.optional(),
		positionX: z.number().finite().min(-100_000).max(100_000).optional(),
		positionY: z.number().finite().min(-100_000).max(100_000).optional(),
		fontWeight: z.enum(["normal", "bold"]).optional(),
	})
	.strict();

const elementUpdateSchema = z
	.object({
		elementId: elementIdSchema,
		name: z.string().trim().min(1).max(240).optional(),
		durationSeconds: durationSchema.optional(),
		content: z.string().trim().min(1).max(2_000).optional(),
		color: colorSchema.optional(),
		fontSize: z.number().finite().min(1).max(500).optional(),
		fontWeight: z.enum(["normal", "bold"]).optional(),
		positionX: z.number().finite().min(-100_000).max(100_000).optional(),
		positionY: z.number().finite().min(-100_000).max(100_000).optional(),
		scaleX: z.number().finite().min(0.01).max(100).optional(),
		scaleY: z.number().finite().min(0.01).max(100).optional(),
		rotation: z.number().finite().min(-360).max(360).optional(),
		opacity: z.number().finite().min(0).max(1).optional(),
		volumeDb: z.number().finite().min(-60).max(20).optional(),
		muted: z.boolean().optional(),
		hidden: z.boolean().optional(),
		playbackRate: z.number().finite().min(0.1).max(5).optional(),
	})
	.strict()
	.refine((value) => Object.keys(value).length > 1, {
		message: "Each element update must include at least one change.",
	})
	.refine(
		(value) =>
			value.durationSeconds === undefined || value.playbackRate === undefined,
		{
			message: "Propose a duration change and playback-rate change separately.",
		},
	);

export const updateElementsInputSchema = z
	.object({
		updates: z.array(elementUpdateSchema).min(1).max(20),
	})
	.strict();

export const deleteElementsInputSchema = z
	.object({
		elementIds: z.array(elementIdSchema).min(1).max(50),
	})
	.strict();

export const splitElementsInputSchema = z
	.object({
		elementIds: z.array(elementIdSchema).min(1).max(50),
		timeSeconds: secondsSchema,
		retainSide: z.enum(["both", "left", "right"]).default("both"),
	})
	.strict();

const moveElementSchema = z
	.object({
		elementId: elementIdSchema,
		startSeconds: secondsSchema,
		targetTrackId: z.string().min(1).max(100).optional(),
	})
	.strict();

export const moveElementsInputSchema = z
	.object({
		moves: z.array(moveElementSchema).min(1).max(20),
	})
	.strict();

export const setCanvasFormatInputSchema = z
	.object({
		format: z.enum(["landscape", "portrait", "square", "custom"]),
		width: z.number().int().min(64).max(16_384).optional(),
		height: z.number().int().min(64).max(16_384).optional(),
	})
	.strict()
	.refine(
		(value) =>
			value.format !== "custom" ||
			(value.width !== undefined && value.height !== undefined),
		{
			message: "Custom canvas proposals need both width and height.",
		},
	);

export const navigateEditorInputSchema = z
	.object({
		seekSeconds: secondsSchema.optional(),
		selectElementIds: z.array(elementIdSchema).max(50).optional(),
	})
	.strict()
	.refine(
		(value) =>
			value.seekSeconds !== undefined || value.selectElementIds !== undefined,
		{ message: "Navigation needs a seek time or selected element IDs." },
	);

export const editorTools = {
	add_text_overlay: tool({
		description:
			"Propose adding a text overlay at an exact timeline time. This is reviewed by Sean before it is applied.",
		inputSchema: addTextOverlayInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	update_elements: tool({
		description:
			"Propose an atomic property, safe right-edge duration, or playback-rate update to existing timeline elements by exact ID. Use move_elements to change start times. Only include fields that need to change.",
		inputSchema: updateElementsInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	delete_elements: tool({
		description:
			"Propose deleting existing timeline elements by exact ID. Never call this without explicit editorial intent.",
		inputSchema: deleteElementsInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	split_elements: tool({
		description:
			"Propose splitting one or more existing elements at an exact project time.",
		inputSchema: splitElementsInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	move_elements: tool({
		description:
			"Propose moving existing elements to exact start times and, optionally, compatible tracks.",
		inputSchema: moveElementsInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	set_canvas_format: tool({
		description:
			"Propose changing the project canvas to landscape 1920x1080, portrait 1080x1920, square 1080x1080, or explicit custom dimensions.",
		inputSchema: setCanvasFormatInputSchema,
		outputSchema: editorToolResultSchema,
	}),
	navigate_editor: tool({
		description:
			"Navigate the editor without changing media: seek the playhead and/or select known element IDs for Sean to inspect.",
		inputSchema: navigateEditorInputSchema,
		outputSchema: editorToolResultSchema,
	}),
};

export type EditorToolName = keyof typeof editorTools;

export type EditorAgentUIMessage = UIMessage<
	unknown,
	never,
	InferUITools<typeof editorTools>
>;

export const EDITOR_TOOL_TITLES: Record<EditorToolName, string> = {
	add_text_overlay: "Add text overlay",
	update_elements: "Update timeline elements",
	delete_elements: "Delete timeline elements",
	split_elements: "Split timeline elements",
	move_elements: "Move timeline elements",
	set_canvas_format: "Change canvas format",
	navigate_editor: "Navigate editor",
};

export function getEditorToolName({
	value,
}: {
	value: string;
}): EditorToolName | null {
	switch (value) {
		case "add_text_overlay":
		case "update_elements":
		case "delete_elements":
		case "split_elements":
		case "move_elements":
		case "set_canvas_format":
		case "navigate_editor":
			return value;
		default:
			return null;
	}
}

export function hasAwaitingEditorToolDecision({
	messages,
}: {
	messages: readonly { parts: readonly unknown[] }[];
}): boolean {
	return messages.some((message) =>
		message.parts.some((part) => {
			if (typeof part !== "object" || part === null) {
				return false;
			}

			const { type, state } = part as { type?: unknown; state?: unknown };
			if (
				typeof type !== "string" ||
				state !== "input-available" ||
				!type.startsWith("tool-")
			) {
				return false;
			}

			return getEditorToolName({ value: type.slice("tool-".length) }) !== null;
		}),
	);
}
