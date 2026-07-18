/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import {
	type AgentTimelineTracks,
	validateAgentTimelineSpans,
} from "@/ai/editor-timing-safety";

function buildVideoElement({
	id,
	startSeconds,
	durationSeconds,
}: {
	id: string;
	startSeconds: number;
	durationSeconds: number;
}) {
	return {
		id,
		startTime: startSeconds,
		duration: durationSeconds,
	};
}

function buildTracks(): AgentTimelineTracks {
	return {
		overlay: [],
		main: {
			id: "main-track",
			elements: [
				buildVideoElement({
					id: "clip-a",
					startSeconds: 0,
					durationSeconds: 5,
				}),
				buildVideoElement({
					id: "clip-b",
					startSeconds: 5,
					durationSeconds: 5,
				}),
			],
		},
		audio: [],
	};
}

describe("Director timeline safety", () => {
	test("rejects a proposed move that overlaps a stationary clip", () => {
		expect(() =>
			validateAgentTimelineSpans({
				tracks: buildTracks(),
				changedElementIds: new Set(["clip-b"]),
				spans: [
					{
						targetTrackId: "main-track",
						elementId: "clip-b",
						startTime: 4,
						duration: 5,
					},
				],
			}),
		).toThrow("overlaps an existing clip");
	});

	test("rejects moving the earliest main-track clip away from zero", () => {
		expect(() =>
			validateAgentTimelineSpans({
				tracks: buildTracks(),
				changedElementIds: new Set(["clip-a"]),
				spans: [
					{
						targetTrackId: "main-track",
						elementId: "clip-a",
						startTime: 1,
						duration: 4,
					},
				],
			}),
		).toThrow("must start at 0s");
	});

	test("accepts a non-overlapping plan that preserves the main-track start", () => {
		expect(() =>
			validateAgentTimelineSpans({
				tracks: buildTracks(),
				changedElementIds: new Set(["clip-b"]),
				spans: [
					{
						targetTrackId: "main-track",
						elementId: "clip-b",
						startTime: 6,
						duration: 4,
					},
				],
			}),
		).not.toThrow();
	});

	test("accepts negligible floating-point drift at the main-track start", () => {
		expect(() =>
			validateAgentTimelineSpans({
				tracks: buildTracks(),
				changedElementIds: new Set(["clip-a"]),
				spans: [
					{
						targetTrackId: "main-track",
						elementId: "clip-a",
						startTime: 0.000_05,
						duration: 4.999_95,
					},
				],
			}),
		).not.toThrow();
	});
});
