import type { EditorCore } from "@/core";
import type { ParamValues } from "@/params";
import type { TimelineElement, TimelineTrack } from "@/timeline";
import { buildTextElement } from "@/timeline/element-utils";
import { canElementGoOnTrack } from "@/timeline/placement";
import type { PlannedElementMove } from "@/timeline/group-move";
import { computeGroupResize } from "@/timeline/group-resize";
import { buildResizeMembers } from "@/timeline/controllers/resize-controller";
import { applyElementUpdate } from "@/timeline/update-pipeline";
import { mediaTimeFromSeconds, mediaTimeToSeconds, subMediaTime } from "@/wasm";
import { validateAgentTimelineSpans } from "@/ai/editor-timing-safety";
import { getVerifiedInsertedTextElementId } from "@/ai/editor-tool-insert-verification";
import {
	addTextOverlayInputSchema,
	deleteElementsInputSchema,
	getEditorToolName,
	moveElementsInputSchema,
	navigateEditorInputSchema,
	setCanvasFormatInputSchema,
	splitElementsInputSchema,
	updateElementsInputSchema,
	type EditorToolName,
	type EditorToolResult,
} from "@/ai/editor-tools";

interface LocatedElement {
	track: TimelineTrack;
	element: TimelineElement;
}

function getOrderedTracks({ editor }: { editor: EditorCore }): TimelineTrack[] {
	const tracks = editor.scenes.getActiveScene().tracks;
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

function findElement({
	editor,
	elementId,
}: {
	editor: EditorCore;
	elementId: string;
}): LocatedElement | null {
	for (const track of getOrderedTracks({ editor })) {
		const element = track.elements.find(
			(candidate) => candidate.id === elementId,
		);
		if (element) {
			return { track, element };
		}
	}

	return null;
}

function requireElements({
	editor,
	elementIds,
}: {
	editor: EditorCore;
	elementIds: string[];
}): LocatedElement[] {
	const uniqueIds = new Set(elementIds);
	if (uniqueIds.size !== elementIds.length) {
		throw new Error("The proposal contains duplicate element IDs.");
	}

	return elementIds.map((elementId) => {
		const located = findElement({ editor, elementId });
		if (!located) {
			throw new Error(`Timeline element ${elementId} no longer exists.`);
		}
		return located;
	});
}

function isVisualElement({ element }: { element: TimelineElement }): boolean {
	return ["video", "image", "text", "sticker", "graphic"].includes(
		element.type,
	);
}

function applyElementParamUpdates({
	element,
	input,
}: {
	element: TimelineElement;
	input: {
		content?: string;
		color?: string;
		fontSize?: number;
		fontWeight?: "normal" | "bold";
		positionX?: number;
		positionY?: number;
		scaleX?: number;
		scaleY?: number;
		rotation?: number;
		opacity?: number;
		volumeDb?: number;
		muted?: boolean;
	};
}): ParamValues | null {
	const textFields = [
		input.content,
		input.color,
		input.fontSize,
		input.fontWeight,
	];
	if (
		textFields.some((value) => value !== undefined) &&
		element.type !== "text"
	) {
		throw new Error(`Element ${element.id} is not a text element.`);
	}

	const visualFields = [
		input.positionX,
		input.positionY,
		input.scaleX,
		input.scaleY,
		input.rotation,
		input.opacity,
	];
	if (
		visualFields.some((value) => value !== undefined) &&
		!isVisualElement({ element })
	) {
		throw new Error(
			`Element ${element.id} does not support visual transforms.`,
		);
	}

	if (
		(input.volumeDb !== undefined || input.muted !== undefined) &&
		element.type !== "audio" &&
		element.type !== "video"
	) {
		throw new Error(`Element ${element.id} does not have editable audio.`);
	}

	const nextParams: ParamValues = { ...element.params };
	let changed = false;
	const setParam = ({
		key,
		value,
	}: {
		key: string;
		value: string | number | boolean | undefined;
	}) => {
		if (value !== undefined) {
			nextParams[key] = value;
			changed = true;
		}
	};

	setParam({ key: "content", value: input.content });
	setParam({ key: "color", value: input.color });
	setParam({ key: "fontSize", value: input.fontSize });
	setParam({ key: "fontWeight", value: input.fontWeight });
	setParam({ key: "transform.positionX", value: input.positionX });
	setParam({ key: "transform.positionY", value: input.positionY });
	setParam({ key: "transform.scaleX", value: input.scaleX });
	setParam({ key: "transform.scaleY", value: input.scaleY });
	setParam({ key: "transform.rotate", value: input.rotation });
	setParam({ key: "opacity", value: input.opacity });
	setParam({ key: "volume", value: input.volumeDb });
	setParam({ key: "muted", value: input.muted });

	return changed ? nextParams : null;
}

function buildElementPatch({
	element,
	input,
}: {
	element: TimelineElement;
	input: ReturnType<typeof updateElementsInputSchema.parse>["updates"][number];
}): Partial<TimelineElement> {
	if (Object.keys(input).length === 1) {
		throw new Error(`No changes were proposed for element ${element.id}.`);
	}

	let patch: Partial<TimelineElement> = {
		...(input.name !== undefined ? { name: input.name } : {}),
	};

	const params = applyElementParamUpdates({ element, input });
	if (params) {
		patch = { ...patch, params };
	}

	if (input.hidden !== undefined) {
		if (!isVisualElement({ element })) {
			throw new Error(`Element ${element.id} cannot be hidden.`);
		}
		patch = { ...patch, hidden: input.hidden };
	}

	if (input.playbackRate !== undefined) {
		if (element.type !== "audio" && element.type !== "video") {
			throw new Error(`Element ${element.id} cannot be retimed.`);
		}
		patch = {
			...patch,
			retime: {
				rate: input.playbackRate,
				maintainPitch: true,
			},
		};
	}

	return patch;
}

function buildSafeDurationPatch({
	editor,
	located,
	durationSeconds,
}: {
	editor: EditorCore;
	located: LocatedElement;
	durationSeconds: number;
}): Partial<TimelineElement> {
	const tracks = editor.scenes.getActiveScene().tracks;
	const fps = editor.project.getActive()?.settings.fps;
	if (!fps) {
		throw new Error("The active project has no frame rate.");
	}
	const members = buildResizeMembers({
		tracks,
		selectedElements: [
			{ trackId: located.track.id, elementId: located.element.id },
		],
	});
	const member = members[0];
	if (!member) {
		throw new Error(`Element ${located.element.id} cannot be resized.`);
	}

	const requestedDuration = mediaTimeFromSeconds({ seconds: durationSeconds });
	const result = computeGroupResize({
		members: [member],
		side: "right",
		deltaTime: subMediaTime({
			a: requestedDuration,
			b: located.element.duration,
		}),
		fps,
	});
	const update = result.updates[0];
	if (!update || update.patch.duration !== requestedDuration) {
		const safeDuration = update
			? mediaTimeToSeconds({ time: update.patch.duration })
			: mediaTimeToSeconds({ time: located.element.duration });
		throw new Error(
			`That duration is not frame-, source-, or neighbor-safe. The nearest safe duration is ${safeDuration.toFixed(3)}s.`,
		);
	}

	return update.patch;
}

async function executeKnownEditorTool({
	editor,
	toolName,
	input,
}: {
	editor: EditorCore;
	toolName: EditorToolName;
	input: unknown;
}): Promise<EditorToolResult> {
	switch (toolName) {
		case "add_text_overlay": {
			const parsed = addTextOverlayInputSchema.parse(input);
			const existingElementIds = new Set(
				getOrderedTracks({ editor }).flatMap((track) =>
					track.elements.map((existingElement) => existingElement.id),
				),
			);
			const params: ParamValues = {
				content: parsed.content,
				...(parsed.fontSize !== undefined ? { fontSize: parsed.fontSize } : {}),
				...(parsed.color !== undefined ? { color: parsed.color } : {}),
				...(parsed.positionX !== undefined
					? { "transform.positionX": parsed.positionX }
					: {}),
				...(parsed.positionY !== undefined
					? { "transform.positionY": parsed.positionY }
					: {}),
				...(parsed.fontWeight !== undefined
					? { fontWeight: parsed.fontWeight }
					: {}),
			};
			const element = buildTextElement({
				raw: {
					name: parsed.name ?? "Agent text",
					duration: mediaTimeFromSeconds({ seconds: parsed.durationSeconds }),
					params,
				},
				startTime: mediaTimeFromSeconds({ seconds: parsed.startSeconds }),
			});
			editor.timeline.insertElement({
				element,
				placement: { mode: "auto", trackType: "text" },
			});
			const insertedElementId = getVerifiedInsertedTextElementId({
				tracks: getOrderedTracks({ editor }),
				existingElementIds,
			});
			if (!insertedElementId) {
				throw new Error("OpenCut could not place the text overlay.");
			}
			return {
				ok: true,
				summary: `Added text at ${parsed.startSeconds}s for ${parsed.durationSeconds}s.`,
				affectedElementIds: [insertedElementId],
			};
		}
		case "update_elements": {
			const parsed = updateElementsInputSchema.parse(input);
			const tracks = editor.scenes.getActiveScene().tracks;
			const located = requireElements({
				editor,
				elementIds: parsed.updates.map((update) => update.elementId),
			});
			const updates = parsed.updates.map((update, index) => {
				const current = located[index];
				const patch = buildElementPatch({
					element: current.element,
					input: update,
				});
				if (update.durationSeconds !== undefined) {
					Object.assign(
						patch,
						buildSafeDurationPatch({
							editor,
							located: current,
							durationSeconds: update.durationSeconds,
						}),
					);
				}
				return {
					trackId: current.track.id,
					elementId: current.element.id,
					patch,
				};
			});

			const timingUpdateIds = new Set(
				parsed.updates
					.filter(
						(update) =>
							update.durationSeconds !== undefined ||
							update.playbackRate !== undefined,
					)
					.map((update) => update.elementId),
			);
			if (timingUpdateIds.size > 0) {
				const finalSpans = updates
					.filter((update) => timingUpdateIds.has(update.elementId))
					.map((update) => {
						const original = located.find(
							(item) => item.element.id === update.elementId,
						);
						if (!original) {
							throw new Error(
								`Timeline element ${update.elementId} no longer exists.`,
							);
						}
						const finalElement = applyElementUpdate({
							element: original.element,
							patch: update.patch,
							context: { tracks, trackId: update.trackId },
						});
						const requested = parsed.updates.find(
							(item) => item.elementId === update.elementId,
						);
						if (
							requested?.playbackRate !== undefined &&
							("retime" in finalElement
								? finalElement.retime?.rate
								: undefined) !== requested.playbackRate
						) {
							throw new Error(
								`OpenCut cannot apply that playback rate to element ${update.elementId}.`,
							);
						}
						return {
							targetTrackId: update.trackId,
							elementId: update.elementId,
							startTime: finalElement.startTime,
							duration: finalElement.duration,
						};
					});
				validateAgentTimelineSpans({
					tracks,
					changedElementIds: timingUpdateIds,
					spans: finalSpans,
				});
			}
			editor.timeline.updateElements({ updates });
			return {
				ok: true,
				summary: `Updated ${updates.length} timeline element${updates.length === 1 ? "" : "s"}.`,
				affectedElementIds: updates.map((update) => update.elementId),
			};
		}
		case "delete_elements": {
			const parsed = deleteElementsInputSchema.parse(input);
			const located = requireElements({
				editor,
				elementIds: parsed.elementIds,
			});
			editor.timeline.deleteElements({
				elements: located.map(({ track, element }) => ({
					trackId: track.id,
					elementId: element.id,
				})),
			});
			return {
				ok: true,
				summary: `Deleted ${located.length} timeline element${located.length === 1 ? "" : "s"}.`,
				affectedElementIds: parsed.elementIds,
			};
		}
		case "split_elements": {
			const parsed = splitElementsInputSchema.parse(input);
			const located = requireElements({
				editor,
				elementIds: parsed.elementIds,
			});
			for (const { element } of located) {
				const startSeconds = mediaTimeToSeconds({ time: element.startTime });
				const endSeconds =
					startSeconds + mediaTimeToSeconds({ time: element.duration });
				if (
					parsed.timeSeconds <= startSeconds ||
					parsed.timeSeconds >= endSeconds
				) {
					throw new Error(
						`The split time is outside element ${element.id}'s bounds.`,
					);
				}
			}
			const rightSides = editor.timeline.splitElements({
				elements: located.map(({ track, element }) => ({
					trackId: track.id,
					elementId: element.id,
				})),
				splitTime: mediaTimeFromSeconds({ seconds: parsed.timeSeconds }),
				retainSide: parsed.retainSide,
			});
			return {
				ok: true,
				summary: `Split ${located.length} timeline element${located.length === 1 ? "" : "s"} at ${parsed.timeSeconds}s.`,
				affectedElementIds: [
					...parsed.elementIds,
					...rightSides.map(({ elementId }) => elementId),
				],
			};
		}
		case "move_elements": {
			const parsed = moveElementsInputSchema.parse(input);
			const tracks = editor.scenes.getActiveScene().tracks;
			const located = requireElements({
				editor,
				elementIds: parsed.moves.map((move) => move.elementId),
			});
			const moves: PlannedElementMove[] = parsed.moves.map((move, index) => {
				const source = located[index];
				const targetTrack = move.targetTrackId
					? editor.timeline.getTrackById({ trackId: move.targetTrackId })
					: source.track;
				if (!targetTrack) {
					throw new Error(
						`Target track ${move.targetTrackId} no longer exists.`,
					);
				}
				if (
					!canElementGoOnTrack({
						elementType: source.element.type,
						trackType: targetTrack.type,
					})
				) {
					throw new Error(
						`Element ${source.element.id} cannot move to track ${targetTrack.id}.`,
					);
				}
				return {
					sourceTrackId: source.track.id,
					targetTrackId: targetTrack.id,
					elementId: source.element.id,
					newStartTime: mediaTimeFromSeconds({ seconds: move.startSeconds }),
				};
			});
			validateAgentTimelineSpans({
				tracks,
				changedElementIds: new Set(moves.map((move) => move.elementId)),
				spans: moves.map((move) => {
					const source = located.find(
						(item) => item.element.id === move.elementId,
					);
					if (!source) {
						throw new Error(
							`Timeline element ${move.elementId} no longer exists.`,
						);
					}
					return {
						targetTrackId: move.targetTrackId,
						elementId: move.elementId,
						startTime: move.newStartTime,
						duration: source.element.duration,
					};
				}),
			});
			editor.timeline.moveElements({ moves });
			return {
				ok: true,
				summary: `Moved ${moves.length} timeline element${moves.length === 1 ? "" : "s"}.`,
				affectedElementIds: moves.map((move) => move.elementId),
			};
		}
		case "set_canvas_format": {
			const parsed = setCanvasFormatInputSchema.parse(input);
			const presets = {
				landscape: { width: 1_920, height: 1_080 },
				portrait: { width: 1_080, height: 1_920 },
				square: { width: 1_080, height: 1_080 },
			};
			const canvasSize =
				parsed.format === "custom"
					? parsed.width !== undefined && parsed.height !== undefined
						? { width: parsed.width, height: parsed.height }
						: null
					: presets[parsed.format];
			if (!canvasSize) {
				throw new Error("Custom canvas proposals need both width and height.");
			}
			await editor.project.updateSettings({
				settings: {
					canvasSize,
					canvasSizeMode: parsed.format === "custom" ? "custom" : "preset",
					...(parsed.format === "custom"
						? { lastCustomCanvasSize: canvasSize }
						: {}),
				},
			});
			return {
				ok: true,
				summary: `Changed the canvas to ${canvasSize.width}×${canvasSize.height}.`,
			};
		}
		case "navigate_editor": {
			const parsed = navigateEditorInputSchema.parse(input);
			if (
				parsed.seekSeconds === undefined &&
				parsed.selectElementIds === undefined
			) {
				throw new Error("The navigation proposal does not contain an action.");
			}
			const selected =
				parsed.selectElementIds === undefined
					? []
					: requireElements({
							editor,
							elementIds: parsed.selectElementIds,
						});
			const seekTime =
				parsed.seekSeconds === undefined
					? undefined
					: mediaTimeFromSeconds({ seconds: parsed.seekSeconds });
			if (
				seekTime !== undefined &&
				seekTime > editor.timeline.getTotalDuration()
			) {
				throw new Error("The requested playhead time is outside the timeline.");
			}

			if (seekTime !== undefined) {
				editor.playback.seek({ time: seekTime });
			}
			let selectedIds: string[] = [];
			if (parsed.selectElementIds !== undefined) {
				editor.selection.setSelectedElements({
					elements: selected.map(({ track, element }) => ({
						trackId: track.id,
						elementId: element.id,
					})),
				});
				selectedIds = parsed.selectElementIds;
			}
			return {
				ok: true,
				summary: "Moved the editor view to the requested context.",
				...(selectedIds.length > 0 ? { affectedElementIds: selectedIds } : {}),
			};
		}
	}
}

export async function executeEditorTool({
	editor,
	toolName,
	input,
}: {
	editor: EditorCore;
	toolName: string;
	input: unknown;
}): Promise<EditorToolResult> {
	const knownToolName = getEditorToolName({ value: toolName });
	if (!knownToolName) {
		return { ok: false, summary: `Unknown editor tool: ${toolName}.` };
	}

	try {
		return await executeKnownEditorTool({
			editor,
			toolName: knownToolName,
			input,
		});
	} catch (error) {
		return {
			ok: false,
			summary:
				error instanceof Error
					? error.message
					: "OpenCut could not apply this proposal.",
		};
	}
}

export function summarizeEditorToolProposal({
	toolName,
	input,
}: {
	toolName: string;
	input: unknown;
}): string {
	try {
		switch (toolName) {
			case "add_text_overlay": {
				const parsed = addTextOverlayInputSchema.parse(input);
				const content =
					parsed.content.length > 60
						? `${parsed.content.slice(0, 59)}…`
						: parsed.content;
				return `Add “${content}” at ${parsed.startSeconds}s for ${parsed.durationSeconds}s.`;
			}
			case "update_elements": {
				const parsed = updateElementsInputSchema.parse(input);
				return `Update ${parsed.updates.length} timeline element${parsed.updates.length === 1 ? "" : "s"}.`;
			}
			case "delete_elements": {
				const parsed = deleteElementsInputSchema.parse(input);
				return `Delete ${parsed.elementIds.length} timeline element${parsed.elementIds.length === 1 ? "" : "s"}.`;
			}
			case "split_elements": {
				const parsed = splitElementsInputSchema.parse(input);
				return `Split ${parsed.elementIds.length} element${parsed.elementIds.length === 1 ? "" : "s"} at ${parsed.timeSeconds}s.`;
			}
			case "move_elements": {
				const parsed = moveElementsInputSchema.parse(input);
				return `Move ${parsed.moves.length} timeline element${parsed.moves.length === 1 ? "" : "s"}.`;
			}
			case "set_canvas_format": {
				const parsed = setCanvasFormatInputSchema.parse(input);
				return `Change the project canvas to ${parsed.format}.`;
			}
			case "navigate_editor": {
				return "Move the playhead or selection for inspection.";
			}
			default:
				return "Review this proposed editor action.";
		}
	} catch {
		return "The agent returned an invalid proposal. Skip it and try again.";
	}
}
