export const BANDS = [
  { min: 90, key: 'excellent', color: '#1a9850' },
  { min: 75, key: 'veryGood', color: '#66bd63' },
  { min: 60, key: 'good', color: '#a6d96a' },
  { min: 40, key: 'moderate', color: '#fee08b' },
  { min: 20, key: 'poor', color: '#f46d43' },
  { min: 0, key: 'veryPoor', color: '#d73027' },
];

export const BAND_LABELS: Record<string, Record<string, string>> = {
  en: { excellent: 'Excellent', veryGood: 'Very good', good: 'Good', moderate: 'Moderate', poor: 'Poor', veryPoor: 'Very poor', none: 'No data' },
  ka: { excellent: 'შესანიშნავი', veryGood: 'ძალიან კარგი', good: 'კარგი', moderate: 'საშუალო', poor: 'სუსტი', veryPoor: 'ძალიან სუსტი', none: 'მონაცემი არ არის' },
};

export const scoreColor = (s: number | null | undefined) => (s == null ? '#6b7d8a' : BANDS.find((b) => s >= b.min)!.color);
export const scoreLabel = (s: number | null | undefined, lang: string) =>
  BAND_LABELS[lang][s == null ? 'none' : BANDS.find((b) => s >= b.min)!.key];

/** MapLibre step expression for score → color. */
export const scoreColorExpr = (prop: any[]): any => [
  'step', prop, '#d73027', 20, '#f46d43', 40, '#fee08b', 60, '#a6d96a', 75, '#66bd63', 90, '#1a9850',
];

const TZ = 'Asia/Tbilisi';

// Georgian names are built in: many browsers (and embedded webviews) ship without Georgian locale data.
const KA_WD = ['კვ', 'ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ'];
const KA_MON = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
const KA_MON_LONG = ['იანვარი', 'თებერვალი', 'მარტი', 'აპრილი', 'მაისი', 'ივნისი', 'ივლისი', 'აგვისტო', 'სექტემბერი', 'ოქტომბერი', 'ნოემბერი', 'დეკემბერი'];
/** Calendar parts in Tbilisi time (UTC+4, no DST). */
const tbParts = (d: Date) => {
  const x = new Date(d.getTime() + 4 * 3600_000);
  return { wd: x.getUTCDay(), day: x.getUTCDate(), mon: x.getUTCMonth(), year: x.getUTCFullYear(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
};
const pad = (n: number) => String(n).padStart(2, '0');
const isKa = (locale: string) => locale.startsWith('ka');
const asDate = (iso: string) => new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso);

export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }) : '—';
export const fmtDay = (iso: string, locale: string) => {
  if (isKa(locale)) { const p = tbParts(asDate(iso)); return `${KA_WD[p.wd]}, ${p.day} ${KA_MON[p.mon]}`; }
  return asDate(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });
};
export const fmtTick = (iso: string, locale: string) => {
  if (isKa(locale)) { const p = tbParts(asDate(iso)); return `${KA_WD[p.wd]} ${p.day}`; }
  return asDate(iso).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', timeZone: TZ });
};
export const fmtDayTime = (iso: string, locale: string) => {
  if (isKa(locale)) { const p = tbParts(new Date(iso)); return `${KA_WD[p.wd]}, ${p.day} ${KA_MON[p.mon]}, ${pad(p.hh)}:${pad(p.mm)}`; }
  return new Date(iso).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: TZ });
};
export const fmtMonth = (ym: string, locale: string) => {
  if (isKa(locale)) return `${KA_MON_LONG[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
  return new Date(ym + '-15T00:00:00Z').toLocaleDateString(locale, { month: 'long', year: 'numeric' });
};
export const fmtAgo = (iso: string | null | undefined, t: (k: string, p?: any) => string) => {
  if (!iso) return t('ago.never');
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return t('ago.now');
  if (m < 60) return t('ago.min', { n: m });
  const h = Math.round(m / 60);
  return h < 48 ? t('ago.h', { n: h }) : t('ago.d', { n: Math.round(h / 24) });
};
export const hourLocal = (iso: string) => Number(new Date(iso).toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: TZ }));

export const num = (v: number | null | undefined, d = 0, unit = '', lang = 'en') => {
  if (v == null) return '—';
  const s = v.toFixed(d);
  return (lang === 'ka' ? s.replace('.', ',') : s) + unit;
};

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export function weatherKey(code: number | null | undefined) {
  if (code == null) return null;
  if (code >= 95) return 'wx.thunder';
  if (code >= 80) return 'wx.showers';
  if (code >= 71 && code <= 77) return 'wx.snow';
  if (code >= 61) return 'wx.rain';
  if (code >= 51) return 'wx.drizzle';
  if (code >= 45) return 'wx.fog';
  if (code === 3) return 'wx.overcast';
  if (code === 2) return 'wx.partly';
  if (code === 1) return 'wx.mostlyClear';
  return 'wx.clear';
}

export const windDir = (deg: number | null | undefined, t: (k: string) => string) =>
  deg == null ? '' : t('dir').split(',')[Math.round(deg / 45) % 8];

export const endOfHour = (iso: string) => new Date(Date.parse(iso) + 3600_000).toISOString();
