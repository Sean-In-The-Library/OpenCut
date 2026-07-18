"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { Check, KeyRound, RefreshCw, ShieldCheck } from "lucide-react";
import {
	Dialog,
	DialogBody,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
	AGENT_PROVIDERS,
	AGENT_PROVIDER_LABELS,
	agentApiKeySchema,
	type AgentApiKeys,
	type AgentProvider,
} from "@/ai/config";
import { getAgentApiKey, setAgentApiKey } from "@/ai/agent-secrets";
import { useAgentStore } from "@/ai/agent-store";
import { cn } from "@/utils/ui";

const modelCatalogSchema = z.object({
	models: z.array(
		z.object({
			id: z.string(),
			name: z.string(),
			contextLength: z.number().optional(),
		}),
	),
});

interface AgentSettingsDialogProps {
	open: boolean;
	onOpenChange: ({ open }: { open: boolean }) => void;
	onConnectionChange: ({
		provider,
		connected,
	}: {
		provider: AgentProvider;
		connected: boolean;
	}) => void;
}

function getSessionApiKeys(): AgentApiKeys {
	return {
		openai: getAgentApiKey({ provider: "openai" }),
		anthropic: getAgentApiKey({ provider: "anthropic" }),
		openrouter: getAgentApiKey({ provider: "openrouter" }),
	};
}

export function AgentSettingsDialog({
	open,
	onOpenChange,
	onConnectionChange,
}: AgentSettingsDialogProps) {
	const provider = useAgentStore((state) => state.provider);
	const models = useAgentStore((state) => state.models);
	const setProvider = useAgentStore((state) => state.setProvider);
	const setModel = useAgentStore((state) => state.setModel);
	const [apiKeys, setApiKeys] = useState<AgentApiKeys>(getSessionApiKeys);
	const [showKeys, setShowKeys] = useState<Record<AgentProvider, boolean>>({
		openai: false,
		anthropic: false,
		openrouter: false,
	});
	const [catalog, setCatalog] = useState<
		Array<{ id: string; name: string; contextLength?: number }>
	>([]);
	const [catalogStatus, setCatalogStatus] = useState<
		"loading" | "ready" | "error"
	>("loading");

	const updateApiKey = ({
		provider: changedProvider,
		value,
	}: {
		provider: AgentProvider;
		value: string;
	}) => {
		setAgentApiKey({ provider: changedProvider, value });
		setApiKeys((current) => ({
			...current,
			[changedProvider]: value,
		}));
		onConnectionChange({
			provider: changedProvider,
			connected: agentApiKeySchema.safeParse(value).success,
		});
	};

	useEffect(() => {
		if (!open || catalogStatus === "ready") {
			return;
		}

		const controller = new AbortController();
		void fetch("/api/agent/models", {
			signal: controller.signal,
			credentials: "same-origin",
		})
			.then(async (response) => {
				if (!response.ok) {
					throw new Error("Model catalog unavailable");
				}
				const parsed = modelCatalogSchema.safeParse(await response.json());
				if (!parsed.success) {
					throw new Error("Invalid model catalog");
				}
				setCatalog(parsed.data.models);
				setCatalogStatus("ready");
			})
			.catch((error: unknown) => {
				if (error instanceof DOMException && error.name === "AbortError") {
					return;
				}
				setCatalogStatus("error");
			});

		return () => controller.abort();
	}, [catalogStatus, open]);

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => onOpenChange({ open: nextOpen })}
		>
			<DialogContent className="max-h-[85vh] max-w-2xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden border-cyan-400/20 bg-[#08091a] shadow-[0_0_60px_rgba(34,211,238,0.12)]">
				<DialogHeader>
					<div className="flex items-center gap-3">
						<div className="flex size-9 items-center justify-center rounded-md border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
							<KeyRound className="size-4" />
						</div>
						<div>
							<DialogTitle>Director connections</DialogTitle>
							<DialogDescription>
								Bring your own provider and choose the exact model.
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<DialogBody className="scrollbar-thin overflow-y-auto">
					<div className="flex gap-3 rounded-md border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-100/80">
						<ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
						<p>
							Keys are stored only in this tab&apos;s memory and clear on
							reload. On send, the active key, chat, and chosen timeline context
							pass through this OpenCut server to the provider. For sensitive
							work, use a trusted self-host and Selection only. Raw media stays
							local.
						</p>
					</div>

					{AGENT_PROVIDERS.map((item) => {
						const isActive = provider === item;
						return (
							<section
								key={item}
								className={cn(
									"rounded-lg border bg-white/[0.025] p-4",
									isActive
										? "border-fuchsia-400/35 shadow-[inset_3px_0_0_rgba(232,121,249,0.75)]"
										: "border-white/10",
								)}
							>
								<div className="mb-4 flex items-center justify-between">
									<div className="flex items-center gap-2">
										<h3 className="text-sm font-semibold">
											{AGENT_PROVIDER_LABELS[item]}
										</h3>
										{isActive && (
											<Badge className="gap-1 border-cyan-300/20 bg-cyan-300/10 text-cyan-200">
												<Check className="size-3" /> Active
											</Badge>
										)}
									</div>
									{!isActive && (
										<Button
											variant="outline"
											size="sm"
											aria-label={`Use ${AGENT_PROVIDER_LABELS[item]}`}
											onClick={() => setProvider({ provider: item })}
										>
											Use provider
										</Button>
									)}
								</div>

								<div className="grid gap-4 sm:grid-cols-2">
									<div className="space-y-2">
										<Label htmlFor={`${item}-api-key`}>API key</Label>
										<Input
											id={`${item}-api-key`}
											name={`${item}-api-key`}
											type="password"
											autoComplete="new-password"
											spellCheck={false}
											value={apiKeys[item]}
											showPassword={showKeys[item]}
											onShowPasswordChange={(show) =>
												setShowKeys((current) => ({ ...current, [item]: show }))
											}
											onChange={(event) =>
												updateApiKey({
													provider: item,
													value: event.target.value,
												})
											}
											placeholder="Paste key for this session"
											className="font-mono text-xs"
										/>
									</div>

									<div className="space-y-2">
										<div className="flex items-center justify-between">
											<Label htmlFor={`${item}-model`}>Model</Label>
											{item === "openrouter" && catalogStatus === "loading" && (
												<span className="flex items-center gap-1 text-[10px] text-muted-foreground">
													<RefreshCw className="size-3 animate-spin" /> Live
													catalog
												</span>
											)}
										</div>
										<Input
											id={`${item}-model`}
											list={
												item === "openrouter" ? "openrouter-models" : undefined
											}
											value={models[item]}
											onChange={(event) =>
												setModel({ provider: item, model: event.target.value })
											}
											spellCheck={false}
											className="font-mono text-xs"
										/>
										{item === "openrouter" && catalogStatus === "error" && (
											<p className="text-[10px] text-caution">
												Live catalog unavailable. Typed model IDs still work.
											</p>
										)}
									</div>
								</div>
							</section>
						);
					})}

					<datalist id="openrouter-models">
						{catalog.map((model) => (
							<option key={model.id} value={model.id}>
								{model.name}
							</option>
						))}
					</datalist>
				</DialogBody>

				<DialogFooter>
					<DialogClose asChild>
						<Button>Done</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
