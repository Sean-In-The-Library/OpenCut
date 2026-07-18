import { z } from "zod";
import {
	agentApiKeySchema,
	agentModelSchema,
	agentProviderSchema,
} from "@/ai/config";
import { editorAgentContextSchema } from "@/ai/editor-context-schema";

export const editorAgentRequestSchema = z
	.object({
		id: z.string().min(1).max(100).optional(),
		trigger: z.enum(["submit-message", "regenerate-message"]).optional(),
		messageId: z.string().min(1).max(100).optional(),
		messages: z.array(z.unknown()).min(1).max(60),
		provider: agentProviderSchema,
		model: agentModelSchema,
		apiKey: agentApiKeySchema,
		context: editorAgentContextSchema,
	})
	.strict();

export type EditorAgentRequest = z.infer<typeof editorAgentRequestSchema>;
