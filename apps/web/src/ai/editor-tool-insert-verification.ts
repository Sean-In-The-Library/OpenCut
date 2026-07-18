interface VerifiableTimelineElement {
	id: string;
	type: string;
}

interface VerifiableTimelineTrack {
	type: string;
	elements: VerifiableTimelineElement[];
}

export function getVerifiedInsertedTextElementId({
	tracks,
	existingElementIds,
}: {
	tracks: VerifiableTimelineTrack[];
	existingElementIds: ReadonlySet<string>;
}): string | null {
	const insertedTextElements = tracks.flatMap((track) =>
		track.type === "text"
			? track.elements.filter(
					(element) =>
						element.type === "text" && !existingElementIds.has(element.id),
				)
			: [],
	);

	return insertedTextElements.length === 1
		? (insertedTextElements[0]?.id ?? null)
		: null;
}
