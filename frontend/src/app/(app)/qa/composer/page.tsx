"use client";

import { ChatComposer } from "@/components/chat-composer";

const submit = async () => true;
const noop = () => {};

export default function ComposerQa() {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-8 px-4 py-10">
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">Resting</h2>
        <ChatComposer onSubmit={submit} onMic={noop} placeholder="Ask Professor Why anything…" />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">Listening</h2>
        <ChatComposer onSubmit={submit} onMic={noop} listening voiceActive />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">Tutor speaking</h2>
        <ChatComposer
          onSubmit={submit}
          onMic={noop}
          voiceActive
          tutorSpeaking
          tutorCaption="Right. When water freezes, each molecule grabs four neighbours and they lock into hexagons."
          onInterrupt={noop}
        />
      </section>
    </main>
  );
}
