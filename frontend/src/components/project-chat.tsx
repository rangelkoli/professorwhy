"use client";

import { ChatComposer, type Attachment } from "@/components/chat-composer";

export function ProjectChat({
  onAsk,
  askingAbout,
  busy = false,
}: {
  onAsk: (question: string) => void;
  askingAbout?: string | null;
  busy?: boolean;
}) {
  async function send(content: string, _attachments: Attachment[]) {
    // ponytail: attachments are not part of lesson doubts; the ask endpoint takes words.
    onAsk(content);
    return true;
  }

  return (
    <div
      data-slot="board-dock"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-4 md:pb-6"
    >
      <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2">
        <p role="status" className={busy ? "px-3 font-marker text-sm text-muted-foreground" : "sr-only"}>
          {busy ? "Thinking…" : ""}
        </p>
        <div className="flex flex-col [&:has([data-slot=composer-bar]:not(:empty))_form]:rounded-t-none [&:has([data-slot=composer-bar]:not(:empty))_form]:border-t-0">
          <div data-slot="composer-bar" className="flex w-full" />
          <ChatComposer
            onSubmit={send}
            busy={busy}
            placeholder={askingAbout ? "Ask about this part…" : "Ask a doubt about this lesson…"}
          />
        </div>
      </div>
    </div>
  );
}
