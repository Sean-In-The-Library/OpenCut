import type { AgentApiKeys, AgentProvider } from "@/ai/config";

const sessionKeys: AgentApiKeys = {
	openai: "",
	anthropic: "",
	openrouter: "",
};

type AgentApiKeyChangeListener = ({
	provider,
}: {
	provider: AgentProvider;
}) => void;

const changeListeners = new Set<AgentApiKeyChangeListener>();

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
	if (sessionKeys[provider] === value) {
		return;
	}
	sessionKeys[provider] = value;
	for (const listener of changeListeners) {
		listener({ provider });
	}
}

export function subscribeToAgentApiKeyChanges({
	listener,
}: {
	listener: AgentApiKeyChangeListener;
}): () => void {
	changeListeners.add(listener);
	return () => changeListeners.delete(listener);
}
