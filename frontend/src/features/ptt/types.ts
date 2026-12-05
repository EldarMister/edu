export const PTT_CHANNELS = [
  { key: 'general', label: 'Все' },
  { key: 'waiters', label: 'Официанты' },
  { key: 'kitchen', label: 'Кухня' },
  { key: 'admin', label: 'Администрация' },
] as const;

export type PttChannel = (typeof PTT_CHANNELS)[number]['key'];

export type PttDeniedPayload = {
  talkId?: string;
  channel?: PttChannel;
  reason: string;
  speakerId?: string;
};

export type PttPresencePayload = {
  channel: PttChannel;
  onlineCount: number;
};

export type PttBusyPayload = {
  talkId?: string;
  codec?: 'livekit';
  channel: PttChannel;
  speaker?: { id: string; role: string; name?: string };
  startedAt?: string;
};

export type RadioState = 'ready' | 'speakingSelf' | 'speakingOther' | 'error';

export type PttFreePayload = {
  talkId?: string;
  channel: PttChannel;
  speakerId?: string;
  freedAt?: string;
};

export const PTT_EVENTS = {
  JOIN: 'ptt_join',
  START_TALK: 'ptt_start_talk',
  STOP_TALK: 'ptt_stop_talk',
  CHANNEL_BUSY: 'ptt_channel_busy',
  CHANNEL_FREE: 'ptt_channel_free',
  TALK_DENIED: 'ptt_talk_denied',
  PRESENCE: 'ptt_presence',
  LIVEKIT_CONNECT: 'ptt_livekit_connect',
  LIVEKIT_READY: 'ptt_livekit_ready',
  LIVEKIT_TRACK_READY: 'ptt_livekit_track_ready',
  LIVEKIT_WAIT_TRACK: 'ptt_livekit_wait_track',
  LIVEKIT_KEEPALIVE: 'ptt_livekit_keepalive',
} as const;
