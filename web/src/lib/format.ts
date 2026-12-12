export const BANDS = [
  { min: 90, label: 'Excellent', color: '#1a9850' },
  { min: 75, label: 'Very good', color: '#66bd63' },
  { min: 60, label: 'Good', color: '#a6d96a' },
  { min: 40, label: 'Moderate', color: '#fee08b' },
  { min: 20, label: 'Poor', color: '#f46d43' },
  { min: 0, label: 'Very poor', color: '#d73027' },
];

export const scoreColor = (s: number | null | undefined) => (s == null ? '#6b7d8a' : BANDS.find((b) => s >= b.min)!.color);
export const scoreLabel = (s: number | null | undefined) => (s == null ? 'No data' : BANDS.find((b) => s >= b.min)!.label);

/** MapLibre step expression for score → color. */
export const scoreColorExpr = (prop: any[]): any => [
  'step', prop, '#d73027', 20, '#f46d43', 40, '#fee08b', 60, '#a6d96a', 75, '#66bd63', 90, '#1a9850',
];

const TZ = 'Asia/Tbilisi';
export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '—';
export const fmtDay = (iso: string) =>
  new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
export const fmtDayTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ });
export const fmtAgo = (iso: string | null | undefined) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
export const hourLocal = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }));

export const num = (v: number | null | undefined, d = 0, unit = '') => (v == null ? '—' : `${v.toFixed(d)}${unit}`);

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const WATER_TYPE_LABEL: Record<string, string> = {
  river: 'River', lake: 'Lake', reservoir: 'Reservoir', pond: 'Pond', mountain_lake: 'Mountain lake',
};

export const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function weatherText(code: number | null | undefined) {
  if (code == null) return '—';
  if (code >= 95) return 'Thunderstorm';
  if (code >= 80) return 'Showers';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 61) return 'Rain';
  if (code >= 51) return 'Drizzle';
  if (code >= 45) return 'Fog';
  if (code === 3) return 'Overcast';
  if (code === 2) return 'Partly cloudy';
  if (code === 1) return 'Mostly clear';
  return 'Clear';
}

export const windDirText = (deg: number | null | undefined) =>
  deg == null ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8];
