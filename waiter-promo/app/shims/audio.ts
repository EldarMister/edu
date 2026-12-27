// Звуки приложения не играют: каждый запуск записывается, а в ролик звук кладётся при сведении.
type Status = { didJustFinish: boolean; playing: boolean; currentTime: number; duration: number; isLoaded: boolean };
const sounds = ((window as unknown as { __SOUNDS?: { t: number; uri: string }[] }).__SOUNDS ??= []);
export const setAudioModeAsync = async () => undefined, setIsAudioActiveAsync = async () => undefined;
let asked = !(window as unknown as { __FIRST?: boolean }).__FIRST;
export const getRecordingPermissionsAsync = async () => (asked ? { granted: true, status: 'granted', canAskAgain: true } : { granted: false, status: 'undetermined', canAskAgain: true }), requestRecordingPermissionsAsync = async () => { asked = true; return getRecordingPermissionsAsync(); };
export class AudioPlayer {
  volume = 1; loop = false; muted = false; playing = false; isLoaded = true; duration = 1; currentTime = 0; private listeners = new Set<(s: Status) => void>();
  constructor(private source: unknown) {}
  replace(source: unknown) { this.source = source; }
  addListener(_e: string, l: (s: Status) => void) { this.listeners.add(l); return { remove: () => { this.listeners.delete(l); } }; }
  play() { const s = this.source as string | { uri: string }; sounds.push({ t: performance.now(), uri: typeof s === 'string' ? s : s?.uri ?? '' }); this.playing = true;
    setTimeout(() => { this.playing = false; this.listeners.forEach(l => l({ didJustFinish: true, playing: false, currentTime: 1, duration: 1, isLoaded: true })); }, 900); }
  pause() { this.playing = false; } seekTo() { return Promise.resolve(); } remove() { this.listeners.clear(); } release() {} setPlaybackRate() {}
}
export const createAudioPlayer = (source: unknown) => new AudioPlayer(source);
export const useAudioPlayer = (source: unknown) => new AudioPlayer(source);
export const useAudioRecorder = () => ({ record() {}, stop: async () => undefined, prepareToRecordAsync: async () => undefined, uri: null, isRecording: false }), useAudioRecorderState = () => ({ isRecording: false, metering: -60 });
export const AudioQuality = { MAX: 127, HIGH: 96, MEDIUM: 64, LOW: 32 }, IOSOutputFormat = { MPEG4AAC: 'aac ' }, RecordingPresets = { HIGH_QUALITY: {}, LOW_QUALITY: {} };
