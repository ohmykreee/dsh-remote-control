/**
 * Quick Q&A read aloud: playback state, segment pacing, and wire frames.
 *
 * The Host plans the answer once and synthesizes one segment per request. The
 * page asks for the next segment only when little received audio is still
 * unplayed, so text the listener never reaches is never synthesized.
 */

import { t } from './i18n.svelte';
import { createQuickQaPcmPlayer, type QuickQaPcmPlayer } from './quickqa-speech-player';
import { app, toast } from './state.svelte';
import type { ServerMessage } from './types';
import { isLiveOpen, sendLive } from './ws';

/** What the read action and its label show. */
export const quickQaSpeech = $state({
  /** A reading exists: from the click until it finishes or is stopped. */
  active: false,
  /** No audio has arrived yet for the plan. */
  loading: false,
  /** Audio is queued or still arriving. */
  playing: false,
});

/** How often the pacing loop checks the remaining buffer. */
const PUMP_MS = 200;
/** Buffered milliseconds below which the reading counts as finished once no segment is in flight. */
const TAIL_MS = 40;

interface QuickQaSpeechPlan {
  sampleRate: number;
  dispatchBelowMs: number;
  segments: number;
}

let plan: QuickQaSpeechPlan | null = null;
let player: QuickQaPcmPlayer | null = null;
/** Next segment index to request. */
let next = 0;
/** Segment currently streaming from the Host, or -1. */
let inFlight = -1;
let timer: ReturnType<typeof setInterval> | null = null;

function decodePcm(value: string): Uint8Array {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return new Uint8Array(0);
  }
}

/** Request the next planned segment once the buffer is low enough. */
function pump(): void {
  if (!quickQaSpeech.active || !plan || !player) return;
  const bufferedMs = player.bufferedSeconds() * 1000;
  if (next >= plan.segments) {
    if (inFlight < 0 && bufferedMs <= TAIL_MS) quickQaSpeechStop();
    return;
  }
  if (inFlight >= 0) return;
  if (next > 0 && bufferedMs > plan.dispatchBelowMs) return;
  const index = next;
  next += 1;
  inFlight = index;
  sendLive({ type: 'quickqa-speak-segment', index });
}

function stopTimer(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}

/**
 * Start reading the latest answer. Must be called from the click handler so
 * the audio output is allowed to open.
 */
export function quickQaSpeechStart(): void {
  if (quickQaSpeech.active) {
    quickQaSpeechStop();
    return;
  }
  if (app.quickqa?.readAloudReady !== true) {
    toast(t('quickQaReadAloudUnavailable'));
    return;
  }
  if (!isLiveOpen()) {
    toast(t('connectionLost'));
    return;
  }
  let output: QuickQaPcmPlayer;
  try {
    output = createQuickQaPcmPlayer();
  } catch {
    toast(t('quickQaReadAloudFailed'));
    return;
  }
  if (!sendLive({ type: 'quickqa-speak' })) {
    output.close();
    toast(t('connectionLost'));
    return;
  }
  player = output;
  plan = null;
  next = 0;
  inFlight = -1;
  quickQaSpeech.active = true;
  quickQaSpeech.loading = true;
  quickQaSpeech.playing = false;
  timer = setInterval(pump, PUMP_MS);
}

/**
 * Stop the reading and release the audio output.
 * @param notifyHost - Ask the Host to cancel synthesis as well; false when the
 * link is already gone or the Host ended the reading itself.
 */
export function quickQaSpeechStop(notifyHost = true): void {
  if (notifyHost && quickQaSpeech.active && isLiveOpen()) {
    sendLive({ type: 'quickqa-speak-stop' });
  }
  stopTimer();
  player?.close();
  player = null;
  plan = null;
  next = 0;
  inFlight = -1;
  quickQaSpeech.active = false;
  quickQaSpeech.loading = false;
  quickQaSpeech.playing = false;
}

/** Toggle reading from one button. */
export function quickQaSpeechToggle(): void {
  if (quickQaSpeech.active) quickQaSpeechStop();
  else quickQaSpeechStart();
}

/** Apply one `quickqa-speech-*` server frame. */
export function handleQuickQaSpeechMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'quickqa-speech-plan': {
      if (!quickQaSpeech.active) return;
      const segments = Number(message.segments) || 0;
      if (segments <= 0) {
        quickQaSpeechStop(false);
        toast(t('quickQaReadAloudNoText'));
        return;
      }
      plan = {
        sampleRate: Number(message.sampleRate) || 0,
        dispatchBelowMs: Number(message.dispatchBelowMs) || 0,
        segments,
      };
      next = 0;
      inFlight = -1;
      pump();
      break;
    }
    case 'quickqa-speech-audio': {
      if (!quickQaSpeech.active || !player) return;
      const pcm = decodePcm(String(message.pcm || ''));
      if (pcm.length === 0) return;
      player.enqueue(pcm, plan?.sampleRate || 0);
      quickQaSpeech.loading = false;
      quickQaSpeech.playing = true;
      break;
    }
    case 'quickqa-speech-segment': {
      if (!quickQaSpeech.active) return;
      if (inFlight >= 0 && Number(message.index) === inFlight) inFlight = -1;
      pump();
      break;
    }
    case 'quickqa-speech-error': {
      if (!quickQaSpeech.active) return;
      quickQaSpeechStop(false);
      toast(String(message.error || '') || t('quickQaReadAloudFailed'));
      break;
    }
    default:
      break;
  }
}
