"use client";

import type { InboxThread } from "@/app/hooks/useInboxThreads";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { AlertCircle, Clock } from "lucide-react";

interface InboxItemProps {
  thread: InboxThread;
  isSelected: boolean;
  onSelect: (id: string) => void;
}

function formatTime(date: Date, now = new Date()): string {
  const diff = now.getTime() - date.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));

  if (days === 0) return format(date, "HH:mm");
  if (days === 1) return "Yesterday";
  if (days < 7) return format(date, "EEEE");
  return format(date, "MM/dd");
}

export function InboxItem({ thread, isSelected, onSelect }: InboxItemProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(thread.id)}
      className={cn(
        "grid w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors duration-200",
        "hover:bg-accent",
        isSelected
          ? "border border-primary bg-accent"
          : "border border-transparent bg-transparent"
      )}
    >
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex-shrink-0">
          {thread.actionName ? (
            <AlertCircle
              size={18}
              className="text-orange-500"
            />
          ) : (
            <Clock
              size={18}
              className="text-muted-foreground"
            />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-semibold text-foreground">
              {thread.actionName ?? thread.title}
            </h3>
            <span className="flex-shrink-0 text-xs text-muted-foreground">
              {formatTime(thread.updatedAt)}
            </span>
          </div>
          {thread.description && (
            <p className="line-clamp-2 text-sm text-muted-foreground">
              {thread.description}
            </p>
          )}
        </div>
      </div>
    </button>
  );
}
