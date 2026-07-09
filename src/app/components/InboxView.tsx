"use client";

import { useEffect } from "react";
import { useInboxThreads } from "@/app/hooks/useInboxThreads";
import { InboxItem } from "@/app/components/InboxItem";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Inbox, RefreshCw } from "lucide-react";

interface InboxViewProps {
  onThreadSelect: (id: string) => void;
  selectedThreadId?: string | null;
}

function LoadingState() {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="h-20 w-full" />
      ))}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full flex-col items-center justify-center p-8 text-center">
      <Inbox className="mb-3 h-12 w-12 text-muted-foreground/40" />
      <p className="text-sm font-medium text-foreground">All caught up</p>
      <p className="mt-1 text-sm text-muted-foreground">
        No threads are currently interrupted
      </p>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center p-8 text-center">
      <p className="text-sm text-red-600">Failed to load inbox</p>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{message}</p>
      <Button
        variant="outline"
        size="sm"
        onClick={onRetry}
        className="mt-4"
      >
        <RefreshCw className="mr-2 h-4 w-4" />
        Retry
      </Button>
    </div>
  );
}

export function InboxView({
  onThreadSelect,
  selectedThreadId,
}: InboxViewProps) {
  const { inboxThreads, isLoading, error, refresh } = useInboxThreads();

  useEffect(() => {
    const interval = setInterval(refresh, 15000);
    return () => clearInterval(interval);
  }, [refresh]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border px-6 py-4">
        <div className="flex items-center gap-2">
          <Inbox className="h-5 w-5 text-foreground" />
          <h2 className="text-lg font-semibold tracking-tight">Inbox</h2>
          {inboxThreads.length > 0 && (
            <span className="inline-flex items-center justify-center rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-destructive-foreground">
              {inboxThreads.length}
            </span>
          )}
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={refresh}
          disabled={isLoading}
        >
          <RefreshCw className={isLoading ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
        </Button>
      </div>

      <ScrollArea className="flex-1">
        {error && <ErrorState message={error} onRetry={refresh} />}

        {!error && isLoading && inboxThreads.length === 0 && <LoadingState />}

        {!error && !isLoading && inboxThreads.length === 0 && <EmptyState />}

        {!error && inboxThreads.length > 0 && (
          <div className="p-4">
            <div className="flex flex-col gap-1">
              {inboxThreads.map((thread) => (
                <InboxItem
                  key={thread.id}
                  thread={thread}
                  isSelected={thread.id === selectedThreadId}
                  onSelect={onThreadSelect}
                />
              ))}
            </div>
          </div>
        )}
      </ScrollArea>
    </div>
  );
}
