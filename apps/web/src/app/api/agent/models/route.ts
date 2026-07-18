import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const openRouterResponseSchema = z.object({
	data: z
		.array(
			z.object({
				id: z.string().min(1).max(200),
				name: z.string().min(1).max(240),
				context_length: z.number().int().nonnegative().nullable().optional(),
			}),
		)
		.max(2_000),
});

export async function GET(): Promise<Response> {
	try {
		const response = await fetch(
			"https://openrouter.ai/api/v1/models?supported_parameters=tools",
			{
				headers: { Accept: "application/json" },
				signal: AbortSignal.timeout(8_000),
				cache: "no-store",
			},
		);
		if (!response.ok) {
			throw new Error("OpenRouter model catalog request failed.");
		}

		const parsed = openRouterResponseSchema.safeParse(await response.json());
		if (!parsed.success) {
			throw new Error("OpenRouter returned an invalid model catalog.");
		}

		return Response.json(
			{
				models: parsed.data.data
					.map((model) => ({
						id: model.id,
						name: model.name,
						...(typeof model.context_length === "number" &&
						model.context_length > 0
							? { contextLength: model.context_length }
							: {}),
					}))
					.sort((a, b) => a.name.localeCompare(b.name)),
			},
			{
				headers: {
					"Cache-Control": "private, max-age=300",
					"X-Content-Type-Options": "nosniff",
				},
			},
		);
	} catch {
		return Response.json(
			{
				error:
					"The OpenRouter catalog is unavailable. You can still type a model ID.",
			},
			{
				status: 502,
				headers: {
					"Cache-Control": "no-store",
					"X-Content-Type-Options": "nosniff",
				},
			},
		);
	}
}
