"use client";

import { ClipboardCopy, ScanEye, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { EditorAgentContext } from "@/ai/editor-context-schema";
import { Button } from "@/components/ui/button";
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

interface AgentContextPreviewDialogProps {
	open: boolean;
	onOpenChange: ({ open }: { open: boolean }) => void;
	context: EditorAgentContext | null;
}

export function AgentContextPreviewDialog({
	open,
	onOpenChange,
	context,
}: AgentContextPreviewDialogProps) {
	const contextJson = context ? JSON.stringify(context, null, 2) : "";

	const copyContext = async () => {
		if (!contextJson) {
			return;
		}
		try {
			await navigator.clipboard.writeText(contextJson);
			toast.success("Director context copied");
		} catch {
			toast.error("The browser could not copy Director context.");
		}
	};

	return (
		<Dialog
			open={open}
			onOpenChange={(nextOpen) => onOpenChange({ open: nextOpen })}
		>
			<DialogContent className="max-h-[85vh] max-w-3xl grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden border-cyan-400/20 bg-[#08091a]">
				<DialogHeader>
					<div className="flex items-center gap-3">
						<div className="flex size-9 items-center justify-center rounded-md border border-cyan-400/30 bg-cyan-400/10 text-cyan-300">
							<ScanEye className="size-4" />
						</div>
						<div>
							<DialogTitle>Context sent on the next message</DialogTitle>
							<DialogDescription>
								A fresh snapshot is built for every request.
							</DialogDescription>
						</div>
					</div>
				</DialogHeader>

				<DialogBody className="scrollbar-thin overflow-y-auto">
					<div className="mb-3 flex gap-2 rounded-md border border-emerald-400/20 bg-emerald-400/5 p-3 text-xs text-emerald-100/80">
						<ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-300" />
						<p>
							This contains metadata and text, never raw audio, video, image
							bytes, blob URLs, or thumbnails. Treat names, captions, notes, and
							diagnostics as potentially sensitive.
						</p>
					</div>
					<pre className="scrollbar-thin max-h-[55vh] overflow-auto rounded-md border border-white/10 bg-black/25 p-4 font-mono text-[10px] leading-relaxed text-foreground/80">
						{contextJson || "No editor context is available."}
					</pre>
				</DialogBody>

				<DialogFooter>
					<Button
						variant="outline"
						disabled={!contextJson}
						onClick={() => void copyContext()}
					>
						<ClipboardCopy className="size-4" /> Copy JSON
					</Button>
					<DialogClose asChild>
						<Button>Done</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
