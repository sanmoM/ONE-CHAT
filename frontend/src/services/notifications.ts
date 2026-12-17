import { useAppStore } from '@/store/useAppStore';

const seenPushIds = new Set<string>();
let sharedAudioCtx: AudioContext | null = null;

export type BrowserPushPermission = NotificationPermission | 'unsupported';

export function getBrowserPushPermission(): BrowserPushPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestBrowserPushPermission(): Promise<BrowserPushPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    return result;
  } catch {
    return window.Notification.permission;
  }
}

export function playInboundChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }

    const now = sharedAudioCtx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      if (!sharedAudioCtx) return;
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(660, 0, 0.14);
    playTone(880, 0.11, 0.18);
  } catch {
    // Browser autoplay policy may block audio before first interaction
  }
}

export interface IncomingPushPayload {
  id: string;
  title: string;
  detail: string;
  time?: string;
  conversationId?: string;
  avatarUrl?: string;
}

export function triggerIncomingMessagePush(payload: IncomingPushPayload): void {
  if (seenPushIds.has(payload.id)) return;
  seenPushIds.add(payload.id);
  if (seenPushIds.size > 500) {
    const first = seenPushIds.values().next().value;
    if (first) seenPushIds.delete(first);
  }

  const store = useAppStore.getState();
  const prefs = store.notificationPreferences;

  store.addNotification({
    id: payload.id,
    title: payload.title,
    detail: payload.detail,
    time: payload.time || 'Just now',
    read: false,
    conversationId: payload.conversationId,
    avatarUrl: payload.avatarUrl,
  });

  store.pushToast({
    title: payload.title,
    description: payload.detail,
    conversationId: payload.conversationId,
    avatarUrl: payload.avatarUrl,
  });

  if (prefs.soundEnabled) {
    playInboundChime();
  }

  if (
    prefs.desktopPushEnabled &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    window.Notification.permission === 'granted'
  ) {
    try {
      const n = new window.Notification(payload.title, {
        body: payload.detail,
        tag: payload.id,
        icon: payload.avatarUrl || undefined,
      });
      n.onclick = () => {
        window.focus();
        const latest = useAppStore.getState();
        latest.markNotificationRead(payload.id);
        if (payload.conversationId) {
          latest.setSelectedConversationId(payload.conversationId);
          latest.setActiveSection('inbox');
        }
        n.close();
      };
    } catch {
      // Ignore environments restricting Notification constructor (e.g. strict iframe sandbox)
    }
  }
}
