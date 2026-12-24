"use client";

import { ChatComposer } from "@/components/chat-composer";
import { listen, trackAudioLevel, unlockSpeech } from "@/lib/speech";

const submit = async () => true;
const noop = () => {};

export default function ComposerQa() {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-col gap-8 px-4 py-10">
      <h1 className="sr-only">Composer QA fixtures</h1>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">Resting</h2>
        <ChatComposer onSubmit={submit} onMic={noop} placeholder="Ask Professor Why anything…" />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-muted-foreground">Lesson step</h2>
        <ChatComposer
          onSubmit={submit}
          onMic={noop}
          variant="live"
          placeholder="Ask anything"
          next={{ label: "Continue", onClick: noop }}
        />
      </section>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm text-muted-foreground">Listening</h2>
          <button
            type="button"
            className="text-sm text-muted-foreground underline"
            onClick={() => {
              unlockSpeech();
              listen(noop, noop, noop);
            }}
          >
            Use microphone
          </button>
        </div>
        <ChatComposer onSubmit={submit} onMic={noop} listening voiceActive />
      </section>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm text-muted-foreground">Tutor speaking</h2>
          <button
            type="button"
            className="text-sm text-muted-foreground underline"
            onClick={() => {
              unlockSpeech();
              const el = new Audio("/demo/board/beat-0.wav");
              trackAudioLevel(el);
              void el.play();
            }}
          >
            Play tutor audio
          </button>
        </div>
        <ChatComposer
          onSubmit={submit}
          onMic={noop}
          voiceActive
          tutorSpeaking
          onInterrupt={noop}
        />
      </section>
    </main>
  );
}
