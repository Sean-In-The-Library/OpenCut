import { z } from "zod";

export const agentProviderSchema = z.enum([
	"openai",
	"anthropic",
	"openrouter",
]);

export type AgentProvider = z.infer<typeof agentProviderSchema>;

export const AGENT_PROVIDERS: AgentProvider[] = [
	"openai",
	"anthropic",
	"openrouter",
];

export type AgentApiKeys = Record<AgentProvider, string>;

export const AGENT_PROVIDER_LABELS: Record<AgentProvider, string> = {
	openai: "OpenAI",
	anthropic: "Anthropic",
	openrouter: "OpenRouter",
};

export const DEFAULT_AGENT_MODELS: Record<AgentProvider, string> = {
	openai: "gpt-5.6",
	anthropic: "claude-sonnet-4-6",
	openrouter: "moonshotai/kimi-k3",
};

export const agentModelSchema = z
	.string()
	.trim()
	.min(1, "Choose a model")
	.max(160, "Model identifiers must be 160 characters or fewer")
	.regex(
		/^[A-Za-z0-9._:/-]+$/,
		"Model identifiers may only contain letters, numbers, dots, slashes, colons, underscores, and hyphens",
	);

export const agentApiKeySchema = z
	.string()
	.trim()
	.min(8, "Enter an API key")
	.max(512, "API key is too long");
