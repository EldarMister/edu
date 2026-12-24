// The form of PWA GeneralSettingsPage.tsx apart from its screen: what is read from the settings, checked and sent back.
import type { Settings, SettingsInput } from '@/services/api/settings';

export function generalForm(data: Settings) {
  return {
    cafeName: data.cafeName,
    logoData: data.logoData ?? '',
    address: data.address,
    phone: data.phone,
    phone2: data.phone2,
    instagram: data.instagram ?? '',
    website: data.website ?? '',
    roundOrderTotal: data.roundOrderTotal ?? false,
    taxesEnabled: data.taxesEnabled ?? false,
    workShiftApprovalRequired: data.workShiftApprovalRequired ?? false,
    workShiftGeoEnabled: data.workShiftGeoEnabled ?? false,
    workShiftGeoRadius: String(data.workShiftGeoRadius ?? 150),
    cafeLocation: data.qrGeoLat != null && data.qrGeoLng != null ? `${data.qrGeoLat}, ${data.qrGeoLng}` : '',
  };
}

export type GeneralForm = ReturnType<typeof generalForm>;

/** «42.874600, 74.612200» as copied from a map; null when it is not a point on the Earth. */
export function parseLocation(text: string) {
  const parts = text.trim().split(/[\s,;]+/).filter(Boolean).map(Number);
  if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part))) return null;
  const [lat, lng] = parts;
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export function parseRadius(text: string) {
  const radius = Number(text.trim());
  return Number.isInteger(radius) && radius >= 20 && radius <= 5000 ? radius : null;
}

/** The cafe's coordinates are shared with the QR menu's check: one point for the whole cafe. Null — a value cannot be saved. */
export function generalPatch(changes: Partial<GeneralForm>, data: Settings): SettingsInput | null {
  const { cafeLocation, workShiftGeoRadius, ...rest } = changes;
  const body: SettingsInput = { ...rest };
  if (workShiftGeoRadius !== undefined) {
    const radius = parseRadius(workShiftGeoRadius);
    if (radius === null) return null;
    body.workShiftGeoRadius = radius;
  }
  if (cafeLocation !== undefined) {
    const point = cafeLocation.trim() ? parseLocation(cafeLocation) : null;
    if (cafeLocation.trim() && !point) return null;
    body.qrGeoLat = point?.lat ?? null;
    body.qrGeoLng = point?.lng ?? null;
  }
  const located = cafeLocation !== undefined ? body.qrGeoLat != null : data.qrGeoLat != null && data.qrGeoLng != null;
  if ((changes.workShiftGeoEnabled ?? data.workShiftGeoEnabled) && !located) return null;
  return body;
}
