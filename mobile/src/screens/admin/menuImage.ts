// Native counterpart of PWA lib/image.ts downscaleToDataUrl and menu-photo-search.ts (Wikimedia Commons covers).
import { Image } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { API_BASE } from '@/config/env';
import { mayBeTransparent } from './imageAlpha';

const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Relative API image links (/dishes/:id/image) become absolute URLs for <Image>. */
export function resolveApiImage(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('data:') || url.startsWith('http')) return url;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

type Flatten = (uri: string, width: number, height: number, background: string) => Promise<string | null>;
let flattenPicture: Flatten | null = null;

/** The mounted PictureFlattener; returns what takes it away. */
export function setPictureFlattener(flatten: Flatten) {
  flattenPicture = flatten;
  return () => { if (flattenPicture === flatten) flattenPicture = null; };
}

/** A transparent picture over `background` as a file, or as a PNG that keeps its transparency when it could not be drawn. */
async function flattened(uri: string, size: { width: number; height: number }, background: string): Promise<{ uri: string } | { png: string }> {
  const small = await manipulateAsync(uri, [{ resize: size }], { format: SaveFormat.PNG, base64: true });
  if (!small.base64) throw new Error('Не удалось обработать изображение');
  const drawn = (await flattenPicture?.(small.uri, size.width, size.height, background))?.replace(/\s/g, '');
  // Far smaller than the picture itself: only the background was drawn.
  if (!drawn || drawn.length < small.base64.length * 0.2 || !FileSystem.cacheDirectory) return { png: small.base64 };
  const file = `${FileSystem.cacheDirectory}picture-${Date.now()}.png`;
  await FileSystem.writeAsStringAsync(file, drawn, { encoding: FileSystem.EncodingType.Base64 });
  return { uri: file };
}

/**
 * Fits the image into maxDim and re-encodes it as JPEG, like the PWA canvas downscale.
 * background — the colour under a transparent picture: JPEG has no transparency, without it the ground turns black.
 */
export async function downscaleToDataUrl(uri: string, maxDim = 900, quality = 0.82, background?: string) {
  const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) =>
    Image.getSize(uri, (width, height) => resolve({ width, height }), () => reject(new Error('Не удалось прочитать изображение'))));
  const scale = Math.min(1, maxDim / Math.max(dimensions.width, dimensions.height));
  const size = { width: Math.max(1, Math.round(dimensions.width * scale)), height: Math.max(1, Math.round(dimensions.height * scale)) };
  let source = uri;
  if (background && mayBeTransparent(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64, position: 0, length: 32 }))) {
    const picture = await flattened(uri, size, background);
    if ('png' in picture) return `data:image/png;base64,${picture.png}`;
    source = picture.uri;
  }
  const photo = await manipulateAsync(source, [{ resize: size }], { compress: quality, format: SaveFormat.JPEG, base64: true });
  if (!photo.base64) throw new Error('Не удалось обработать изображение');
  return `data:image/jpeg;base64,${photo.base64}`;
}

/** Picks a JPG/PNG/WebP file; null when the picker was cancelled. */
export async function pickImageFile(): Promise<{ uri: string; mimeType?: string | null } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ['image/png', 'image/jpeg', 'image/webp'], copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, mimeType: asset.mimeType };
}

export function isSupportedImageType(type?: string | null) {
  return !type || imageTypes.has(type);
}

type CommonsImage = { url?: string; thumburl?: string; mime?: string; extmetadata?: { LicenseShortName?: { value?: string } } };
type CommonsSearch = { error?: unknown; query?: { pages?: { pageid: number; title: string; index?: number; imageinfo?: CommonsImage[] }[] } };
const reusableLicenses = new Set(['CC0', 'Public domain', 'PDM']);
const imageHosts = new Set(['upload.wikimedia.org', 'thumb.wikimedia.org']);

function commonsImageUrl(value: string | undefined) {
  if (!value) return;
  const match = /^https:\/\/([^/]+)(\/[^?#]*)/.exec(value);
  if (match && imageHosts.has(match[1])) return `https://${match[1]}${match[2]}`;
}

export type MenuPhoto = { id: number; title: string; url: string };

/** Downloads a chosen Commons picture to the cache and returns it as a downscaled data URL. */
export async function downloadMenuPhoto(url: string) {
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Не удалось загрузить выбранное фото. Попробуйте другое.');
  const target = `${directory}menu-cover-${Date.now()}`;
  const result = await FileSystem.downloadAsync(url, target);
  const type = result.headers['Content-Type'] ?? result.headers['content-type'];
  if (result.status < 200 || result.status >= 300) throw new Error('Не удалось загрузить выбранное фото. Попробуйте другое.');
  if (type && !imageTypes.has(type.split(';')[0].trim())) throw new Error('Этот файл нельзя использовать как фото.');
  try { return await downscaleToDataUrl(result.uri); }
  finally { void FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => undefined); }
}

export async function searchMenuPhotos(query: string, signal?: AbortSignal): Promise<MenuPhoto[]> {
  const params = new URLSearchParams({
    action: 'query', origin: '*', format: 'json', formatversion: '2',
    generator: 'search', gsrsearch: query + ' filetype:bitmap', gsrnamespace: '6', gsrlimit: '36',
    prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'LicenseShortName',
  });
  const response = await fetch('https://commons.wikimedia.org/w/api.php?' + params.toString(), {
    signal, headers: { 'Api-User-Agent': 'EDUPOS/1.0 (https://github.com/EldarMister/edu)' },
  });
  if (!response.ok) throw new Error('Не удалось выполнить поиск');
  const result: CommonsSearch = await response.json();
  if (result.error) throw new Error('Не удалось выполнить поиск');
  const pages = result.query?.pages ?? [];
  return pages.sort((left, right) => (left.index ?? 0) - (right.index ?? 0)).flatMap((page) => {
    const image = page.imageinfo?.[0];
    const license = image?.extmetadata?.LicenseShortName?.value;
    if (!image?.mime || !imageTypes.has(image.mime) || !license || !reusableLicenses.has(license)) return [];
    const url = commonsImageUrl(image.thumburl ?? image.url);
    return url ? [{ id: page.pageid, title: page.title.replace(/^File:/, '').replace(/\.(?:jpe?g|png|webp)$/i, ''), url }] : [];
  }).slice(0, 16);
}
