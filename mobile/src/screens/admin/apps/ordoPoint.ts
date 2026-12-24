// Port of PWA features/admin/pages/apps/ordo-point.ts.
function decoded(link: string) {
  try { return decodeURIComponent(link); } catch { return link; }
}

/** «42.874600, 74.569800», ссылка 2ГИС или Google Карт → широта и долгота. */
export function parsePoint(text: string): { lat: number; lng: number } | null {
  const value = decoded(text.trim());
  // В ссылках 2ГИС сначала долгота, в остальных местах — широта.
  const gis = /2gis\./i.test(value) && value.match(/(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
  const pin = value.match(/!3d(-?\d{1,3}\.\d+)!4d(-?\d{1,3}\.\d+)/);
  const plain = pin ?? value.match(/(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/);
  const [lat, lng] = gis ? [Number(gis[2]), Number(gis[1])] : plain ? [Number(plain[1]), Number(plain[2])] : [NaN, NaN];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng) ? { lat, lng } : null;
}
