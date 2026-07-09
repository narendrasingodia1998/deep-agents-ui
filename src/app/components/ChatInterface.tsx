"use client";

import React, {
  useState,
  useRef,
  useCallback,
  useMemo,
  FormEvent,
  Fragment,
} from "react";
import { Button } from "@/components/ui/button";
import {
  Square,
  ArrowUp,
  CheckCircle,
  Clock,
  Circle,
  FileIcon,
  Play,
} from "lucide-react";
import { ChatMessage } from "@/app/components/ChatMessage";
import type {
  TodoItem,
  ToolCall,
  ActionRequest,
  ReviewConfig,
  ToolApprovalInterruptData,
} from "@/app/types/types";
import { Assistant, Message } from "@langchain/langgraph-sdk";
import { extractStringFromMessageContent } from "@/app/utils/utils";
import { useChatContext } from "@/providers/ChatProvider";
import { cn } from "@/lib/utils";
import { useStickToBottom } from "use-stick-to-bottom";
import { FilesPopover } from "@/app/components/TasksFilesSidebar";
import { ToolApprovalInterrupt } from "@/app/components/ToolApprovalInterrupt";

interface ChatInterfaceProps {
  assistant: Assistant | null;
}

const getStatusIcon = (status: TodoItem["status"], className?: string) => {
  switch (status) {
    case "completed":
      return (
        <CheckCircle
          size={16}
          className={cn("text-success/80", className)}
        />
      );
    case "in_progress":
      return (
        <Clock
          size={16}
          className={cn("text-warning/80", className)}
        />
      );
    default:
      return (
        <Circle
          size={16}
          className={cn("text-tertiary/70", className)}
        />
      );
  }
};

const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

const parseHumanInterrupt = (
  value: Record<string, unknown>
): ToolApprovalInterruptData | null => {
  const actionRequest = value["action_request"];
  const config = value["config"];

  if (!isObject(actionRequest) || !isObject(config)) {
    return null;
  }

  const actionName =
    typeof actionRequest["action"] === "string"
      ? actionRequest["action"]
      : typeof actionRequest["name"] === "string"
        ? actionRequest["name"]
        : "unknown";

  const allowedDecisions: string[] = [];
  if (config["allow_accept"] === true) allowedDecisions.push("approve");
  if (config["allow_edit"] === true) allowedDecisions.push("edit");
  if (config["allow_respond"] === true) allowedDecisions.push("respond");
  if (config["allow_ignore"] === true) allowedDecisions.push("ignore");

  return {
    schema: "agent_inbox",
    action_requests: [
      {
        name: actionName,
        originalActionName:
          typeof actionRequest["action"] === "string"
            ? actionRequest["action"]
            : actionName,
        args: isObject(actionRequest["args"])
          ? (actionRequest["args"] as Record<string, unknown>)
          : {},
        description:
          typeof value["description"] === "string"
            ? value["description"]
            : undefined,
      },
    ],
    review_configs: [
      {
        actionName,
        allowedDecisions,
        schema: "agent_inbox",
      },
    ],
  };
};

const findToolApprovalInterruptData = (
  value: unknown
): ToolApprovalInterruptData | null => {
  if (isObject(value)) {
    const topLevelResult = parseHumanInterrupt(value);
    if (topLevelResult) return topLevelResult;
  }

  const queue: unknown[] = [value];
  const visited = new Set<unknown>();

  while (queue.length > 0) {
    const currentValue = queue.shift();
    if (currentValue == null || visited.has(currentValue)) {
      continue;
    }

    visited.add(currentValue);

    if (Array.isArray(currentValue)) {
      queue.push(...currentValue);
      continue;
    }

    if (!isObject(currentValue)) {
      continue;
    }

    const nestedResult = parseHumanInterrupt(currentValue);
    if (nestedResult) return nestedResult;

    const actionRequests = currentValue["action_requests"];
    const reviewConfigs = currentValue["review_configs"];

    if (Array.isArray(actionRequests) || Array.isArray(reviewConfigs)) {
      return {
        schema: "review",
        action_requests: Array.isArray(actionRequests)
          ? (actionRequests as ActionRequest[])
          : [],
        review_configs: Array.isArray(reviewConfigs)
          ? (reviewConfigs as ReviewConfig[])
          : undefined,
      };
    }

    queue.push(...Object.values(currentValue));
  }

  return null;
};

export const ChatInterface = React.memo<ChatInterfaceProps>(({ assistant }) => {
  const [metaOpen, setMetaOpen] = useState<"tasks" | "files" | null>(null);
  const tasksContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [input, setInput] = useState("");
  const { scrollRef, contentRef } = useStickToBottom();

  const {
    stream,
    messages,
    todos,
    files,
    ui,
    setFiles,
    isLoading,
    isThreadLoading,
    interrupt,
    threadStatus,
    sendMessage,
    continueStream,
    stopStream,
    resumeInterrupt,
  } = useChatContext();

  const submitDisabled = isLoading || !assistant;

  const processedMessages = useMemo(() => {
    const messageMap = new Map<
      string,
      { message: Message; toolCalls: ToolCall[] }
    >();

    messages.forEach((message: Message) => {
      if (message.type === "ai") {
        const toolCallsInMessage: Array<{
          id?: string;
          function?: { name?: string; arguments?: unknown };
          name?: string;
          type?: string;
          args?: unknown;
          input?: unknown;
        }> = [];

        if (
          message.additional_kwargs?.tool_calls &&
          Array.isArray(message.additional_kwargs.tool_calls)
        ) {
          toolCallsInMessage.push(...message.additional_kwargs.tool_calls);
        } else if (message.tool_calls && Array.isArray(message.tool_calls)) {
          toolCallsInMessage.push(
            ...message.tool_calls.filter(
              (toolCall: { name?: string }) => toolCall.name !== ""
            )
          );
        } else if (Array.isArray(message.content)) {
          const toolUseBlocks = message.content.filter(
            (block: { type?: string }) => block.type === "tool_use"
          );
          toolCallsInMessage.push(...toolUseBlocks);
        }

        const toolCallsWithStatus = toolCallsInMessage.map(
          (toolCall: {
            id?: string;
            function?: { name?: string; arguments?: unknown };
            name?: string;
            type?: string;
            args?: unknown;
            input?: unknown;
          }) => {
            const name =
              toolCall.function?.name ||
              toolCall.name ||
              toolCall.type ||
              "unknown";
            const args =
              toolCall.function?.arguments ||
              toolCall.args ||
              toolCall.input ||
              {};

            return {
              id: toolCall.id || `tool-${Math.random()}`,
              name,
              args,
              status: interrupt ? "interrupted" : ("pending" as const),
            } as ToolCall;
          }
        );

        messageMap.set(message.id!, {
          message,
          toolCalls: toolCallsWithStatus,
        });
      } else if (message.type === "tool") {
        const toolCallId = message.tool_call_id;
        if (!toolCallId) {
          return;
        }

        for (const [, data] of messageMap.entries()) {
          const toolCallIndex = data.toolCalls.findIndex(
            (toolCall: ToolCall) => toolCall.id === toolCallId
          );

          if (toolCallIndex === -1) {
            continue;
          }

          data.toolCalls[toolCallIndex] = {
            ...data.toolCalls[toolCallIndex],
            status: "completed" as const,
            result: extractStringFromMessageContent(message),
          };
          break;
        }
      } else if (message.type === "human") {
        messageMap.set(message.id!, {
          message,
          toolCalls: [],
        });
      }
    });

    const processedArray = Array.from(messageMap.values());
    return processedArray.map((data, index) => {
      const prevMessage = index > 0 ? processedArray[index - 1].message : null;
      return {
        ...data,
        showAvatar: data.message.type !== prevMessage?.type,
      };
    });
  }, [messages, interrupt]);

  const groupedTodos = {
    in_progress: todos.filter((todo) => todo.status === "in_progress"),
    pending: todos.filter((todo) => todo.status === "pending"),
    completed: todos.filter((todo) => todo.status === "completed"),
  };

  const hasTasks = todos.length > 0;
  const hasFiles = Object.keys(files).length > 0;

  const toolApprovalInterrupt = useMemo(() => {
    return findToolApprovalInterruptData(interrupt?.value);
  }, [interrupt]);

  const genericInterruptPrompt = useMemo(() => {
    if (toolApprovalInterrupt) {
      return null;
    }

    const interruptValue = interrupt?.value;
    if (typeof interruptValue === "string" && interruptValue.trim() !== "") {
      return interruptValue;
    }

    if (!isObject(interruptValue)) {
      return null;
    }

    const promptCandidates = [
      interruptValue["message"],
      interruptValue["prompt"],
      interruptValue["description"],
    ];

    for (const candidate of promptCandidates) {
      if (typeof candidate === "string" && candidate.trim() !== "") {
        return candidate;
      }
    }

    return null;
  }, [interrupt, toolApprovalInterrupt]);

  const actionRequestsMap = useMemo(() => {
    const actionRequests = toolApprovalInterrupt?.action_requests ?? [];
    return new Map(actionRequests.map((actionRequest) => [actionRequest.name, actionRequest]));
  }, [toolApprovalInterrupt]);

  const reviewConfigsMap = useMemo(() => {
    const reviewConfigs = toolApprovalInterrupt?.review_configs ?? [];
    return new Map(reviewConfigs.map((reviewConfig) => [reviewConfig.actionName, reviewConfig]));
  }, [toolApprovalInterrupt]);

  const hasToolApprovalInterrupt = actionRequestsMap.size > 0;
  const hasInterrupt = interrupt !== undefined;

  const hasVisibleInterruptToolCall = useMemo(() => {
    if (actionRequestsMap.size === 0) {
      return false;
    }

    const actionRequestNames = new Set(actionRequestsMap.keys());
    return processedMessages.some((processedMessage) => {
      return processedMessage.toolCalls.some((toolCall) => {
        return actionRequestNames.has(toolCall.name);
      });
    });
  }, [actionRequestsMap, processedMessages]);

  const standaloneInterruptActionRequest = actionRequestsMap.values().next()
    .value as ActionRequest | undefined;

  const standaloneInterruptReviewConfig = standaloneInterruptActionRequest
    ? reviewConfigsMap.get(standaloneInterruptActionRequest.name)
    : undefined;

  const showStandaloneToolApproval =
    !isLoading &&
    hasToolApprovalInterrupt &&
    hasVisibleInterruptToolCall === false &&
    standaloneInterruptActionRequest !== undefined;

  const showInterruptedActions =
    !isLoading &&
    hasToolApprovalInterrupt === false &&
    genericInterruptPrompt == null &&
    (threadStatus === "interrupted" || hasInterrupt);

  const handleSubmit = useCallback(
    (e?: FormEvent) => {
      if (e) {
        e.preventDefault();
      }

      const messageText = input.trim();
      if (!messageText || isLoading || !assistant) {
        return;
      }

      if (interrupt && !toolApprovalInterrupt) {
        resumeInterrupt(messageText);
        setInput("");
        return;
      }

      sendMessage(messageText);
      setInput("");
    },
    [
      assistant,
      input,
      interrupt,
      isLoading,
      resumeInterrupt,
      sendMessage,
      toolApprovalInterrupt,
    ]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (submitDisabled) return;
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit, submitDisabled]
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div
        className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
        ref={scrollRef}
      >
        <div
          className="mx-auto w-full max-w-[1024px] px-6 pb-6 pt-4"
          ref={contentRef}
        >
          {isThreadLoading ? (
            <div className="flex items-center justify-center p-8">
              <p className="text-muted-foreground">Loading...</p>
            </div>
          ) : (
            <>
              {processedMessages.map((data, index) => {
                const messageUi = ui?.filter(
                  (uiItem: any) => uiItem.metadata?.message_id === data.message.id
                );
                const isLastMessage = index === processedMessages.length - 1;

                return (
                  <ChatMessage
                    key={data.message.id}
                    message={data.message}
                    toolCalls={data.toolCalls}
                    isLoading={isLoading}
                    actionRequestsMap={
                      isLastMessage ? actionRequestsMap : undefined
                    }
                    reviewConfigsMap={
                      isLastMessage ? reviewConfigsMap : undefined
                    }
                    ui={messageUi}
                    stream={stream}
                    onResumeInterrupt={resumeInterrupt}
                    graphId={assistant?.graph_id}
                  />
                );
              })}
            </>
          )}
        </div>
      </div>

      <div className="flex-shrink-0 bg-background">
        <div
          className={cn(
            "mx-4 mb-6 flex flex-shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-background",
            "mx-auto w-[calc(100%-32px)] max-w-[1024px] transition-colors duration-200 ease-in-out"
          )}
        >
          {(hasTasks || hasFiles) && (
            <div className="flex max-h-72 flex-col overflow-y-auto border-b border-border bg-sidebar empty:hidden">
              {!metaOpen && (
                <>
                  {(() => {
                    const activeTask = todos.find(
                      (todo) => todo.status === "in_progress"
                    );

                    const totalTasks = todos.length;
                    const remainingTasks =
                      totalTasks - groupedTodos.pending.length;
                    const isCompleted = totalTasks === remainingTasks;

                    const tasksTrigger = (() => {
                      if (!hasTasks) return null;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setMetaOpen((prev) =>
                              prev === "tasks" ? null : "tasks"
                            )
                          }
                          className="grid w-full cursor-pointer grid-cols-[auto_auto_1fr] items-center gap-3 px-[18px] py-3 text-left"
                          aria-expanded={metaOpen === "tasks"}
                        >
                          {(() => {
                            if (isCompleted) {
                              return [
                                <CheckCircle
                                  key="icon"
                                  size={16}
                                  className="text-success/80"
                                />,
                                <span
                                  key="label"
                                  className="ml-[1px] min-w-0 truncate text-sm"
                                >
                                  All tasks completed
                                </span>,
                              ];
                            }

                            if (activeTask != null) {
                              return [
                                <div key="icon">
                                  {getStatusIcon(activeTask.status)}
                                </div>,
                                <span
                                  key="label"
                                  className="ml-[1px] min-w-0 truncate text-sm"
                                >
                                  Task{" "}
                                  {totalTasks - groupedTodos.pending.length} of{" "}
                                  {totalTasks}
                                </span>,
                                <span
                                  key="content"
                                  className="min-w-0 gap-2 truncate text-sm text-muted-foreground"
                                >
                                  {activeTask.content}
                                </span>,
                              ];
                            }

                            return [
                              <Circle
                                key="icon"
                                size={16}
                                className="text-tertiary/70"
                              />,
                              <span
                                key="label"
                                className="ml-[1px] min-w-0 truncate text-sm"
                              >
                                Task {totalTasks - groupedTodos.pending.length}{" "}
                                of {totalTasks}
                              </span>,
                            ];
                          })()}
                        </button>
                      );
                    })();

                    const filesTrigger = (() => {
                      if (!hasFiles) return null;
                      return (
                        <button
                          type="button"
                          onClick={() =>
                            setMetaOpen((prev) =>
                              prev === "files" ? null : "files"
                            )
                          }
                          className="flex flex-shrink-0 cursor-pointer items-center gap-2 px-[18px] py-3 text-left text-sm"
                          aria-expanded={metaOpen === "files"}
                        >
                          <FileIcon size={16} />
                          Files (State)
                          <span className="h-4 min-w-4 rounded-full bg-[#2F6868] px-0.5 text-center text-[10px] leading-[16px] text-white">
                            {Object.keys(files).length}
                          </span>
                        </button>
                      );
                    })();

                    return (
                      <div className="grid grid-cols-[1fr_auto_auto] items-center">
                        {tasksTrigger}
                        {filesTrigger}
                      </div>
                    );
                  })()}
                </>
              )}

              {metaOpen && (
                <>
                  <div className="sticky top-0 flex items-stretch bg-sidebar text-sm">
                    {hasTasks && (
                      <button
                        type="button"
                        className="py-3 pr-4 first:pl-[18px] aria-expanded:font-semibold"
                        onClick={() =>
                          setMetaOpen((prev) =>
                            prev === "tasks" ? null : "tasks"
                          )
                        }
                        aria-expanded={metaOpen === "tasks"}
                      >
                        Tasks
                      </button>
                    )}
                    {hasFiles && (
                      <button
                        type="button"
                        className="inline-flex items-center gap-2 py-3 pr-4 first:pl-[18px] aria-expanded:font-semibold"
                        onClick={() =>
                          setMetaOpen((prev) =>
                            prev === "files" ? null : "files"
                          )
                        }
                        aria-expanded={metaOpen === "files"}
                      >
                        Files (State)
                        <span className="h-4 min-w-4 rounded-full bg-[#2F6868] px-0.5 text-center text-[10px] leading-[16px] text-white">
                          {Object.keys(files).length}
                        </span>
                      </button>
                    )}
                    <button
                      aria-label="Close"
                      className="flex-1"
                      onClick={() => setMetaOpen(null)}
                    />
                  </div>
                  <div
                    ref={tasksContainerRef}
                    className="px-[18px]"
                  >
                    {metaOpen === "tasks" &&
                      Object.entries(groupedTodos)
                        .filter(([_, todoList]) => todoList.length > 0)
                        .map(([status, todoList]) => (
                          <div
                            key={status}
                            className="mb-4"
                          >
                            <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-tertiary">
                              {
                                {
                                  pending: "Pending",
                                  in_progress: "In Progress",
                                  completed: "Completed",
                                }[status]
                              }
                            </h3>
                            <div className="grid grid-cols-[auto_1fr] gap-3 rounded-sm p-1 pl-0 text-sm">
                              {todoList.map((todo, index) => (
                                <Fragment key={`${status}_${todo.id}_${index}`}>
                                  {getStatusIcon(todo.status, "mt-0.5")}
                                  <span className="break-words text-inherit">
                                    {todo.content}
                                  </span>
                                </Fragment>
                              ))}
                            </div>
                          </div>
                        ))}

                    {metaOpen === "files" && (
                      <div className="mb-6">
                        <FilesPopover
                          files={files}
                          setFiles={setFiles}
                          editDisabled={
                            isLoading === true || interrupt !== undefined
                          }
                        />
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {showStandaloneToolApproval && standaloneInterruptActionRequest && (
            <div className="border-t border-border px-[18px] py-4">
              <ToolApprovalInterrupt
                actionRequest={standaloneInterruptActionRequest}
                reviewConfig={standaloneInterruptReviewConfig}
                onResume={resumeInterrupt}
                isLoading={isLoading}
              />
            </div>
          )}

          {genericInterruptPrompt && !isLoading && (
            <div className="border-t border-border px-[18px] py-3 text-sm">
              <p className="font-medium text-foreground">Input required</p>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                {genericInterruptPrompt}
              </p>
              {(() => {
                const interruptValue = interrupt?.value;
                if (interruptValue != null && typeof interruptValue === "object") {
                  return (
                    <details className="mt-2">
                      <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                        View interrupt data
                      </summary>
                      <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded-sm border border-border bg-muted/40 p-2 font-mono text-xs text-muted-foreground">
                        {JSON.stringify(interruptValue, null, 2)}
                      </pre>
                    </details>
                  );
                }
                return null;
              })()}
            </div>
          )}

          {showInterruptedActions && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-[18px] py-3 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-foreground">Run interrupted</p>
                <p className="text-muted-foreground">
                  Continue from the latest checkpoint or send a new message.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => continueStream()}
                className="flex-shrink-0"
              >
                <Play size={14} />
                <span>Continue</span>
              </Button>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex flex-col"
          >
            <textarea
              ref={textareaRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                isLoading
                  ? "Running..."
                  : genericInterruptPrompt
                    ? "Reply to continue..."
                    : "Write your message..."
              }
              className="font-inherit field-sizing-content flex-1 resize-none border-0 bg-transparent px-[18px] pb-[13px] pt-[14px] text-sm leading-7 text-primary outline-none placeholder:text-tertiary"
              rows={1}
            />
            <div className="flex justify-between gap-2 p-3">
              <div className="flex justify-end gap-2">
                <Button
                  type={isLoading ? "button" : "submit"}
                  variant={isLoading ? "destructive" : "default"}
                  onClick={isLoading ? stopStream : handleSubmit}
                  disabled={!isLoading && (submitDisabled || !input.trim())}
                >
                  {isLoading ? (
                    <>
                      <Square size={14} />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <ArrowUp size={18} />
                      <span>{genericInterruptPrompt ? "Resume" : "Send"}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
});

ChatInterface.displayName = "ChatInterface";
