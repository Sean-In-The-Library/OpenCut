"use client";

import type { ChatStatus } from "ai";
import { memo, type ComponentProps } from "react";
import { defaultUrlTransform, type UrlTransform } from "streamdown";
import {
	Message,
	MessageContent,
	MessageResponse,
} from "@/components/ai-elements/message";
import {
	Reasoning,
	ReasoningContent,
	ReasoningTrigger,
} from "@/components/ai-elements/reasoning";
import {
	EditorToolCard,
	type EditorToolDecision,
} from "@/components/editor/agent/editor-tool-card";
import type { EditorAgentUIMessage } from "@/ai/editor-tools";

const directorMarkdownPlugins = {};

function BlockedExternalImage({ alt }: ComponentProps<"img">) {
	return (
		<span className="inline-flex rounded border border-caution/25 bg-caution/5 px-2 py-1 font-mono text-[10px] text-caution">
			External image blocked{alt ? `: ${alt}` : ""}
		</span>
	);
}

const directorMarkdownComponents = {
	img: BlockedExternalImage,
};

const directorUrlTransform: UrlTransform = (...[url, key, node]) =>
	key === "src" ? null : defaultUrlTransform(url, key, node);

interface AgentMessageProps {
	message: EditorAgentUIMessage;
	status: ChatStatus;
	onToolDecision: ({
		decision,
	}: {
		decision: EditorToolDecision;
	}) => Promise<void>;
}

export const AgentMessage = memo(function AgentMessage({
	message,
	status,
	onToolDecision,
}: AgentMessageProps) {
	return (
		<Message from={message.role}>
			<MessageContent>
				{message.parts.map((part, index) => {
					const key = `${message.id}-${part.type}-${index}`;
					if (part.type === "text") {
						return (
							<MessageResponse
								key={key}
								isAnimating={part.state === "streaming"}
								components={directorMarkdownComponents}
								plugins={directorMarkdownPlugins}
								skipHtml
								urlTransform={directorUrlTransform}
							>
								{part.text}
							</MessageResponse>
						);
					}

					if (part.type === "reasoning") {
						return (
							<Reasoning
								key={key}
								isStreaming={
									status === "streaming" && part.state === "streaming"
								}
							>
								<ReasoningTrigger />
								<ReasoningContent>{part.text}</ReasoningContent>
							</Reasoning>
						);
					}

					if (
						part.type === "tool-add_text_overlay" ||
						part.type === "tool-update_elements" ||
						part.type === "tool-delete_elements" ||
						part.type === "tool-split_elements" ||
						part.type === "tool-move_elements" ||
						part.type === "tool-set_canvas_format" ||
						part.type === "tool-navigate_editor"
					) {
						return (
							<EditorToolCard
								key={part.toolCallId}
								part={part}
								onDecision={onToolDecision}
							/>
						);
					}

					return null;
				})}
			</MessageContent>
		</Message>
	);
});
