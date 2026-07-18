import type { EditorCore } from "@/core";
import type { SceneTracks, TimelineElement, TimelineTrack } from "@/timeline";
import { mediaTimeToSeconds } from "@/wasm";
import type {
	AgentContextScope,
	EditorAgentContext,
} from "@/ai/editor-context-schema";

const MAX_CONTEXT_ELEMENTS = 250;
const MAX_TEXT_LENGTH = 600;

const SHARED_PARAM_KEYS = new Set([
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
]);

function roundSeconds({ value }: { value: number }): number {
	return Math.round(value * 1_000) / 1_000;
}

function truncate({
	value,
	maxLength,
}: {
	value: string;
	maxLength: number;
}): string {
	return value.length <= maxLength
		? value
		: `${value.slice(0, maxLength - 1)}…`;
}

function serializeParams({
	element,
}: {
	element: TimelineElement;
}): Record<string, string | number | boolean> {
	const params: Record<string, string | number | boolean> = {};

	for (const [key, value] of Object.entries(element.params)) {
		if (!SHARED_PARAM_KEYS.has(key)) {
			continue;
		}

		if (typeof value === "string") {
			params[key] = truncate({ value, maxLength: MAX_TEXT_LENGTH });
		} else if (typeof value === "number" && Number.isFinite(value)) {
			params[key] = value;
		} else if (typeof value === "boolean") {
			params[key] = value;
		}
	}

	return params;
}

function getOrderedTracks({
	tracks,
}: {
	tracks: SceneTracks;
}): TimelineTrack[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

function selectionKey({
	trackId,
	elementId,
}: {
	trackId: string;
	elementId: string;
}): string {
	return `${trackId}:${elementId}`;
}

export function buildEditorAgentContext({
	editor,
	scope,
}: {
	editor: EditorCore;
	scope: AgentContextScope;
}): EditorAgentContext {
	const project = editor.project.getActive();
	const scene = editor.scenes.getActiveScene();
	const selectedKeys = new Set(
		editor.selection
			.getSelectedElements()
			.map(({ trackId, elementId }) => selectionKey({ trackId, elementId })),
	);
	let remainingElements = MAX_CONTEXT_ELEMENTS;
	let truncated = false;

	const tracks = getOrderedTracks({ tracks: scene.tracks }).map((track) => {
		const candidates =
			scope === "selection"
				? track.elements.filter((element) =>
						selectedKeys.has(
							selectionKey({ trackId: track.id, elementId: element.id }),
						),
					)
				: track.elements;
		const included = candidates.slice(0, remainingElements);
		if (included.length < candidates.length) {
			truncated = true;
		}
		remainingElements = Math.max(0, remainingElements - included.length);

		return {
			id: track.id,
			name: truncate({ value: track.name, maxLength: 240 }),
			type: track.type,
			elementCount: track.elements.length,
			...("muted" in track ? { muted: track.muted } : {}),
			...("hidden" in track ? { hidden: track.hidden } : {}),
			elements: included.map((element) => {
				const startSeconds = roundSeconds({
					value: mediaTimeToSeconds({ time: element.startTime }),
				});
				const durationSeconds = roundSeconds({
					value: mediaTimeToSeconds({ time: element.duration }),
				});

				return {
					id: element.id,
					trackId: track.id,
					type: element.type,
					name: truncate({ value: element.name, maxLength: 240 }),
					startSeconds,
					durationSeconds,
					endSeconds: roundSeconds({ value: startSeconds + durationSeconds }),
					selected: selectedKeys.has(
						selectionKey({ trackId: track.id, elementId: element.id }),
					),
					params: serializeParams({ element }),
				};
			}),
		};
	});

	if (remainingElements === 0) {
		const totalCandidates = tracks.reduce(
			(total, track) => total + track.elementCount,
			0,
		);
		truncated = truncated || totalCandidates > MAX_CONTEXT_ELEMENTS;
	}

	const currentSeconds = roundSeconds({
		value: mediaTimeToSeconds({ time: editor.playback.getCurrentTime() }),
	});
	const totalSeconds = roundSeconds({
		value: mediaTimeToSeconds({ time: editor.timeline.getTotalDuration() }),
	});

	return {
		version: 1,
		scope,
		capturedAt: new Date().toISOString(),
		project: {
			name: truncate({ value: project.metadata.name, maxLength: 240 }),
			canvas: {
				width: project.settings.canvasSize.width,
				height: project.settings.canvasSize.height,
			},
			fps: {
				numerator: project.settings.fps.numerator,
				denominator: project.settings.fps.denominator,
			},
		},
		playback: {
			currentSeconds,
			totalSeconds,
			isPlaying: editor.playback.getIsPlaying(),
		},
		scene: {
			id: scene.id,
			name: truncate({ value: scene.name, maxLength: 240 }),
			tracks,
			bookmarks: scene.bookmarks.slice(0, 100).map((bookmark) => ({
				timeSeconds: roundSeconds({
					value: mediaTimeToSeconds({ time: bookmark.time }),
				}),
				...(bookmark.duration !== undefined
					? {
							durationSeconds: roundSeconds({
								value: mediaTimeToSeconds({ time: bookmark.duration }),
							}),
						}
					: {}),
				...(bookmark.note
					? {
							note: truncate({
								value: bookmark.note,
								maxLength: 500,
							}),
						}
					: {}),
				...(bookmark.color ? { color: bookmark.color } : {}),
			})),
		},
		media: editor.media
			.getAssets()
			.slice(0, 250)
			.map((asset) => ({
				id: asset.id,
				name: truncate({ value: asset.name, maxLength: 240 }),
				type: asset.type,
				...(asset.width !== undefined ? { width: asset.width } : {}),
				...(asset.height !== undefined ? { height: asset.height } : {}),
				...(asset.duration !== undefined
					? { durationSeconds: roundSeconds({ value: asset.duration }) }
					: {}),
				...(asset.fps !== undefined ? { fps: asset.fps } : {}),
				...(asset.hasAudio !== undefined ? { hasAudio: asset.hasAudio } : {}),
			})),
		diagnostics: editor.diagnostics
			.getActive()
			.slice(0, 100)
			.map((item) => ({
				id: item.id,
				severity: item.severity,
				message: truncate({ value: item.message, maxLength: 500 }),
			})),
		truncated,
	};
}
