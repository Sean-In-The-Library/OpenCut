import type { AgentApiKeys, AgentProvider } from "@/ai/config";

const sessionKeys: AgentApiKeys = {
	openai: "",
	anthropic: "",
	openrouter: "",
};

export function getAgentApiKey({
	provider,
}: {
	provider: AgentProvider;
}): string {
	return sessionKeys[provider];
}

export function setAgentApiKey({
	provider,
	value,
}: {
	provider: AgentProvider;
	value: string;
}): void {
	sessionKeys[provider] = value;
}
