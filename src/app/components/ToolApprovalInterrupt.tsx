"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AlertCircle, Check, X, Pencil, MessageSquare, XCircle } from "lucide-react";
import type {
  ActionRequest,
  ReviewConfig,
  InterruptSchemaType,
} from "@/app/types/types";
import { cn } from "@/lib/utils";
import { MarkdownContent } from "@/app/components/MarkdownContent";

interface ToolApprovalInterruptProps {
  actionRequest: ActionRequest;
  reviewConfig?: ReviewConfig;
  onResume: (value: any) => void;
  isLoading?: boolean;
}

const getInterruptSchema = (
  reviewConfig?: ReviewConfig
): InterruptSchemaType => {
  return reviewConfig?.schema ?? "review";
};

export function ToolApprovalInterrupt({
  actionRequest,
  reviewConfig,
  onResume,
  isLoading,
}: ToolApprovalInterruptProps) {
  const [rejectionMessage, setRejectionMessage] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [editedArgs, setEditedArgs] = useState<Record<string, unknown>>({});
  const [showRejectionInput, setShowRejectionInput] = useState(false);
  const [showArgs, setShowArgs] = useState(false);

  const schema = getInterruptSchema(reviewConfig);

  const allowedDecisions = reviewConfig?.allowedDecisions ??
    (schema === "agent_inbox"
      ? ["approve", "edit", "respond", "ignore"]
      : ["approve", "reject", "edit"]);

  const handleApprove = () => {
    if (schema === "agent_inbox") {
      onResume([
        {
          type: "accept",
          args: {
            action: actionRequest.originalActionName ?? actionRequest.name,
            args: actionRequest.args,
          },
        },
      ]);
      return;
    }

    onResume({
      decisions: [{ type: "approve" }],
    });
  };

  const handleReject = () => {
    if (showRejectionInput) {
      if (schema === "agent_inbox") {
        onResume([
          {
            type: "response",
            args: rejectionMessage.trim(),
          },
        ]);
        return;
      }

      onResume({
        decisions: [
          {
            type: "reject",
            message: rejectionMessage.trim(),
          },
        ],
      });
    } else {
      setShowRejectionInput(true);
    }
  };

  const handleRejectConfirm = () => {
    if (schema === "agent_inbox") {
      onResume([
        {
          type: "response",
          args: rejectionMessage.trim(),
        },
      ]);
      return;
    }

    onResume({
      decisions: [
        {
          type: "reject",
          message: rejectionMessage.trim(),
        },
      ],
    });
  };

  const handleEdit = () => {
    if (isEditing) {
      if (schema === "agent_inbox") {
        onResume([
          {
            type: "edit",
            args: {
              action:
                actionRequest.originalActionName ?? actionRequest.name,
              args: editedArgs,
            },
          },
        ]);
      } else {
        onResume({
          decisions: [
            {
              type: "edit",
              edited_action: {
                name: actionRequest.name,
                args: editedArgs,
              },
            },
          ],
        });
      }
      setIsEditing(false);
      setEditedArgs({});
    }
  };

  const startEditing = () => {
    setIsEditing(true);
    setEditedArgs(JSON.parse(JSON.stringify(actionRequest.args)));
    setShowRejectionInput(false);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setEditedArgs({});
  };

  const updateEditedArg = (key: string, value: string) => {
    try {
      const parsedValue =
        value.trim().startsWith("{") || value.trim().startsWith("[")
          ? JSON.parse(value)
          : value;
      setEditedArgs((prev) => ({ ...prev, [key]: parsedValue }));
    } catch {
      setEditedArgs((prev) => ({ ...prev, [key]: value }));
    }
  };

  return (
    <div className="w-full rounded-md border border-border bg-muted/30 p-4">
      {/* Header */}
      <div className="mb-3 flex items-center gap-2 text-foreground">
        <AlertCircle
          size={16}
          className="text-yellow-600 dark:text-yellow-400"
        />
        <span className="text-xs font-semibold uppercase tracking-wider">
          {schema === "agent_inbox" ? "Action Required" : "Approval Required"}
        </span>
      </div>

      {/* Description */}
      {actionRequest.description && (
        <div className="mb-4 max-h-80 overflow-y-auto text-sm [&_h1]:!mt-0 [&_h1]:!mb-2 [&_h2]:!mt-0 [&_h2]:!mb-2 [&_h3]:!mt-0 [&_h3]:!mb-2 [&_h4]:!mt-0 [&_h4]:!mb-2 [&_p]:!mb-2">
          <MarkdownContent content={actionRequest.description} />
        </div>
      )}

      {/* Tool & Compact Args */}
      <div className="mb-4 rounded-sm border border-border bg-background">
        <div className="flex items-center justify-between gap-2 p-3">
          <span className="text-xs font-medium text-muted-foreground">
            Tool:{" "}
            <span className="font-mono text-foreground">
              {actionRequest.name}
            </span>
          </span>
          {!isEditing && Object.keys(actionRequest.args).length > 0 && (
            <button
              type="button"
              onClick={() => setShowArgs(!showArgs)}
              className="text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {showArgs ? "▲ Hide" : "▶ Show"} args
            </button>
          )}
        </div>

        {isEditing ? (
          <div className="border-t border-border p-3">
            <span className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Edit Arguments
            </span>
            <div className="space-y-3">
              {Object.entries(actionRequest.args).map(([key, value]) => (
                <div key={key}>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    {key}
                  </label>
                  <Textarea
                    value={
                      editedArgs[key] !== undefined
                        ? typeof editedArgs[key] === "string"
                          ? (editedArgs[key] as string)
                          : JSON.stringify(editedArgs[key], null, 2)
                        : typeof value === "string"
                        ? value
                        : JSON.stringify(value, null, 2)
                    }
                    onChange={(e) => updateEditedArg(key, e.target.value)}
                    className="font-mono text-xs"
                    rows={
                      typeof value === "string" && value.length < 100 ? 2 : 4
                    }
                    disabled={isLoading}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : showArgs ? (
          <div className="border-t border-border p-3">
            <div className="max-h-60 space-y-2 overflow-y-auto">
              {Object.entries(actionRequest.args).map(([key, value]) => (
                <div key={key} className="rounded-sm border border-border">
                  <div className="bg-muted/30 p-2 text-xs font-mono font-medium text-foreground">
                    {key}
                  </div>
                  <div className="border-t border-border bg-muted/20 p-2">
                    <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground">
                      {typeof value === "string"
                        ? value
                        : JSON.stringify(value, null, 2)}
                    </pre>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {/* Rejection Message Input */}
      {showRejectionInput && !isEditing && (
        <div className="mb-4">
          <label className="mb-2 block text-xs font-medium text-foreground">
            {schema === "agent_inbox"
              ? "Response to agent (optional)"
              : "Rejection Message (optional)"}
          </label>
          <Textarea
            value={rejectionMessage}
            onChange={(e) => setRejectionMessage(e.target.value)}
            placeholder={
              schema === "agent_inbox"
                ? "Tell the agent what to change or provide guidance..."
                : "Explain why you're rejecting this action..."
            }
            className="text-sm"
            rows={2}
            disabled={isLoading}
          />
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        {isEditing ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={cancelEditing}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleEdit}
              disabled={isLoading}
              className="bg-green-600 text-white hover:bg-green-700 dark:bg-green-600 dark:hover:bg-green-700"
            >
              <Check size={14} />
              {isLoading ? "Saving..." : "Save & Approve"}
            </Button>
          </>
        ) : showRejectionInput ? (
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowRejectionInput(false);
                setRejectionMessage("");
              }}
              disabled={isLoading}
            >
              Cancel
            </Button>
            <Button
              variant={schema === "agent_inbox" ? "default" : "destructive"}
              size="sm"
              onClick={handleRejectConfirm}
              disabled={isLoading}
            >
              {isLoading
                ? (schema === "agent_inbox" ? "Sending..." : "Rejecting...")
                : (schema === "agent_inbox" ? "Send Response" : "Confirm Reject")}
            </Button>
          </>
        ) : (
          <>
            {(allowedDecisions.includes("reject") ||
              allowedDecisions.includes("respond")) && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleReject}
                disabled={isLoading}
                className={cn(schema !== "agent_inbox" && "text-destructive hover:bg-destructive/10")}
              >
                {schema === "agent_inbox" ? <MessageSquare size={14} /> : <X size={14} />}
                {schema === "agent_inbox" ? "Respond" : "Reject"}
              </Button>
            )}
            {allowedDecisions.includes("edit") && (
              <Button
                variant="outline"
                size="sm"
                onClick={startEditing}
                disabled={isLoading}
              >
                <Pencil size={14} />
                Edit
              </Button>
            )}
            {allowedDecisions.includes("ignore") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  onResume([
                    {
                      type: "ignore",
                      args: null,
                    },
                  ])
                }
                disabled={isLoading}
              >
                <XCircle size={14} />
                Ignore
              </Button>
            )}
            {allowedDecisions.includes("approve") && (
              <Button
                size="sm"
                onClick={handleApprove}
                disabled={isLoading}
                className={cn(
                  "bg-green-600 text-white hover:bg-green-700",
                  "dark:bg-green-600 dark:hover:bg-green-700"
                )}
              >
                <Check size={14} />
                {isLoading ? "Approving..." : "Approve"}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
