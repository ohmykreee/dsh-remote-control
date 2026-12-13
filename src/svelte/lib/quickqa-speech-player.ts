/**
 * Web Audio playback for Quick Q&A read aloud.
 *
 * The Host streams short runs of 16-bit little-endian mono PCM; every chunk is
 * queued behind the previous one, so playback stays gapless even when frames
 * arrive in bursts.
 */

/** Gapless playback of streamed PCM chunks. */
export interface QuickQaPcmPlayer {
  /** Queue samples behind the audio already queued. */
  enqueue(pcm: Uint8Array, sampleRate: number): void;
  /** Seconds of queued audio not yet played. */
  bufferedSeconds(): number;
  /** Silence the queue and release the audio device. */
  close(): void;
}

/** Seconds between queueing a chunk and its earliest start, so the first samples are not cut. */
const LEAD_SECONDS = 0.03;
/** Divisor that maps a signed 16-bit sample to the -1..1 range of Web Audio. */
const INT16_RANGE = 32_768;
/** Rate used when the Host did not report one; every shipped voice uses 24 kHz. */
const FALLBACK_RATE = 24_000;

type AudioContextCtor = typeof AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const candidate = (globalThis as unknown as { AudioContext?: AudioContextCtor }).AudioContext
    ?? (globalThis as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  return candidate ?? null;
}

/**
 * Open one audio output. Must be called while handling the click that starts a
 * reading, so the browser lets the output start.
 */
export function createQuickQaPcmPlayer(): QuickQaPcmPlayer {
  const Ctor = audioContextCtor();
  if (!Ctor) throw new Error('audio-unsupported');
  const context = new Ctor();
  try {
    void context.resume().catch(() => {});
  } catch {
    /* an already running context rejects resume on some browsers */
  }
  const playing = new Set<AudioBufferSourceNode>();
  let end = 0;
  return {
    enqueue(pcm: Uint8Array, sampleRate: number): void {
      const samples = pcm.byteLength >> 1;
      if (samples <= 0) return;
      const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : FALLBACK_RATE;
      const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
      const buffer = context.createBuffer(1, samples, rate);
      const channel = buffer.getChannelData(0);
      for (let index = 0; index < samples; index += 1) {
        channel[index] = view.getInt16(index * 2, true) / INT16_RANGE;
      }
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const start = Math.max(end, context.currentTime + LEAD_SECONDS);
      source.start(start);
      end = start + buffer.duration;
      playing.add(source);
      source.addEventListener('ended', () => {
        playing.delete(source);
      }, { once: true });
    },
    bufferedSeconds(): number {
      return Math.max(0, end - context.currentTime);
    },
    close(): void {
      for (const source of playing) {
        try {
          source.stop();
        } catch {
          /* already stopped */
        }
      }
      playing.clear();
      try {
        void context.close();
      } catch {
        /* already closed */
      }
    },
  };
}
