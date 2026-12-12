import SunCalc from 'suncalc';

const RAD = 180 / Math.PI;

export interface AstroHour {
  sunAltDeg: number;
  moonAltDeg: number;
  moonIllumination: number; // 0..1
  moonPhase: number;        // 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter
  /** 0..1 solunar intensity: majors at moon transit/anti-transit, minors at moonrise/set. */
  solunar: number;
}

export function astroAt(date: Date, lat: number, lon: number): AstroHour {
  const sun = SunCalc.getPosition(date, lat, lon);
  const moon = SunCalc.getMoonPosition(date, lat, lon);
  const ill = SunCalc.getMoonIllumination(date);
  return {
    sunAltDeg: sun.altitude * RAD,
    moonAltDeg: moon.altitude * RAD,
    moonIllumination: ill.fraction,
    moonPhase: ill.phase,
    solunar: solunarIndex(date, lat, lon),
  };
}

/**
 * Solunar index from moon geometry:
 *  - Major periods: moon near upper transit (max altitude) or lower transit (min altitude).
 *    Approximated by |d altitude/dt| ≈ 0 — sampled ±1 h.
 *  - Minor periods: moon crossing the horizon (rise/set).
 *  - New/full moon amplifies both (spring-tide analogue).
 */
export function solunarIndex(date: Date, lat: number, lon: number): number {
  const h = 3600_000;
  const alt = (d: Date) => SunCalc.getMoonPosition(d, lat, lon).altitude * RAD;
  const a0 = alt(date), aP = alt(new Date(date.getTime() - h)), aN = alt(new Date(date.getTime() + h));
  const rate = Math.abs(aN - aP) / 2; // deg per hour; ~0 at transit, max near horizon
  const maxRate = 15; // moon moves at most ~15°/h in altitude
  const major = Math.max(0, 1 - rate / (maxRate * 0.25)); // near transit
  const minor = Math.abs(a0) < 4 ? 1 - Math.abs(a0) / 4 : 0;
  const ill = SunCalc.getMoonIllumination(date);
  const springFactor = 0.75 + 0.25 * Math.abs(Math.cos(2 * Math.PI * ill.phase)); // 1 at new/full, 0.75 at quarters
  return Math.min(1, Math.max(major, 0.6 * minor) * springFactor);
}

export function sunTimes(date: Date, lat: number, lon: number) {
  const t = SunCalc.getTimes(date, lat, lon);
  const m = SunCalc.getMoonTimes(date, lat, lon);
  return {
    sunrise: t.sunrise?.toISOString() ?? null,
    sunset: t.sunset?.toISOString() ?? null,
    dawn: t.dawn?.toISOString() ?? null,
    dusk: t.dusk?.toISOString() ?? null,
    moonrise: m.rise?.toISOString() ?? null,
    moonset: m.set?.toISOString() ?? null,
    moonIllumination: SunCalc.getMoonIllumination(date).fraction,
    moonPhase: SunCalc.getMoonIllumination(date).phase,
  };
}

export function moonPhaseName(phase: number): string {
  const names = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];
  return names[Math.round(phase * 8) % 8];
}
