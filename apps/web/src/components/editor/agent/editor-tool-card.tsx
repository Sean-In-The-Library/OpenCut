"use client";

import { useState } from "react";
import type { ToolUIPart } from "ai";
import {
	Check,
	CheckCircle,
	Clock,
	MinusCircle,
	ShieldAlert,
	X,
	XCircle,
} from "lucide-react";
import {
	Tool,
	ToolContent,
	ToolHeader,
	ToolInput,
	ToolOutput,
} from "@/components/ai-elements/tool";
import { Button } from "@/components/ui/button";
import {
	EDITOR_TOOL_TITLES,
	editorToolResultSchema,
	getEditorToolName,
} from "@/ai/editor-tools";
import { summarizeEditorToolProposal } from "@/ai/editor-tool-executor";
import { cn } from "@/utils/ui";

export interface EditorToolDecision {
	toolName: string;
	toolCallId: string;
	input: unknown;
	approved: boolean;
}

interface EditorToolCardProps {
	part: ToolUIPart;
	onDecision: ({ decision }: { decision: EditorToolDecision }) => Promise<void>;
}

export function EditorToolCard({ part, onDecision }: EditorToolCardProps) {
	const [isResolving, setIsResolving] = useState(false);
	const toolName = part.type.slice("tool-".length);
	const knownToolName = getEditorToolName({ value: toolName });
	const title = knownToolName ? EDITOR_TOOL_TITLES[knownToolName] : toolName;
	const isDestructive = toolName === "delete_elements";
	const canDecide = part.state === "input-available";
	const output = "output" in part ? part.output : undefined;
	const errorText = "errorText" in part ? part.errorText : undefined;
	const parsedOutput = editorToolResultSchema.safeParse(output);
	const wasSkipped = parsedOutput.success && parsedOutput.data.skipped === true;
	const shouldAutoOpen = canDecide || part.state === "output-error";
	const [openState, setOpenState] = useState({
		partState: part.state,
		open: shouldAutoOpen,
	});
	const isOpen =
		shouldAutoOpen && openState.partState !== part.state
			? true
			: openState.open;
	const statusPresentation = (() => {
		if (isResolving) {
			return {
				label: "Applying",
				icon: <Clock className="size-4 animate-pulse text-cyan-300" />,
			};
		}
		if (part.state === "input-available") {
			return {
				label: "Awaiting approval",
				icon: <Clock className="size-4 text-cyan-300" />,
			};
		}
		if (part.state === "output-denied" || wasSkipped) {
			return {
				label: "Skipped",
				icon: <MinusCircle className="size-4 text-muted-foreground" />,
			};
		}
		if (
			part.state === "output-error" ||
			(parsedOutput.success && !parsedOutput.data.ok)
		) {
			return {
				label: "Failed",
				icon: <XCircle className="size-4 text-destructive" />,
			};
		}
		if (part.state === "output-available" && parsedOutput.success) {
			return {
				label: "Applied",
				icon: <CheckCircle className="size-4 text-emerald-400" />,
			};
		}
		return undefined;
	})();

	const decide = async ({ approved }: { approved: boolean }) => {
		if (!canDecide || isResolving) {
			return;
		}
		setIsResolving(true);
		try {
			await onDecision({
				decision: {
					toolName,
					toolCallId: part.toolCallId,
					input: part.input,
					approved,
				},
			});
		} finally {
			setIsResolving(false);
		}
	};

	return (
		<Tool
			open={isOpen}
			onOpenChange={(open) => setOpenState({ partState: part.state, open })}
			className={cn(
				"overflow-hidden border-white/10 bg-white/[0.025]",
				canDecide && "border-cyan-400/25",
				isDestructive && canDecide && "border-destructive/40",
			)}
		>
			<ToolHeader
				title={title}
				type={part.type}
				state={part.state}
				statusLabel={statusPresentation?.label}
				statusIcon={statusPresentation?.icon}
			/>
			<ToolContent className="border-t border-white/10 pt-3">
				<p className="text-xs leading-relaxed text-muted-foreground">
					{summarizeEditorToolProposal({ toolName, input: part.input })}
				</p>

				{canDecide && (
					<div
						className={cn(
							"flex gap-2 rounded-md border border-cyan-400/15 bg-cyan-400/5 p-2",
							isDestructive && "border-destructive/20 bg-destructive/5",
						)}
					>
						<ShieldAlert
							className={cn(
								"mt-1 size-3.5 shrink-0 text-cyan-300",
								isDestructive && "text-destructive",
							)}
						/>
						<div className="flex-1">
							<p className="mb-2 text-[11px] text-foreground/80">
								Nothing changes until you approve. Applied edits use
								OpenCut&apos;s standard Undo history.
							</p>
							<div className="flex gap-2">
								<Button
									size="sm"
									variant={isDestructive ? "destructive" : "default"}
									disabled={isResolving}
									onClick={() => void decide({ approved: true })}
								>
									<Check className="size-3.5" /> Apply
								</Button>
								<Button
									size="sm"
									variant="outline"
									disabled={isResolving}
									onClick={() => void decide({ approved: false })}
								>
									<X className="size-3.5" /> Skip
								</Button>
							</div>
						</div>
					</div>
				)}

				<ToolInput input={part.input} />
				<ToolOutput output={output} errorText={errorText} />
			</ToolContent>
		</Tool>
	);
}
