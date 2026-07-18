/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { getVerifiedInsertedTextElementId } from "@/ai/editor-tool-insert-verification";

describe("Director text overlay insert verification", () => {
	test("does not mistake a pre-existing element for a new text overlay", () => {
		const insertedId = getVerifiedInsertedTextElementId({
			tracks: [
				{
					type: "video",
					elements: [{ id: "selected-video", type: "video" }],
				},
				{
					type: "text",
					elements: [{ id: "old-title", type: "text" }],
				},
			],
			existingElementIds: new Set(["selected-video", "old-title"]),
		});

		expect(insertedId).toBeNull();
	});

	test("returns the ID of exactly one new text element on a text track", () => {
		const insertedId = getVerifiedInsertedTextElementId({
			tracks: [
				{
					type: "text",
					elements: [
						{ id: "old-title", type: "text" },
						{ id: "inserted-title", type: "text" },
					],
				},
			],
			existingElementIds: new Set(["old-title"]),
		});

		expect(insertedId).toBe("inserted-title");
	});

	test("rejects a new text element that appears on a non-text track", () => {
		const insertedId = getVerifiedInsertedTextElementId({
			tracks: [
				{
					type: "video",
					elements: [{ id: "misplaced-title", type: "text" }],
				},
			],
			existingElementIds: new Set(),
		});

		expect(insertedId).toBeNull();
	});
});
