import { z } from "zod";
import {
	agentApiKeySchema,
	agentModelSchema,
	agentProviderSchema,
} from "@/ai/config";
import { editorAgentContextSchema } from "@/ai/editor-context-schema";

export const MAX_EDITOR_AGENT_MESSAGES = 60;
export const EDITOR_AGENT_CONVERSATION_TOO_LONG_ERROR =
	"This Director conversation is too long. Clear the chat and try again.";

export function getBoundedEditorAgentMessages<T extends { role?: unknown }>({
	messages,
}: {
	messages: T[];
}): T[] {
	const bounded = messages.slice(-MAX_EDITOR_AGENT_MESSAGES);
	const firstUserIndex = bounded.findIndex(
		(message) => message.role === "user",
	);

	// Avoid beginning a provider request in the middle of an assistant/tool turn.
	// If a malformed transcript has no user message, leave server validation and
	// the provider adapter to reject it rather than silently dropping everything.
	return firstUserIndex > 0 ? bounded.slice(firstUserIndex) : bounded;
}

export function isEditorAgentConversationTooLong({
	body,
}: {
	body: unknown;
}): boolean {
	if (typeof body !== "object" || body === null || !("messages" in body)) {
		return false;
	}

	const messages = (body as { messages?: unknown }).messages;
	return Array.isArray(messages) && messages.length > MAX_EDITOR_AGENT_MESSAGES;
}

export const editorAgentRequestSchema = z
	.object({
		id: z.string().min(1).max(100).optional(),
		trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
		messageId: z.string().min(1).max(100).optional(),
		messages: z.array(z.unknown()).min(1).max(MAX_EDITOR_AGENT_MESSAGES),
		provider: agentProviderSchema,
		model: agentModelSchema,
		apiKey: agentApiKeySchema,
		context: editorAgentContextSchema,
	})
	.strict();

export type EditorAgentRequest = z.infer<typeof editorAgentRequestSchema>;
