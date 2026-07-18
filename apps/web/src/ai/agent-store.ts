import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_AGENT_MODELS, type AgentProvider } from "@/ai/config";
import type { AgentContextScope } from "@/ai/editor-context-schema";

interface AgentState {
	isOpen: boolean;
	provider: AgentProvider;
	models: Record<AgentProvider, string>;
	contextScope: AgentContextScope;
	setOpen: ({ isOpen }: { isOpen: boolean }) => void;
	toggleOpen: () => void;
	setProvider: ({ provider }: { provider: AgentProvider }) => void;
	setModel: ({
		provider,
		model,
	}: {
		provider: AgentProvider;
		model: string;
	}) => void;
	setContextScope: ({ scope }: { scope: AgentContextScope }) => void;
}

export const useAgentStore = create<AgentState>()(
	persist(
		(set) => ({
			isOpen: true,
			provider: "openai",
			models: { ...DEFAULT_AGENT_MODELS },
			contextScope: "selection",
			setOpen: ({ isOpen }) => set({ isOpen }),
			toggleOpen: () => set((state) => ({ isOpen: !state.isOpen })),
			setProvider: ({ provider }) => set({ provider }),
			setModel: ({ provider, model }) =>
				set((state) => ({
					models: { ...state.models, [provider]: model },
				})),
			setContextScope: ({ scope }) => set({ contextScope: scope }),
		}),
		{
			name: "sean-opencut-director-v2",
			version: 1,
			partialize: ({ isOpen, provider, models, contextScope }) => ({
				isOpen,
				provider,
				models,
				contextScope,
			}),
		},
	),
);
