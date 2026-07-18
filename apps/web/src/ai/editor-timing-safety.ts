import { canPlaceTimeSpansOnTrack } from "@/timeline/placement/overlap";
import { isNearlyEqual } from "@/utils/math";

interface AgentTimelineElementSpan {
	id: string;
	startTime: number;
	duration: number;
}

interface AgentTimelineTrack {
	id: string;
	elements: AgentTimelineElementSpan[];
}

export interface AgentTimelineTracks {
	overlay: AgentTimelineTrack[];
	main: AgentTimelineTrack;
	audio: AgentTimelineTrack[];
}

export interface AgentTimelineSpan {
	targetTrackId: string;
	elementId: string;
	startTime: number;
	duration: number;
}

function getTracksInDisplayOrder({
	tracks,
}: {
	tracks: AgentTimelineTracks;
}): AgentTimelineTrack[] {
	return [...tracks.overlay, tracks.main, ...tracks.audio];
}

function hasOverlappingSpans({
	spans,
}: {
	spans: AgentTimelineSpan[];
}): boolean {
	const ordered = [...spans].sort(
		(left, right) => left.startTime - right.startTime,
	);
	return ordered.some((span, index) => {
		const previous = ordered[index - 1];
		return (
			previous !== undefined &&
			previous.startTime + previous.duration > span.startTime
		);
	});
}

/**
 * Validates the final timing plan before any command reaches OpenCut history.
 * The low-level move/update commands intentionally assume their caller already
 * enforced track collisions and the main-track zero-start invariant.
 */
export function validateAgentTimelineSpans({
	tracks,
	changedElementIds,
	spans,
}: {
	tracks: AgentTimelineTracks;
	changedElementIds: Set<string>;
	spans: AgentTimelineSpan[];
}): void {
	const tracksById = new Map(
		getTracksInDisplayOrder({ tracks }).map((track) => [track.id, track]),
	);
	const spansByTrackId = new Map<string, AgentTimelineSpan[]>();
	for (const span of spans) {
		const targetSpans = spansByTrackId.get(span.targetTrackId) ?? [];
		targetSpans.push(span);
		spansByTrackId.set(span.targetTrackId, targetSpans);
	}

	for (const [targetTrackId, targetSpans] of spansByTrackId) {
		const targetTrack = tracksById.get(targetTrackId);
		if (!targetTrack) {
			throw new Error(`Target track ${targetTrackId} no longer exists.`);
		}
		if (hasOverlappingSpans({ spans: targetSpans })) {
			throw new Error("The proposed edits would overlap each other.");
		}
		if (
			!canPlaceTimeSpansOnTrack({
				track: {
					elements: targetTrack.elements.filter(
						(element) => !changedElementIds.has(element.id),
					),
				},
				timeSpans: targetSpans.map(({ startTime, duration }) => ({
					startTime,
					duration,
				})),
			})
		) {
			throw new Error(
				`The proposed timing overlaps an existing clip on track ${targetTrackId}.`,
			);
		}
	}

	const finalMainStartTimes = [
		...tracks.main.elements
			.filter((element) => !changedElementIds.has(element.id))
			.map((element) => element.startTime),
		...spans
			.filter((span) => span.targetTrackId === tracks.main.id)
			.map((span) => span.startTime),
	];
	if (
		finalMainStartTimes.length > 0 &&
		!isNearlyEqual({
			leftValue: Math.min(...finalMainStartTimes),
			rightValue: 0,
		})
	) {
		throw new Error("The earliest clip on the main track must start at 0s.");
	}
}
