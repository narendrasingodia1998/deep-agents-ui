# Interrupt & Inbox Architecture

## Overview

Deep Agents UI supports human-in-the-loop interrupts via LangGraph's `interrupt()` function. There are two interrupt schemas and a dedicated inbox view for managing interrupted threads.

## Interrupt Schemas

### `"review"` Schema

Used for tool approval with decisions: `approve`, `reject`, `edit`.

**Resume payload format:**
```typescript
{
  decisions: [{ type: "approve" | "reject" | "edit", message?, edited_action? }]
}
```

### `"agent_inbox"` Schema

Used for the LangGraph agent-inbox pattern with decisions: `accept`, `edit`, `respond`, `ignore`.

**Resume payload format:**
```typescript
[{ type: "accept" | "edit" | "response" | "ignore", args: ... }]
```

## Data Flow

```
LangGraph interrupt()
    ↓
SDK stream (useStream / client.runs.stream)
    ↓
useChat hook
  ├── stream.interrupt (live)
  ├── historyInterrupt (from state history)
  └── persistedInterrupt (from thread refresh)
    ↓
ChatInterface.findToolApprovalInterruptData()
  ├── HumanInterrupt format: { action_request, config, description? }
  └── ToolApproval format: { action_requests, review_configs }
    ↓
ToolApprovalInterrupt component
  ├── Accept / Approve
  ├── Edit
  ├── Respond / Reject
  └── Ignore
```

## Subagent Interrupts

Subagent interrupts are detected via recursive task traversal. The helper `searchTaskForInterrupt()` walks nested `task.tasks[]` arrays to find interrupts in subagent scopes. A fallback also checks `currentState.values["tasks"]` for interrupt data stored at the state level.

## Inbox View

The inbox (`InboxView` component) provides a dedicated view for managing all interrupted threads.

### Hook: `useInboxThreads`

- **Location**: `src/app/hooks/useInboxThreads.ts`
- Fetches threads with `status === "interrupted"` via `client.threads.search()`
- Returns: `{ inboxThreads, isLoading, error, refresh, interruptCount }`
- Auto-polls every 15 seconds via `InboxView`

### Components

| Component | File | Purpose |
|---|---|---|
| `InboxView` | `src/app/components/InboxView.tsx` | Full inbox page: header with count badge, thread list, loading/empty/error states |
| `InboxItem` | `src/app/components/InboxItem.tsx` | Single thread row: action name, description preview, timestamp |

### Navigation

- Toggled via header `[Inbox (N)]` button
- URL query param: `?view=inbox` or `?view=chat`
- Clicking a thread navigates to chat with `?threadId=<id>` and clears the inbox view

## Key Files

| File | Purpose |
|---|---|
| `src/app/types/types.ts` | All interrupt types: `InterruptSchemaType`, `HumanInterruptConfig`, `HumanInterrupt`, `HumanResponse`, `ActionRequest`, `ReviewConfig`, `ToolApprovalInterruptData` |
| `src/app/hooks/useChat.ts` | Core interrupt detection, extraction, and resumption |
| `src/app/hooks/useInboxThreads.ts` | Inbox thread fetching |
| `src/app/components/ChatInterface.tsx` | Interrupt parsing (`findToolApprovalInterruptData`) and rendering |
| `src/app/components/ToolApprovalInterrupt.tsx` | Tool approval UI with both schemas |
| `src/app/components/InboxView.tsx` | Inbox page view |
| `src/app/components/InboxItem.tsx` | Inbox thread item |
