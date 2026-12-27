import { blobUrl } from './file-system';
type Status = { didJustFinish: boolean; playing: boolean; currentTime: number; duration: number };
export const setAudioModeAsync = async () => undefined;
export class AudioPlayer {
  private element = new Audio(); private listeners = new Set<(status: Status) => void>();
  constructor(source: string | { uri: string }) {
    const uri = typeof source === 'string' ? source : source.uri;
    this.element.src = uri.startsWith('memory:') ? blobUrl(uri) : uri;
    this.element.addEventListener('ended', () => this.emit(true));
    this.element.addEventListener('playing', () => this.emit(false));
  }
  private emit(didJustFinish: boolean) {
    const { currentTime, duration, paused } = this.element;
    this.listeners.forEach(listener => listener({ didJustFinish, playing: !paused, currentTime, duration }));
  }
  addListener(_event: string, listener: (status: Status) => void) { this.listeners.add(listener); return { remove: () => { this.listeners.delete(listener); } }; }
  play() { void this.element.play().catch(() => undefined); }
  pause() { this.element.pause(); }
  seekTo(seconds: number) { this.element.currentTime = seconds; }
  remove() { this.element.pause(); this.element.removeAttribute('src'); this.listeners.clear(); }
  get volume() { return this.element.volume; } set volume(value: number) { this.element.volume = value; }
  get loop() { return this.element.loop; } set loop(value: boolean) { this.element.loop = value; }
}
export const createAudioPlayer = (source: string | { uri: string }) => new AudioPlayer(source);
