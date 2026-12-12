import { currentLang } from './i18n';

export interface Meta {
  modelVersion: string;
  scoreBands: { min: number; key: string; label: string; color: string }[];
  calibration: CalibrationStatus;
  species: { id: string; name: string; nameEn: string; nameKa: string; latin: string; waterTypes: string[]; techniques: string[] }[];
  techniques: string[];
  regions: string[];
  waterTypes: string[];
}

export interface CalibrationStatus { calibrated: boolean; verifiedReports: number; required: number; brier: number | null; message: string }

export interface LocationSummary {
  id: string; name: string; nameEn: string; nameKa: string; waterType: string; waterBody: string; region: string;
  lat: number; lon: number; elevation: number;
  access: { road: string; parking: boolean; walkMin: number; difficulty: 'easy' | 'moderate' | 'hard' };
  facilities: string[]; boatLaunch: boolean; safety: string | null; coordVerified: boolean; source: string; osmId: string | null;
  species: string[];
  now: { score: number; label: string; confidence: number; waterTempC: number | null; speciesScores: Record<string, number>; safety: string[]; computedAt: string } | null;
  weather: { tempC: number | null; windMs: number | null; gustMs: number | null; precipMm: number | null; cloudPct: number | null; code: number | null; retrievedAt: string } | null;
}

export interface Grid { hours: string[]; nowIndex: number; species: string | null; scores: Record<string, (number | null)[]>; confidence: Record<string, (number | null)[]> }

export interface Window { start: string; end: string; peak: number }
export interface Tackle { bait: string[]; technique: string; tackle: string }

export interface Recommendation {
  headline: string; window: { start: string; end: string } | null; score: number; label: string; speciesId: string | null;
  bait: string[]; technique: string | null; tackle: string | null; reasons: string[]; cautions: string[]; basis: string;
}

export interface Profile {
  location: Omit<LocationSummary, 'species' | 'now' | 'weather'>;
  isFavorite: boolean;
  now: {
    ts: string; score: number; label: string; confidence: number; confidenceLabel: string; confidenceLevel: 'high' | 'medium' | 'low';
    probability: number | null; probabilityNote: string; safety: string[]; topSpecies: string | null;
    explanation: { positive: string[]; negative: string[] };
    weather: {
      tempC: number | null; humidity: number | null; pressureHpa: number | null; pressureTrend3h: number | null; pressureTrend24h: number | null;
      windMs: number | null; windDir: number | null; gustMs: number | null; cloudPct: number | null; precipMm: number | null;
      rain24h: number; rain72h: number; code: number | null; source: string; retrievedAt: string; quality: string;
    };
    water: {
      tempC: number | null; tempMethod: string; ice: boolean; turbidityIndex: number;
      dischargeM3s: number | null; dischargeRatio: number | null; dischargeSource: string | null; dischargeRetrievedAt: string | null;
    };
    astronomy: { sunrise: string | null; sunset: string | null; moonrise: string | null; moonset: string | null; moonIllumination: number; moonPhaseName: string; solunar: number };
  };
  recommendation: { today: Recommendation | null; tomorrow: Recommendation | null };
  hourly: {
    ts: string; score: number; confidence: number; kind: string; tempC: number | null; windMs: number | null; gustMs: number | null;
    precipMm: number | null; cloudPct: number | null; pressureHpa: number | null; waterTempC: number | null; code: number | null;
    species: Record<string, number>;
  }[];
  daily: {
    date: string; best: number; mean: number; confidence: number; windows: Window[]; tempMin: number | null; tempMax: number | null;
    precipMm: number; windMax: number; species: Record<string, number>; hoursCovered: number; basis: string; reliability: string;
  }[];
  species: {
    id: string; name: string; nameEn: string; nameKa: string; latin: string; abundance: number; evidence: string;
    score: number | null; activity: number | null; activityLabel: string | null;
    temp: { optLo: number; optHi: number }; spawnMonths: number[]; monthly: number[];
    feeding: string; bestHoursNote: string; bestHoursToday: Window[]; tackleNow: Tackle; allTechniques: string[];
    explanation: { positive: string[]; negative: string[] } | null;
    hindcastMonthly: (number | null)[] | null; reports: { total: number; successful: number };
  }[];
  dataStatus: {
    modelVersion: string; predictionTimestamp: string; weatherSource: string; weatherRetrievedAt: string; weatherAgeMin: number | null;
    stale: boolean; hasDischarge: boolean; verifiedReports: number; calibration: CalibrationStatus;
  };
}

export interface Analytics {
  location: { id: string; name: string };
  notice: string;
  daily: { date: string; kind: string; best: number; mean: number; bestHour: number | null; tempC: number | null; precipMm: number; species: Record<string, number> }[];
  monthly: { month: string; days: number; meanScore: number | null; meanBest: number | null; tempC: number | null; precipMm: number; kinds: string[]; species: Record<string, number | null> }[];
}

export interface CompareRow { id: string; name: string; region: string; waterType: string; days: { date: string; best: number; mean: number; bestHour: number | null }[] }

export interface User { id: number; email: string; displayName: string; role: 'user' | 'trusted' | 'moderator' | 'admin'; lang: string; createdAt: string }
export interface AlertRule { id: number; locationId: string; speciesId: string | null; minScore: number; active: boolean; lastFiredAt: string | null }
export interface Notification { id: number; kind: string; title: string; body: string | null; locationId: string | null; targetTs: string | null; createdAt: string; read: boolean }

export interface OsmLayers {
  attribution: string; importedAt: string | null;
  points: GeoJSON.FeatureCollection; areas: GeoJSON.FeatureCollection;
}

export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

const withLang = (url: string) => `${url}${url.includes('?') ? '&' : '?'}lang=${currentLang()}`;

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(withLang(url), {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new ApiError(r.status, j.error ?? `HTTP ${r.status}`);
  }
  return r.json();
}
const get = <T>(url: string) => req<T>('GET', url);

export const api = {
  meta: () => get<Meta>('/api/meta'),
  locations: () => get<LocationSummary[]>('/api/locations'),
  grid: (species?: string) => get<Grid>(`/api/scores/grid?hours=168${species ? `&species=${species}` : ''}`),
  profile: (id: string, species?: string) => get<Profile>(`/api/locations/${id}${species ? `?species=${species}` : ''}`),
  analytics: (id: string) => get<Analytics>(`/api/locations/${id}/analytics`),
  compare: (ids: string[], species?: string) => get<CompareRow[]>(`/api/compare?ids=${ids.join(',')}${species ? `&species=${species}` : ''}`),
  status: () => get<any>('/api/status'),
  osmLayers: () => get<OsmLayers>('/api/layers/osm'),
  report: (body: unknown) => req<{ id: number; status: string; message: string }>('POST', '/api/reports', body),

  me: () => get<{ user: User | null; unreadNotifications?: number }>('/api/auth/me'),
  login: (email: string, password: string) => req<{ user: User }>('POST', '/api/auth/login', { email, password }),
  register: (email: string, password: string, displayName: string, lang: string) => req<{ user: User }>('POST', '/api/auth/register', { email, password, displayName, lang }),
  logout: () => req<{ ok: true }>('POST', '/api/auth/logout', {}),
  updateMe: (patch: { lang?: string; displayName?: string }) => req<{ user: User }>('PATCH', '/api/me', patch),

  favorites: () => get<string[]>('/api/me/favorites'),
  addFavorite: (id: string) => req('PUT', `/api/me/favorites/${id}`),
  removeFavorite: (id: string) => req('DELETE', `/api/me/favorites/${id}`),
  alerts: () => get<AlertRule[]>('/api/me/alerts'),
  createAlert: (a: { locationId: string; speciesId?: string; minScore: number }) => req<{ id: number }>('POST', '/api/me/alerts', a),
  deleteAlert: (id: number) => req('DELETE', `/api/me/alerts/${id}`),
  notifications: () => get<Notification[]>('/api/me/notifications'),
  markRead: () => req('POST', '/api/me/notifications/read', {}),
  myReports: () => get<any[]>('/api/me/reports'),

  modReports: (status: string) => get<any[]>(`/api/mod/reports?status=${status}`),
  moderate: (id: number, action: 'verify' | 'reject', note?: string) => req<{ ok: true; promoted: boolean }>('POST', `/api/mod/reports/${id}`, { action, note }),
  users: () => get<any[]>('/api/admin/users'),
  setRole: (id: number, role: string) => req('POST', `/api/admin/users/${id}/role`, { role }),
  osmImport: () => req<any>('POST', '/api/admin/osm-import', {}),
};
