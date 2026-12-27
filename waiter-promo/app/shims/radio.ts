// Голосовая связь рации без сети: соединение «есть», звук никуда не идёт. Канал занимает и освобождает подставной сервер.
export const RoomEvent = { TrackSubscribed: 'trackSubscribed', ConnectionStateChanged: 'connectionStateChanged', Disconnected: 'disconnected' };
export const Track = { Kind: { Audio: 'audio' }, Source: { Microphone: 'microphone' } };
type Publication = { trackSid: string };
export class LocalAudioTrack {
  constructor(public mediaStreamTrack: { enabled: boolean; readyState: string; stop(): void }) {}
  stop() { this.mediaStreamTrack.stop(); } async pauseUpstream() {} async resumeUpstream() {}
}
export class Room {
  state = 'disconnected'; private published: Publication | undefined;
  localParticipant = { permissions: { canPublish: true }, publishTrack: async () => (this.published = { trackSid: 'film' }), unpublishTrack: async () => { this.published = undefined; }, getTrackPublication: () => this.published };
  on() { return this; } off() { return this; } async connect() { this.state = 'connected'; } async disconnect() { this.state = 'disconnected'; }
}
const mic = () => ({ enabled: true, readyState: 'live', stop() { this.readyState = 'ended'; } });
Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getAudioTracks: () => [mic()] }) } });
// @livekit/react-native
export const registerGlobals = () => {}, AndroidAudioTypePresets = { media: {}, communication: {} };
export const AudioSession = { configureAudio: async () => {}, startAudioSession: async () => {}, stopAudioSession: async () => {}, setAppleAudioConfiguration: async () => {} };
