"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useChat } from "@ai-sdk/react";
import {
	DefaultChatTransport,
	lastAssistantMessageIsCompleteWithToolCalls,
} from "ai";
import {
	Bot,
	ChevronDown,
	CircleAlert,
	KeyRound,
	RotateCcw,
	ScanEye,
	Settings2,
	Sparkles,
	Trash2,
	X,
} from "lucide-react";
import { toast } from "sonner";
import {
	Conversation,
	ConversationContent,
	ConversationEmptyState,
	ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import {
	PromptInput,
	PromptInputFooter,
	PromptInputSubmit,
	PromptInputTextarea,
	PromptInputTools,
} from "@/components/ai-elements/prompt-input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { AgentMessage } from "@/components/editor/agent/agent-message";
import { AgentContextPreviewDialog } from "@/components/editor/agent/agent-context-preview-dialog";
import { AgentSettingsDialog } from "@/components/editor/agent/agent-settings-dialog";
import type { EditorToolDecision } from "@/components/editor/agent/editor-tool-card";
import { useAgentStore } from "@/ai/agent-store";
import {
	AGENT_PROVIDERS,
	AGENT_PROVIDER_LABELS,
	agentApiKeySchema,
	agentModelSchema,
	agentProviderSchema,
	type AgentProvider,
} from "@/ai/config";
import { getBoundedEditorAgentMessages } from "@/ai/agent-request";
import {
	agentContextScopeSchema,
	type EditorAgentContext,
} from "@/ai/editor-context-schema";
import { buildEditorAgentContext } from "@/ai/editor-context";
import { executeEditorTool } from "@/ai/editor-tool-executor";
import {
	getAgentApiKey,
	subscribeToAgentApiKeyChanges,
} from "@/ai/agent-secrets";
import {
	getEditorToolName,
	hasAwaitingEditorToolDecision,
	type EditorAgentUIMessage,
} from "@/ai/editor-tools";
import { useEditor } from "@/editor/use-editor";
import { mediaTimeToSeconds, ZERO_MEDIA_TIME } from "@/wasm";
import { cn } from "@/utils/ui";

const QUICK_PROMPTS = [
	"Review this cut for pacing and tell me the three highest-impact fixes.",
	"Tighten the selected clips while preserving the strongest beats.",
	"Plan a 9:16 short from this timeline without changing anything yet.",
];

function getSessionConnections(): Record<AgentProvider, boolean> {
	return {
		openai: agentApiKeySchema.safeParse(getAgentApiKey({ provider: "openai" }))
			.success,
		anthropic: agentApiKeySchema.safeParse(
			getAgentApiKey({ provider: "anthropic" }),
		).success,
		openrouter: agentApiKeySchema.safeParse(
			getAgentApiKey({ provider: "openrouter" }),
		).success,
	};
}

function formatSeconds({ seconds }: { seconds: number }): string {
	if (!Number.isFinite(seconds)) {
		return "0:00";
	}
	const minutes = Math.floor(seconds / 60);
	const remainder = Math.floor(seconds % 60)
		.toString()
		.padStart(2, "0");
	return `${minutes}:${remainder}`;
}

export function AgentPanel() {
	const editor = useEditor();
	const isOpen = useAgentStore((state) => state.isOpen);
	const setOpen = useAgentStore((state) => state.setOpen);
	const provider = useAgentStore((state) => state.provider);
	const models = useAgentStore((state) => state.models);
	const contextScope = useAgentStore((state) => state.contextScope);
	const setProvider = useAgentStore((state) => state.setProvider);
	const setContextScope = useAgentStore((state) => state.setContextScope);
	const [connectedProviders, setConnectedProviders] = useState<
		Record<AgentProvider, boolean>
	>(getSessionConnections);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const [contextPreviewOpen, setContextPreviewOpen] = useState(false);
	const [contextPreview, setContextPreview] =
		useState<EditorAgentContext | null>(null);
	useEffect(
		() =>
			subscribeToAgentApiKeyChanges({
				listener: ({ provider: changedProvider }) => {
					const connected = agentApiKeySchema.safeParse(
						getAgentApiKey({ provider: changedProvider }),
					).success;
					setConnectedProviders((current) => ({
						...current,
						[changedProvider]: connected,
					}));
				},
			}),
		[],
	);
	const liveEditorState = useEditor((currentEditor) =>
		isOpen
			? ([
					currentEditor.playback.getCurrentTime(),
					currentEditor.timeline.getTotalDuration(),
					currentEditor.selection.getSelectedElements().length,
					currentEditor.command.canUndo(),
				] as const)
			: null,
	);
	const [currentTime, totalDuration, selectedElementCount, canUndo] =
		liveEditorState ?? [ZERO_MEDIA_TIME, ZERO_MEDIA_TIME, 0, false];

	const transport = useMemo(
		() =>
			new DefaultChatTransport<EditorAgentUIMessage>({
				api: "/api/agent",
				credentials: "same-origin",
				body: () => {
					const agentState = useAgentStore.getState();
					const activeProvider = agentState.provider;
					return {
						provider: activeProvider,
						model: agentState.models[activeProvider],
						apiKey: getAgentApiKey({ provider: activeProvider }),
						context: buildEditorAgentContext({
							editor,
							scope: agentState.contextScope,
						}),
					};
				},
				prepareSendMessagesRequest: ({
					id,
					messages: outboundMessages,
					trigger,
					messageId,
					body,
				}) => ({
					body: {
						...body,
						id,
						trigger,
						messageId,
						messages: getBoundedEditorAgentMessages({
							messages: outboundMessages,
						}),
					},
				}),
			}),
		[editor],
	);

	const ensureConnection = useCallback((): boolean => {
		const keyResult = agentApiKeySchema.safeParse(getAgentApiKey({ provider }));
		if (!keyResult.success) {
			setConnectedProviders((current) => ({
				...current,
				[provider]: false,
			}));
			setSettingsOpen(true);
			toast.error("Connect Director first", {
				description: `Add a ${AGENT_PROVIDER_LABELS[provider]} API key for this session.`,
			});
			return false;
		}

		const modelResult = agentModelSchema.safeParse(models[provider]);
		if (!modelResult.success) {
			setSettingsOpen(true);
			toast.error("Choose a valid Director model", {
				description: modelResult.error.issues[0]?.message,
			});
			return false;
		}
		return true;
	}, [models, provider]);
	const hasValidConnection = useCallback(
		() =>
			agentApiKeySchema.safeParse(getAgentApiKey({ provider })).success &&
			agentModelSchema.safeParse(models[provider]).success,
		[models, provider],
	);

	const shouldSendAutomatically = useCallback(
		({ messages: currentMessages }: { messages: EditorAgentUIMessage[] }) =>
			lastAssistantMessageIsCompleteWithToolCalls({
				messages: currentMessages,
			}) && hasValidConnection(),
		[hasValidConnection],
	);

	const {
		messages,
		sendMessage,
		status,
		error,
		stop,
		regenerate,
		addToolOutput,
		setMessages,
		clearError,
	} = useChat<EditorAgentUIMessage>({
		transport,
		sendAutomaticallyWhen: shouldSendAutomatically,
	});
	const isAwaitingToolDecision = useMemo(
		() => hasAwaitingEditorToolDecision({ messages }),
		[messages],
	);

	const submitPrompt = useCallback(
		async ({ text }: { text: string }): Promise<boolean> => {
			const trimmed = text.trim();
			if (
				!trimmed ||
				status === "streaming" ||
				status === "submitted" ||
				isAwaitingToolDecision
			) {
				return false;
			}
			if (!ensureConnection()) {
				return false;
			}
			clearError();
			try {
				await sendMessage({ text: trimmed });
				return true;
			} catch {
				toast.error("Director could not send that request.");
				return false;
			}
		},
		[clearError, ensureConnection, isAwaitingToolDecision, sendMessage, status],
	);

	const retryLastResponse = useCallback(async () => {
		if (!ensureConnection()) {
			return;
		}
		clearError();
		await regenerate();
	}, [clearError, ensureConnection, regenerate]);

	const handleToolDecision = useCallback(
		async ({ decision }: { decision: EditorToolDecision }) => {
			const toolName = getEditorToolName({ value: decision.toolName });
			if (!toolName) {
				toast.error("Director returned an unknown editor action.");
				return;
			}
			if (!decision.approved) {
				await addToolOutput({
					tool: toolName,
					toolCallId: decision.toolCallId,
					output: {
						ok: false,
						skipped: true,
						summary: "Sean skipped this proposed edit.",
					},
				});
				ensureConnection();
				return;
			}

			const result = await executeEditorTool({
				editor,
				toolName,
				input: decision.input,
			});
			await addToolOutput({
				tool: toolName,
				toolCallId: decision.toolCallId,
				output: result,
			});
			ensureConnection();
			if (result.ok) {
				toast.success("Director edit applied", { description: result.summary });
			} else {
				toast.error("Director edit was not applied", {
					description: result.summary,
				});
			}
		},
		[addToolOutput, editor, ensureConnection],
	);

	const handleProviderChange = ({ value }: { value: string }) => {
		const parsed = agentProviderSchema.safeParse(value);
		if (parsed.success) {
			setProvider({ provider: parsed.data });
			clearError();
		}
	};

	const handleScopeChange = ({ value }: { value: string }) => {
		const parsed = agentContextScopeSchema.safeParse(value);
		if (parsed.success) {
			setContextScope({ scope: parsed.data });
		}
	};

	const closeDirector = useCallback(() => {
		setOpen({ isOpen: false });
		requestAnimationFrame(() => {
			document.querySelector<HTMLElement>("#director-toggle")?.focus();
		});
	}, [setOpen]);

	const openContextPreview = useCallback(() => {
		setContextPreview(buildEditorAgentContext({ editor, scope: contextScope }));
		setContextPreviewOpen(true);
	}, [contextScope, editor]);

	const currentSeconds = mediaTimeToSeconds({ time: currentTime });
	const totalSeconds = mediaTimeToSeconds({ time: totalDuration });
	const isConnected = connectedProviders[provider];
	const isResponding = status === "streaming" || status === "submitted";

	return (
		<>
			<aside
				aria-hidden={!isOpen}
				aria-label="Director AI editing panel"
				inert={!isOpen}
				className={cn(
					"relative min-h-0 shrink-0 overflow-hidden border-l border-cyan-400/15 bg-[#060715] transition-[width,opacity,border-color] duration-200",
					isOpen
						? "w-full opacity-100 sm:w-[clamp(22rem,30vw,29rem)]"
						: "pointer-events-none w-0 border-transparent opacity-0",
				)}
			>
				<div className="synth-grid flex h-full w-full flex-col sm:w-[clamp(22rem,30vw,29rem)]">
					<header className="border-b border-white/10 bg-[#090a1c]/95 px-4 py-3">
						<div className="flex items-center justify-between gap-3">
							<div className="flex min-w-0 items-center gap-3">
								<div className="relative flex size-9 shrink-0 items-center justify-center rounded-md border border-fuchsia-400/35 bg-fuchsia-400/10 text-fuchsia-200 shadow-[0_0_22px_rgba(232,121,249,0.15)]">
									<Bot className="size-4" />
									<span
										aria-hidden="true"
										className={cn(
											"absolute -right-1 -bottom-1 size-2.5 rounded-full border-2 border-[#090a1c]",
											isConnected ? "bg-emerald-400" : "bg-caution",
										)}
									/>
									<span className="sr-only">
										{isConnected
											? "Director provider connected"
											: "Director provider not connected"}
									</span>
								</div>
								<div className="min-w-0">
									<div className="flex items-center gap-2">
										<h2 className="font-mono text-sm font-semibold tracking-[0.16em] text-cyan-100">
											DIRECTOR
										</h2>
										<Badge className="border-fuchsia-400/20 bg-fuchsia-400/10 text-[9px] tracking-wider text-fuchsia-200">
											SEAN
										</Badge>
									</div>
									<p className="truncate font-mono text-[10px] text-muted-foreground">
										{AGENT_PROVIDER_LABELS[provider]} · {models[provider]}
									</p>
								</div>
							</div>
							<div className="flex items-center gap-1">
								<Button
									variant="ghost"
									size="icon"
									onClick={() => setSettingsOpen(true)}
									aria-label="Director settings"
									className="text-muted-foreground hover:text-cyan-200"
								>
									<Settings2 className="size-4" />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									onClick={closeDirector}
									aria-label="Close Director"
								>
									<X className="size-4" />
								</Button>
							</div>
						</div>

						<div className="mt-3 flex items-center gap-2">
							<Select
								value={provider}
								onValueChange={(value) => handleProviderChange({ value })}
							>
								<SelectTrigger
									aria-label="AI provider"
									className="h-7 flex-1 border-white/10 bg-white/[0.03] font-mono text-[10px]"
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{AGENT_PROVIDERS.map((item) => (
										<SelectItem key={item} value={item}>
											{AGENT_PROVIDER_LABELS[item]}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<Select
								value={contextScope}
								onValueChange={(value) => handleScopeChange({ value })}
							>
								<SelectTrigger
									aria-label="Editor context scope"
									className="h-7 flex-1 border-white/10 bg-white/[0.03] font-mono text-[10px]"
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="project">Full project</SelectItem>
									<SelectItem value="selection">Selection only</SelectItem>
								</SelectContent>
							</Select>
							<Button
								variant="outline"
								size="icon"
								className="size-7 shrink-0 border-white/10 bg-white/[0.03]"
								onClick={openContextPreview}
								aria-label="Preview context sent to Director"
							>
								<ScanEye className="size-3.5" />
							</Button>
						</div>
					</header>

					<div className="flex items-center justify-between border-b border-white/8 px-4 py-2 font-mono text-[10px] text-muted-foreground">
						<div className="flex items-center gap-3">
							<span>{formatSeconds({ seconds: currentSeconds })}</span>
							<span className="text-white/20">/</span>
							<span>{formatSeconds({ seconds: totalSeconds })}</span>
							<span>{selectedElementCount} selected</span>
						</div>
						<div className="flex items-center gap-1">
							<Button
								variant="ghost"
								size="icon"
								className="size-6"
								disabled={!canUndo}
								onClick={() => editor.command.undo()}
								aria-label="Undo last edit"
							>
								<RotateCcw className="size-3" />
							</Button>
							<Button
								variant="ghost"
								size="icon"
								className="size-6"
								disabled={messages.length === 0 || isResponding}
								onClick={() => setMessages([])}
								aria-label="Clear Director chat"
							>
								<Trash2 className="size-3" />
							</Button>
						</div>
					</div>

					<Conversation
						className="min-h-0"
						initial={messages.length > 0 ? "smooth" : false}
					>
						<ConversationContent className="gap-5 px-4 py-5">
							{messages.length === 0 ? (
								<ConversationEmptyState className="min-h-0 justify-start gap-2 px-0 py-3">
									<div className="max-w-xs space-y-2 text-center">
										<h3 className="flex items-center justify-center gap-2 text-sm font-medium text-foreground">
											<Sparkles className="size-4 text-cyan-300" /> Your edit,
											with an agent in the room
										</h3>
										<p className="text-xs leading-relaxed text-muted-foreground">
											Director can inspect timing, selected clips, text, media
											metadata, and diagnostics. Project media bytes stay local.
										</p>
									</div>

									{!isConnected && (
										<Button
											variant="outline"
											onClick={() => setSettingsOpen(true)}
											className="border-fuchsia-400/30 bg-fuchsia-400/5 text-fuchsia-100 hover:bg-fuchsia-400/10"
										>
											<KeyRound className="size-4" /> Connect a provider
										</Button>
									)}

									<div className="mt-1 grid w-full gap-1.5">
										{QUICK_PROMPTS.map((prompt) => (
											<Button
												key={prompt}
												variant="ghost"
												className="h-auto justify-between whitespace-normal border border-white/8 bg-white/[0.02] px-3 py-2.5 text-left text-xs font-normal text-foreground/75 hover:border-cyan-400/20 hover:bg-cyan-400/5 hover:text-foreground"
												onClick={() => void submitPrompt({ text: prompt })}
											>
												<span>{prompt}</span>
												<ChevronDown className="size-3 -rotate-90 text-muted-foreground" />
											</Button>
										))}
									</div>
								</ConversationEmptyState>
							) : (
								messages.map((message) => (
									<AgentMessage
										key={message.id}
										message={message}
										status={status}
										onToolDecision={handleToolDecision}
									/>
								))
							)}

							{error && (
								<div className="rounded-md border border-destructive/25 bg-destructive/8 p-3 text-xs">
									<div className="flex gap-2 text-destructive">
										<CircleAlert className="mt-0.5 size-4 shrink-0" />
										<div className="space-y-2">
											<p>
												{error.message ||
													"Director could not finish that request."}
											</p>
											<Button
												variant="outline"
												size="sm"
												onClick={() => void retryLastResponse()}
											>
												Try again
											</Button>
										</div>
									</div>
								</div>
							)}
						</ConversationContent>
						<ConversationScrollButton />
					</Conversation>

					<div className="border-t border-cyan-400/10 bg-[#08091a]/95 p-3">
						<PromptInput
							maxFiles={0}
							onError={() =>
								toast.info("Media stays local", {
									description:
										"Director currently reads timeline metadata, not uploaded media bytes.",
								})
							}
							onSubmit={({ text }) => submitPrompt({ text })}
							className="[&_[data-slot=input-group]]:border-white/12 [&_[data-slot=input-group]]:bg-white/[0.035]"
						>
							<PromptInputTextarea
								name="message"
								placeholder={
									isAwaitingToolDecision
										? "Apply or skip the pending edit first…"
										: isConnected
										? "Ask Director to review or edit…"
										: "Connect a provider to begin…"
								}
								disabled={isResponding || isAwaitingToolDecision}
								className="min-h-20 text-sm"
							/>
							<PromptInputFooter>
								<PromptInputTools>
									<span className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
										{contextScope === "project"
											? "Timeline context on send"
											: "Selection context on send"}
									</span>
								</PromptInputTools>
								<PromptInputSubmit
									status={status}
									onStop={() => void stop()}
									disabled={isAwaitingToolDecision}
								/>
							</PromptInputFooter>
						</PromptInput>
						<p className="mt-2 text-center text-[9px] text-muted-foreground/65">
							Review every proposed edit. Keys and chat clear on reload.
						</p>
					</div>
				</div>
			</aside>

			{settingsOpen && (
				<AgentSettingsDialog
					open
					onOpenChange={({ open }) => setSettingsOpen(open)}
					onConnectionChange={({ provider: changedProvider, connected }) => {
						setConnectedProviders((current) => ({
							...current,
							[changedProvider]: connected,
						}));
						clearError();
					}}
				/>
			)}
			<AgentContextPreviewDialog
				open={contextPreviewOpen}
				onOpenChange={({ open }) => setContextPreviewOpen(open)}
				context={contextPreview}
			/>
		</>
	);
}
