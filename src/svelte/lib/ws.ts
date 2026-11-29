import { sessionToken } from './session-token';
import type { ClientMessage, ServerMessage } from './types';

/**
 * Small reconnecting WebSocket client for `/ws`.
 *
 * The console uses the same-origin `/ws` endpoint and receives every live
 * snapshot through it; no HTTP polling is involved.
 */
export interface LiveHandlers {
  onOpen?: () => void;
  onMessage?: (message: ServerMessage) => void;
  onClose?: () => void;
}

let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectDelay = 1000;
let handlers: LiveHandlers = {};
let disposed = false;

/**
 * How often the console proves the link is still alive, and how long it waits
 * for the reply.
 *
 * The Host's own pings are WebSocket protocol frames: the browser answers them
 * without involving this code, so a connection that silently dies (NAT timeout,
 * a sleeping access point, a proxy dropping an idle connection) stays `OPEN`
 * forever and the page never reconnects. A JSON ping every 30 s also keeps
 * common reverse proxies (60 s idle timeout by default) from closing a quiet
 * session, and costs one tiny frame per half minute.
 */
const PING_INTERVAL = 30_000;
const PONG_TIMEOUT = 12_000;

let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
let pongTimer: ReturnType<typeof setTimeout> | null = null;

/** Any frame — a snapshot or the pong itself — proves the link still works. */
function clearPongDeadline(): void {
  if (!pongTimer) return;
  clearTimeout(pongTimer);
  pongTimer = null;
}

function stopHeartbeat(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  clearPongDeadline();
}

function sendPing(next: WebSocket): void {
  if (next.readyState !== WebSocket.OPEN) return;
  try {
    next.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage));
  } catch {
    return;
  }
  clearPongDeadline();
  pongTimer = setTimeout(() => {
    // Nothing came back: the socket only looks open. Closing lets the close
    // handler schedule a reconnect instead of freezing on the last snapshot.
    pongTimer = null;
    stopHeartbeat();
    try {
      next.close();
    } catch {
      /* ignore */
    }
  }, PONG_TIMEOUT);
}

function startHeartbeat(next: WebSocket): void {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => sendPing(next), PING_INTERVAL);
}

export function configureLive(nextHandlers: LiveHandlers): void {
  handlers = nextHandlers || {};
}

export function isLiveOpen(): boolean {
  return socket?.readyState === WebSocket.OPEN;
}

export function sendLive(message: ClientMessage): boolean {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(message));
  return true;
}

export function connectLive(): void {
  disposed = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  // After a host-side token rotation the cookie is already stale; the token
  // pushed over the previous socket covers the gap until the refresh lands.
  const token = sessionToken();
  const query = token ? `?token=${encodeURIComponent(token)}` : '';
  let next: WebSocket;
  try {
    next = new WebSocket(`${scheme}//${location.host}/ws${query}`);
  } catch {
    scheduleReconnect();
    return;
  }
  socket = next;
  next.addEventListener('open', () => {
    reconnectDelay = 1000;
    startHeartbeat(next);
    handlers.onOpen?.();
  });
  next.addEventListener('message', (event) => {
    clearPongDeadline();
    try {
      handlers.onMessage?.(JSON.parse(event.data as string) as ServerMessage);
    } catch {
      /* ignore malformed frames */
    }
  });
  next.addEventListener('close', () => {
    stopHeartbeat();
    if (socket === next) socket = null;
    handlers.onClose?.();
    scheduleReconnect();
  });
  next.addEventListener('error', () => {
    try {
      next.close();
    } catch {
      /* ignore */
    }
  });
}

function scheduleReconnect(): void {
  if (disposed || reconnectTimer) return;
  const delay = reconnectDelay;
  reconnectDelay = Math.min(8000, Math.round(delay * 1.6));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectLive();
  }, delay);
}

export function refreshLive(): void {
  if (!isLiveOpen()) {
    connectLive();
    return;
  }
  sendLive({ type: 'refresh' });
  // The page may have just woken up with a dead socket; probe right away instead
  // of waiting for the next scheduled ping.
  if (socket) sendPing(socket);
}

export function disposeLive(): void {
  disposed = true;
  stopHeartbeat();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const current = socket;
  socket = null;
  try {
    current?.close();
  } catch {
    /* ignore */
  }
}
