"use client";

import { useEffect, useState } from "react";
import { Power } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	AlertDialog,
	AlertDialogAction,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { cn } from "@/utils/ui";

type DesktopQuitButtonProps = {
	beforeQuit?: () => Promise<void>;
	className?: string;
	compact?: boolean;
};

export function DesktopQuitButton({
	beforeQuit,
	className,
	compact = false,
}: DesktopQuitButtonProps) {
	const [sessionToken, setSessionToken] = useState<string | null>(null);
	const [isOpen, setIsOpen] = useState(false);
	const [isQuitting, setIsQuitting] = useState(false);
	const [isQuitComplete, setIsQuitComplete] = useState(false);

	useEffect(() => {
		const abortController = new AbortController();

		void fetch("/api/desktop/status", {
			method: "POST",
			cache: "no-store",
			signal: abortController.signal,
		})
			.then(async (response) => {
				if (!response.ok) return;
				const status: unknown = await response.json();
				if (
					typeof status === "object" &&
					status !== null &&
					"canQuit" in status &&
					status.canQuit === true &&
					"sessionToken" in status &&
					typeof status.sessionToken === "string"
				) {
					setSessionToken(status.sessionToken);
				}
			})
			.catch(() => {
				// A normal browser/server session intentionally has no desktop controls.
			});

		return () => abortController.abort();
	}, []);

	if (!sessionToken) return null;

	const handleQuit = async () => {
		if (isQuitting) return;
		setIsQuitting(true);

		try {
			await beforeQuit?.();

			const response = await fetch("/api/desktop/quit", {
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-OpenCut-Desktop-Token": sessionToken,
				},
				body: "{}",
			});

			if (!response.ok)
				throw new Error("The local shutdown request was rejected.");

			toast.success("Sean // Cut is shutting down", {
				description:
					"Your project is saved. You can launch it again from the desktop.",
			});

			window.setTimeout(() => {
				window.close();
				window.setTimeout(() => {
					if (!window.closed) setIsQuitComplete(true);
				}, 250);
			}, 150);
		} catch (error) {
			setIsQuitting(false);
			toast.error("Could not quit Sean // Cut", {
				description:
					error instanceof Error ? error.message : "Please try again.",
			});
		}
	};

	return (
		<AlertDialog
			open={isOpen}
			onOpenChange={(open) => {
				if (!isQuitting && !isQuitComplete) setIsOpen(open);
			}}
		>
			<AlertDialogTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					className={cn(
						"gap-2 font-mono text-[10px] uppercase tracking-wider text-fuchsia-100/75 hover:bg-fuchsia-400/10 hover:text-fuchsia-100",
						className,
					)}
					aria-label="Quit Sean Cut"
				>
					<Power className="size-3.5" />
					{!compact && <span>Quit</span>}
				</Button>
			</AlertDialogTrigger>
			<AlertDialogContent className="border-fuchsia-400/20 bg-[#090a18] shadow-[0_0_70px_rgba(217,70,239,0.12)]">
				<AlertDialogHeader>
					<AlertDialogTitle>
						{isQuitComplete
							? "Sean // Cut is ready to close"
							: "Quit Sean // Cut?"}
					</AlertDialogTitle>
					<AlertDialogDescription>
						{isQuitComplete
							? "Your project is saved and the local server is shutting down. You can close this window now."
							: "Your current project will be saved before the editor and its local server close."}
					</AlertDialogDescription>
				</AlertDialogHeader>
				<AlertDialogFooter>
					{!isQuitComplete && (
						<AlertDialogCancel disabled={isQuitting}>
							Keep editing
						</AlertDialogCancel>
					)}
					<AlertDialogAction
						onClick={(event) => {
							event.preventDefault();
							if (isQuitComplete) {
								window.close();
								return;
							}
							void handleQuit();
						}}
						disabled={isQuitting && !isQuitComplete}
						className="bg-fuchsia-500 text-white hover:bg-fuchsia-400"
					>
						{isQuitComplete
							? "Close window"
							: isQuitting
								? "Saving…"
								: "Save and quit"}
					</AlertDialogAction>
				</AlertDialogFooter>
			</AlertDialogContent>
		</AlertDialog>
	);
}
