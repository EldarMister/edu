// The phone's storage, in memory. Covers the synchronous File API the app writes trips and road packs with.
const files = new Map<string, Uint8Array>(), folders = new Set<string>(), blobs = new Map<string, string>();
const encoder = new TextEncoder(), decoder = new TextDecoder();
type Part = string | { uri: string };
const join = (parts: Part[]) => parts.map(p => typeof p === 'string' ? p : p.uri).join('/').replace(/([^:/])\/{2,}/g, '$1/').replace(/\/$/, '');
/** A playable address for a file kept in memory. */
export function blobUrl(uri: string) {
  const body = files.get(uri);
  if (!body) return uri;
  if (!blobs.has(uri)) blobs.set(uri, URL.createObjectURL(new Blob([body as BlobPart])));
  return blobs.get(uri)!;
}
const put = (uri: string, body: Uint8Array) => { files.set(uri, body); const old = blobs.get(uri); if (old) { URL.revokeObjectURL(old); blobs.delete(uri); } };
export class File {
  uri: string;
  constructor(...parts: Part[]) { this.uri = join(parts); }
  get name() { return this.uri.split('/').pop()!; }
  get parentDirectory() { return new Directory(this.uri.replace(/\/[^/]*$/, '')); }
  get exists() { return files.has(this.uri); }
  get size() { return files.get(this.uri)?.byteLength ?? 0; }
  info() { return { exists: this.exists, size: this.size, uri: this.uri }; }
  create(options: { overwrite?: boolean } = {}) { if (this.exists && !options.overwrite) throw new Error('File already exists'); put(this.uri, new Uint8Array()); }
  write(body: string | Uint8Array) { put(this.uri, typeof body === 'string' ? encoder.encode(body) : body.slice()); }
  textSync() { const body = files.get(this.uri); if (!body) throw new Error('File does not exist'); return decoder.decode(body); }
  async text() { return this.textSync(); }
  bytesSync() { return files.get(this.uri) ?? new Uint8Array(); }
  async bytes() { return this.bytesSync(); }
  delete() { files.delete(this.uri); }
  move(to: { uri: string }) { put(to.uri, this.bytesSync()); this.delete(); this.uri = to.uri; }
  copy(to: { uri: string }) { put(to.uri, this.bytesSync()); }
  open() {
    const { uri } = this;
    return {
      offset: 0 as number | null, get size() { return files.get(uri)?.byteLength ?? 0; },
      writeBytes(bytes: Uint8Array) {
        const old = files.get(uri) ?? new Uint8Array(), at = this.offset ?? old.byteLength, next = new Uint8Array(Math.max(old.byteLength, at + bytes.byteLength));
        next.set(old); next.set(bytes, at); put(uri, next); this.offset = at + bytes.byteLength;
      },
      readBytes(length: number) { const at = this.offset ?? 0; this.offset = at + length; return (files.get(uri) ?? new Uint8Array()).slice(at, at + length); },
      close() {},
    };
  }
}
export class Directory {
  uri: string;
  constructor(...parts: Part[]) { this.uri = join(parts); }
  get name() { return this.uri.split('/').pop()!; }
  get exists() { return folders.has(this.uri) || [...files.keys()].some(uri => uri.startsWith(this.uri + '/')); }
  create() { folders.add(this.uri); }
  delete() {
    for (const uri of [...files.keys()]) if (uri.startsWith(this.uri + '/')) files.delete(uri);
    for (const uri of [...folders]) if (uri === this.uri || uri.startsWith(this.uri + '/')) folders.delete(uri);
  }
  list(): (File | Directory)[] {
    const root = this.uri + '/', inner = new Set<string>(), result: (File | Directory)[] = [];
    for (const uri of [...files.keys(), ...folders]) if (uri.startsWith(root)) {
      const rest = uri.slice(root.length), slash = rest.indexOf('/');
      if (slash < 0 && files.has(uri)) result.push(new File(uri)); else inner.add(slash < 0 ? rest : rest.slice(0, slash));
    }
    return [...result, ...[...inner].map(name => new Directory(root + name))];
  }
}
export const Paths = { document: new Directory('memory:///document'), cache: new Directory('memory:///cache'), join: (...parts: string[]) => join(parts) };
export const documentDirectory = 'memory:///document/', cacheDirectory = 'memory:///cache/';
export const EncodingType = { UTF8: 'utf8', Base64: 'base64' };
export const StorageAccessFramework = { requestDirectoryPermissionsAsync: async () => ({ granted: false }) };
export const getInfoAsync = async (uri: string) => new File(uri).info();
export const deleteAsync = async (uri: string) => { files.delete(uri); };
export const readAsStringAsync = async (uri: string) => new File(uri).textSync();
export const writeAsStringAsync = async (uri: string, body: string) => new File(uri).write(body);
export const makeDirectoryAsync = async (uri: string) => new Directory(uri).create();
export const readDirectoryAsync = async (uri: string) => new Directory(uri).list().map(item => item.name);
export const copyAsync = async ({ from, to }: { from: string; to: string }) => new File(from).copy({ uri: to });
export const downloadAsync = async (_url: string, uri: string) => ({ uri, status: 404 });
