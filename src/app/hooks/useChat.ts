"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStream } from "@langchain/langgraph-sdk/react";
import {
  type Message,
  type Assistant,
  type Checkpoint,
  type Interrupt,
  type Thread as LangGraphThread,
} from "@langchain/langgraph-sdk";
import { v4 as uuidv4 } from "uuid";
import type { UseStreamThread } from "@langchain/langgraph-sdk/react";
import type { TodoItem } from "@/app/types/types";
import { useClient } from "@/providers/ClientProvider";
import { useQueryState } from "nuqs";

export type StateType = {
  messages: Message[];
  todos: TodoItem[];
  files: Record<string, string>;
  email?: {
    id?: string;
    subject?: string;
    page_content?: string;
  };
  ui?: any;
};

const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

const isInterrupt = (value: unknown): value is Interrupt => {
  if (!isObject(value)) {
    return false;
  }

  return (
    "value" in value ||
    "id" in value ||
    "ns" in value ||
    "resumable" in value ||
    "when" in value
  );
};

const searchTaskForInterrupt = (task: unknown): Interrupt | undefined => {
  if (!isObject(task)) return undefined;

  if (Array.isArray(task.interrupts)) {
    for (let i = task.interrupts.length - 1; i >= 0; i -= 1) {
      if (isInterrupt(task.interrupts[i])) {
        return task.interrupts[i];
      }
    }
  }

  if (Array.isArray(task.tasks)) {
    for (let i = task.tasks.length - 1; i >= 0; i -= 1) {
      const found = searchTaskForInterrupt(task.tasks[i]);
      if (found) return found;
    }
  }

  return undefined;
};

const extractLatestInterruptFromTasks = (tasks: unknown): Interrupt | undefined => {
  if (!Array.isArray(tasks)) {
    return undefined;
  }

  for (let taskIndex = tasks.length - 1; taskIndex >= 0; taskIndex -= 1) {
    const found = searchTaskForInterrupt(tasks[taskIndex]);
    if (found) return found;
  }

  return undefined;
};

const extractLatestInterruptFromHistory = (
  history: unknown
): Interrupt | undefined => {
  if (!Array.isArray(history)) {
    return undefined;
  }

  for (let stateIndex = history.length - 1; stateIndex >= 0; stateIndex -= 1) {
    const state = history[stateIndex];
    if (!isObject(state)) {
      continue;
    }

    const interrupt = extractLatestInterruptFromTasks(state.tasks);
    if (interrupt) {
      return interrupt;
    }
  }

  return undefined;
};

export function useChat({
  activeAssistant,
  onHistoryRevalidate,
  thread,
}: {
  activeAssistant: Assistant | null;
  onHistoryRevalidate?: () => void;
  thread?: UseStreamThread<StateType>;
}) {
  const [threadId, setThreadId] = useQueryState("threadId");
  const client = useClient();
  const [threadStatus, setThreadStatus] = useState<
    LangGraphThread["status"] | null
  >(null);
  const [persistedInterrupt, setPersistedInterrupt] = useState<
    Interrupt | undefined
  >(undefined);
  const activeRunRef = useRef<{
    runId: string | null;
    threadId: string | null;
  }>({
    runId: null,
    threadId: threadId ?? null,
  });

  const refreshThreadState = useCallback(
    async (targetThreadId?: string | null) => {
      if (!targetThreadId) {
        setThreadStatus(null);
        setPersistedInterrupt(undefined);
        return;
      }

      try {
        const currentThread = await client.threads.get(targetThreadId);
        setThreadStatus(currentThread.status);

        const flattenedInterrupts = Object.values(
          currentThread.interrupts ?? {}
        )
          .flat()
          .filter(isInterrupt);

        let latestInterrupt = flattenedInterrupts.at(-1);

        if (!latestInterrupt && currentThread.status === "interrupted") {
          const currentState = await client.threads.getState(targetThreadId);
          latestInterrupt = extractLatestInterruptFromTasks(currentState.tasks);

          if (!latestInterrupt && isObject(currentState.values)) {
            const values = currentState.values as Record<string, unknown>;
            latestInterrupt = extractLatestInterruptFromTasks(values["tasks"]);
          }
        }

        if (!latestInterrupt && currentThread.status === "interrupted") {
          const history = await client.threads.getHistory(targetThreadId, {
            limit: 20,
          });
          latestInterrupt = extractLatestInterruptFromHistory(history);
        }

        setPersistedInterrupt(latestInterrupt);
      } catch (error) {
        console.error("Failed to refresh thread state:", error);
      }
    },
    [client]
  );

  useEffect(() => {
    activeRunRef.current.threadId = threadId ?? null;
    void refreshThreadState(threadId);
  }, [refreshThreadState, threadId]);

  const stream = useStream<StateType>({
    assistantId: activeAssistant?.assistant_id || "",
    client: client ?? undefined,
    reconnectOnMount: true,
    threadId: threadId ?? null,
    onThreadId: setThreadId,
    defaultHeaders: { "x-auth-scheme": "langsmith" },
    // Enable fetching state history when switching to existing threads
    fetchStateHistory: true,
    // Revalidate thread list when stream finishes, errors, or creates new thread
    onFinish: (_, run) => {
      activeRunRef.current.runId = null;
      void refreshThreadState(run?.thread_id ?? activeRunRef.current.threadId);
      onHistoryRevalidate?.();
    },
    onError: (_, run) => {
      activeRunRef.current.runId = null;
      void refreshThreadState(run?.thread_id ?? activeRunRef.current.threadId);
      onHistoryRevalidate?.();
    },
    onCreated: (run) => {
      activeRunRef.current = {
        runId: run.run_id,
        threadId: run.thread_id,
      };
      setThreadStatus("busy");
      setPersistedInterrupt(undefined);
      onHistoryRevalidate?.();
    },
    onMetadataEvent: (data) => {
      activeRunRef.current = {
        runId: data.run_id,
        threadId: data.thread_id,
      };
    },
    experimental_thread: thread,
  });

  const sendMessage = useCallback(
    (content: string) => {
      const newMessage: Message = { id: uuidv4(), type: "human", content };
      setPersistedInterrupt(undefined);
      setThreadStatus("busy");
      stream.submit(
        { messages: [newMessage] },
        {
          optimisticValues: (prev) => ({
            messages: [...(prev.messages ?? []), newMessage],
          }),
          config: { ...(activeAssistant?.config ?? {}), recursion_limit: 100 },
          multitaskStrategy: "interrupt",
          onDisconnect: "continue",
          streamResumable: true,
        }
      );
      // Update thread list immediately when sending a message
      onHistoryRevalidate?.();
    },
    [stream, activeAssistant?.config, onHistoryRevalidate]
  );

  const runSingleStep = useCallback(
    (
      messages: Message[],
      checkpoint?: Checkpoint,
      isRerunningSubagent?: boolean,
      optimisticMessages?: Message[]
    ) => {
      setPersistedInterrupt(undefined);
      setThreadStatus("busy");

      if (checkpoint) {
        stream.submit(undefined, {
          ...(optimisticMessages
            ? { optimisticValues: { messages: optimisticMessages } }
            : {}),
          config: activeAssistant?.config,
          checkpoint: checkpoint,
          ...(isRerunningSubagent
            ? { interruptAfter: ["tools"] }
            : { interruptBefore: ["tools"] }),
          multitaskStrategy: "interrupt",
          onDisconnect: "continue",
          streamResumable: true,
        });
      } else {
        stream.submit(
          { messages },
          {
            config: activeAssistant?.config,
            interruptBefore: ["tools"],
            multitaskStrategy: "interrupt",
            onDisconnect: "continue",
            streamResumable: true,
          }
        );
      }
    },
    [stream, activeAssistant?.config]
  );

  const setFiles = useCallback(
    async (files: Record<string, string>) => {
      if (!threadId) return;
      // TODO: missing a way how to revalidate the internal state
      // I think we do want to have the ability to externally manage the state
      await client.threads.updateState(threadId, { values: { files } });
    },
    [client, threadId]
  );

  const continueStream = useCallback(
    (hasTaskToolCall?: boolean) => {
      setPersistedInterrupt(undefined);
      setThreadStatus("busy");
      stream.submit(undefined, {
        config: {
          ...(activeAssistant?.config || {}),
          recursion_limit: 100,
        },
        ...(hasTaskToolCall
          ? { interruptAfter: ["tools"] }
          : { interruptBefore: ["tools"] }),
        multitaskStrategy: "interrupt",
        onDisconnect: "continue",
        streamResumable: true,
      });
      // Update thread list when continuing stream
      onHistoryRevalidate?.();
    },
    [stream, activeAssistant?.config, onHistoryRevalidate]
  );

  const markCurrentThreadAsResolved = useCallback(() => {
    setPersistedInterrupt(undefined);
    setThreadStatus("busy");
    stream.submit(null, {
      command: { goto: "__end__", update: null },
      multitaskStrategy: "interrupt",
      onDisconnect: "continue",
      streamResumable: true,
    });
    // Update thread list when marking thread as resolved
    onHistoryRevalidate?.();
  }, [stream, onHistoryRevalidate]);

  const resumeInterrupt = useCallback(
    (value: any) => {
      setPersistedInterrupt(undefined);
      setThreadStatus("busy");
      stream.submit(null, {
        command: { resume: value },
        multitaskStrategy: "interrupt",
        onDisconnect: "continue",
        streamResumable: true,
      });
      // Update thread list when resuming from interrupt
      onHistoryRevalidate?.();
    },
    [stream, onHistoryRevalidate]
  );

  const stopStream = useCallback(async () => {
    const currentRunId = activeRunRef.current.runId;
    const currentThreadId = activeRunRef.current.threadId ?? threadId ?? null;
    const stopOperations: Array<Promise<unknown>> = [stream.stop()];

    if (currentRunId && currentThreadId) {
      stopOperations.push(
        client.runs.cancel(currentThreadId, currentRunId, true, "interrupt")
      );
    }

    await Promise.allSettled(stopOperations);

    activeRunRef.current.runId = null;
    await refreshThreadState(currentThreadId);
    onHistoryRevalidate?.();
  }, [client, onHistoryRevalidate, refreshThreadState, stream, threadId]);

  const historyInterrupt = useMemo(() => {
    return extractLatestInterruptFromHistory(stream.history);
  }, [stream.history]);

  const interrupt = stream.interrupt ??
    (threadStatus === "interrupted" ? (historyInterrupt ?? persistedInterrupt) : undefined);

  return {
    stream,
    todos: stream.values.todos ?? [],
    files: stream.values.files ?? {},
    email: stream.values.email,
    ui: stream.values.ui,
    setFiles,
    messages: stream.messages,
    isLoading: stream.isLoading,
    isThreadLoading: stream.isThreadLoading,
    interrupt,
    threadStatus,
    getMessagesMetadata: stream.getMessagesMetadata,
    sendMessage,
    runSingleStep,
    continueStream,
    stopStream,
    markCurrentThreadAsResolved,
    resumeInterrupt,
  };
}
