"use client";

import { useCallback, useEffect, useState } from "react";
import { Client, type Thread } from "@langchain/langgraph-sdk";
import { getConfig } from "@/lib/config";

export interface InboxThread {
  id: string;
  updatedAt: Date;
  status: Thread["status"];
  title: string;
  description: string;
  actionName?: string;
}

interface UseInboxThreadsResult {
  inboxThreads: InboxThread[];
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
  interruptCount: number;
}

export function useInboxThreads(): UseInboxThreadsResult {
  const [inboxThreads, setInboxThreads] = useState<InboxThread[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchInboxThreads = useCallback(async () => {
    const config = getConfig();
    if (!config) {
      setInboxThreads([]);
      return;
    }

    const apiKey =
      config.langsmithApiKey ||
      process.env.NEXT_PUBLIC_LANGSMITH_API_KEY ||
      "";

    setIsLoading(true);
    setError(null);

    try {
      const client = new Client({
        apiUrl: config.deploymentUrl,
        defaultHeaders: apiKey ? { "X-Api-Key": apiKey } : {},
      });

      const threads = await client.threads.search({
        limit: 100,
        offset: 0,
        sortBy: "updated_at" as const,
        sortOrder: "desc" as const,
        status: "interrupted",
      });

      const processed = threads.map((thread): InboxThread => {
        let title = "Interrupted Thread";
        let description = "";
        let actionName: string | undefined;

        const extractText = (msg: Record<string, unknown>): string => {
          const content = msg["content"];
          if (typeof content === "string") return content;
          if (Array.isArray(content)) {
            const first = content[0] as Record<string, unknown> | undefined;
            if (first && typeof first["text"] === "string") return first["text"];
          }
          return "";
        };

        try {
          if (thread.values && typeof thread.values === "object") {
            const values = thread.values as Record<string, unknown>;
            const messages = values["messages"] as Array<Record<string, unknown>> | undefined;
            if (messages) {
              const firstHumanMessage = messages.find((m) => m.type === "human");
              if (firstHumanMessage) {
                const text = extractText(firstHumanMessage);
                if (text) {
                  title = text.slice(0, 50) + (text.length > 50 ? "..." : "");
                }
              }
              const lastAiMessage = [...messages].reverse().find((m) => m.type === "ai");
              if (lastAiMessage) {
                const text = extractText(lastAiMessage);
                if (text) {
                  description = text.slice(0, 120);
                }
              }
            }
          }

          const flattenedInterrupts = Object.values(thread.interrupts ?? {}).flat();
          const latestInterrupt = flattenedInterrupts.at(-1);
          if (latestInterrupt) {
            const value = (latestInterrupt as Record<string, unknown>)["value"];
            if (value && typeof value === "object") {
              const interruptValue = value as Record<string, unknown>;
              const actionRequest = interruptValue["action_request"] as Record<string, unknown> | undefined;
              if (actionRequest) {
                actionName =
                  (typeof actionRequest["action"] === "string"
                    ? actionRequest["action"]
                    : typeof actionRequest["name"] === "string"
                      ? actionRequest["name"]
                      : undefined) as string | undefined;
              }
              if (!actionName) {
                const actionRequests = interruptValue["action_requests"] as Array<Record<string, unknown>> | undefined;
                if (actionRequests && actionRequests.length > 0) {
                  actionName = actionRequests[0]["name"] as string | undefined;
                }
              }
            }
          }
        } catch {
          title = `Thread ${thread.thread_id.slice(0, 8)}`;
        }

        return {
          id: thread.thread_id,
          updatedAt: new Date(thread.updated_at),
          status: thread.status,
          title,
          description,
          actionName,
        };
      });

      setInboxThreads(processed);
    } catch (err) {
      console.error("Failed to fetch inbox threads:", err);
      setError("Failed to load inbox. Check your deployment URL and API key.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInboxThreads();
  }, [fetchInboxThreads]);

  return {
    inboxThreads,
    isLoading,
    error,
    refresh: fetchInboxThreads,
    interruptCount: inboxThreads.length,
  };
}
