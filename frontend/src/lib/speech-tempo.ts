import { Stretch } from "@soundtouchjs/core";

export function speechTempo(
  rate: number,
  sampleRate: number,
): (samples: Float32Array<ArrayBuffer>, final: boolean) => Float32Array<ArrayBuffer> {
  if (rate === 1) return (samples) => samples;

  const stretch = new Stretch({ createBuffers: true, sampleRate });
  stretch.setStretchParameters({ sequenceMs: 40, seekWindowMs: 12, overlapMs: 8, quickSeek: false });
  stretch.tempo = rate;
  const input = stretch.inputBuffer;
  const output = stretch.outputBuffer;
  if (!input || !output) throw new Error("Unable to create speech tempo buffers");

  let inputFrames = 0;
  let outputFrames = 0;

  const take = (limit: number) => {
    const count = Math.min(output.frameCount, Math.max(0, limit - outputFrames));
    const stereo = new Float32Array(count * 2);
    output.extract(stereo, 0, count);
    output.receive(count);
    const mono = new Float32Array(count);
    for (let index = 0; index < count; index++) mono[index] = stereo[index * 2];
    outputFrames += count;
    return mono;
  };

  return (samples, final) => {
    inputFrames += samples.length;
    if (samples.length > 0) {
      const stereo = new Float32Array(samples.length * 2);
      for (let index = 0; index < samples.length; index++) {
        stereo[index * 2] = samples[index];
        stereo[index * 2 + 1] = samples[index];
      }
      input.putSamples(stereo);
      stretch.process();
    }

    const target = final ? Math.round(inputFrames / rate) : Math.floor(inputFrames / rate);
    if (!final) return take(target);

    const padding = new Float32Array(stretch.sampleReq * 2);
    while (outputFrames + output.frameCount < target) {
      input.putSamples(padding);
      stretch.process();
    }
    return take(target);
  };
}
