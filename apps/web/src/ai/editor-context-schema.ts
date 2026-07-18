import { z } from "zod";

export const agentContextScopeSchema = z.enum(["project", "selection"]);

export type AgentContextScope = z.infer<typeof agentContextScopeSchema>;

export const EDITOR_CONTEXT_PARAM_KEYS = [
	"content",
	"fontFamily",
	"fontSize",
	"color",
	"textAlign",
	"fontWeight",
	"fontStyle",
	"letterSpacing",
	"lineHeight",
	"transform.positionX",
	"transform.positionY",
	"transform.scaleX",
	"transform.scaleY",
	"transform.rotate",
	"opacity",
	"blendMode",
	"volume",
	"muted",
] as const;

export const MAX_EDITOR_CONTEXT_PARAMS = EDITOR_CONTEXT_PARAM_KEYS.length;

const safeParamValueSchema = z.union([
	z.string().max(600),
	z.number().finite(),
	z.boolean(),
]);

const editorElementParamsSchema = z
	.partialRecord(z.enum(EDITOR_CONTEXT_PARAM_KEYS), safeParamValueSchema)
	.refine(
		(params) => Object.keys(params).length <= MAX_EDITOR_CONTEXT_PARAMS,
		"Too many editor element parameters.",
	);

export type EditorElementParams = z.infer<typeof editorElementParamsSchema>;

const editorElementContextSchema = z.object({
	id: z.string().min(1).max(100),
	trackId: z.string().min(1).max(100),
	type: z.enum([
		"audio",
		"video",
		"image",
		"text",
		"sticker",
		"graphic",
		"effect",
	]),
	name: z.string().max(240),
	startSeconds: z.number().finite().nonnegative(),
	durationSeconds: z.number().finite().nonnegative(),
	endSeconds: z.number().finite().nonnegative(),
	selected: z.boolean(),
	params: editorElementParamsSchema,
});

const editorTrackContextSchema = z.object({
	id: z.string().min(1).max(100),
	name: z.string().max(240),
	type: z.enum(["video", "text", "audio", "graphic", "effect"]),
	elementCount: z.number().int().nonnegative(),
	muted: z.boolean().optional(),
	hidden: z.boolean().optional(),
	elements: z.array(editorElementContextSchema).max(250),
});

export const editorAgentContextSchema = z.object({
	version: z.literal(1),
	scope: agentContextScopeSchema,
	capturedAt: z.string().datetime(),
	project: z.object({
		name: z.string().max(240),
		canvas: z.object({
			width: z.number().int().positive().max(16_384),
			height: z.number().int().positive().max(16_384),
		}),
		fps: z.object({
			numerator: z.number().int().positive(),
			denominator: z.number().int().positive(),
		}),
	}),
	playback: z.object({
		currentSeconds: z.number().finite().nonnegative(),
		totalSeconds: z.number().finite().nonnegative(),
		isPlaying: z.boolean(),
	}),
	scene: z.object({
		id: z.string().min(1).max(100),
		name: z.string().max(240),
		tracks: z.array(editorTrackContextSchema).max(100),
		bookmarks: z
			.array(
				z.object({
					timeSeconds: z.number().finite().nonnegative(),
					durationSeconds: z.number().finite().nonnegative().optional(),
					note: z.string().max(500).optional(),
					color: z.string().max(40).optional(),
				}),
			)
			.max(100),
	}),
	media: z
		.array(
			z.object({
				id: z.string().min(1).max(100),
				name: z.string().max(240),
				type: z.enum(["image", "video", "audio"]),
				width: z.number().int().positive().optional(),
				height: z.number().int().positive().optional(),
				durationSeconds: z.number().finite().nonnegative().optional(),
				fps: z.number().finite().positive().optional(),
				hasAudio: z.boolean().optional(),
			}),
		)
		.max(250),
	diagnostics: z
		.array(
			z.object({
				id: z.string().max(100),
				severity: z.enum(["caution", "error"]),
				message: z.string().max(500),
			}),
		)
		.max(100),
	truncated: z.boolean(),
});

export type EditorAgentContext = z.infer<typeof editorAgentContextSchema>;
