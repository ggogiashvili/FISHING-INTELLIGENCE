/**
 * Server-side translations for every sentence the engine generates (factor explanations,
 * safety warnings, recommendations, labels). The engine emits structured messages
 * ({ k: key, p: params }) and they are rendered per request language.
 */
import { SPECIES_BY_ID } from '../domain/species.ts';

export type Lang = 'en' | 'ka';
export const LANGS: Lang[] = ['en', 'ka'];
export const asLang = (v: unknown): Lang => (v === 'ka' ? 'ka' : 'en');

export interface Msg { k: string; p?: Record<string, string | number> }
export const msg = (k: string, p?: Msg['p']): Msg => ({ k, p });

type Dict = Record<string, string>;

const en: Dict = {
  // water temperature
  'wt.unknown': 'Water temperature unknown',
  'wt.note': 'Water ~{t}°C (modeled) — {rel}. {sp} optimum: {lo}–{hi}°C',
  'wt.within': 'within the optimum',
  'wt.below': 'below the optimum',
  'wt.above': 'above the optimum',
  // season
  'season.spawn': '{sp}: spawning season — feeding reduced',
  'season.peak': '{sp}: peak seasonal feeding period',
  'season.active': 'Seasonally active period',
  'season.low': 'Seasonally low activity',
  // light
  'light.note': '{phase} — {quality} light for this species',
  'phase.night': 'Night', 'phase.lateTwilight': 'Late twilight', 'phase.twilight': 'Dawn/dusk twilight',
  'phase.lowSun': 'Low sun', 'phase.dayOvercast': 'Daytime, overcast', 'phase.dayBright': 'Daytime, bright',
  'quality.prime': 'prime', 'quality.fair': 'fair', 'quality.poor': 'poor',
  // pressure
  'pressure.unknown': 'Pressure trend unavailable',
  'pressure.stable': 'Pressure stable ({d} hPa/24h)',
  'pressure.slowFall': 'Slowly falling pressure ({d} hPa/24h) — fish often feed',
  'pressure.rise': 'Rising pressure after a front ({d} hPa/24h) — bite often slows',
  'pressure.sharpDrop': 'Sharp pressure drop ({d} hPa/24h) — unsettled weather',
  'pressure.preFront': 'Pressure falling ahead of a front ({d} hPa/3h) — short feeding spell likely',
  'pressure.rapidFall': 'Rapid pressure fall ({d} hPa/3h) — storm risk',
  // wind
  'wind.unknown': 'Wind unknown',
  'wind.gusts': 'Dangerous gusts {g} m/s',
  'wind.strong': 'Strong wind {w} m/s',
  'wind.moderate': 'Moderate wind {w} m/s — ripple and oxygenation help',
  'wind.plain': 'Wind {w} m/s',
  // precipitation
  'precip.thunder': 'Thunderstorm — unsafe, especially with carbon rods near water',
  'precip.none': 'No precipitation',
  'precip.light': 'Light rain {p} mm/h',
  'precip.moderate': 'Moderate rain {p} mm/h',
  'precip.heavy': 'Heavy rain {p} mm/h',
  'precip.snow': 'Snowfall',
  // clarity
  'clarity.high': 'High, coloured water (discharge {pct}% vs 60-day median)',
  'clarity.low': 'Low flow (discharge {pct}% vs median) — clear water, spooky fish',
  'clarity.normal': 'Normal flow (discharge {pct}% vs median)',
  'clarity.turbidRain': 'Likely turbid after {r} mm of rain in 72 h',
  'clarity.rainNormal': 'Rain in the last 72 h: {r} mm — clarity likely normal',
  // other factors
  'solunar.on': 'Solunar major/minor period',
  'solunar.off': 'Outside solunar periods',
  'ice.open': 'Open water',
  'ice.yes': 'Likely ice cover — ice fishing only; check ice thickness',
  'ice.no': 'Likely ice cover — this species is rarely caught through the ice',
  'angler.weekend': 'Weekend — more anglers at popular spots',
  'angler.weekday': 'Weekday — lower angler pressure',
  'reports.some': '{s}/{n} recent verified reports successful',
  'reports.none': 'No verified reports yet',
  // safety
  'safety.thunder': 'Thunderstorm expected — stay away from open water.',
  'safety.gusts': 'Gusts up to {g} m/s — boating unsafe.',
  'safety.ice': 'Possible ice cover — check ice thickness before stepping on it.',
  // labels
  'score.excellent': 'Excellent', 'score.veryGood': 'Very good', 'score.good': 'Good',
  'score.moderate': 'Moderate', 'score.poor': 'Poor', 'score.veryPoor': 'Very poor',
  'conf.high': 'High', 'conf.medium': 'Medium', 'conf.low': 'Low',
  'act.high': 'High', 'act.moderate': 'Moderate', 'act.low': 'Low', 'act.veryLow': 'Very low',
  // recommendation
  'rec.today': 'today', 'rec.tomorrow': 'tomorrow',
  'rec.even': 'fairly even {a}–{b}, peak around {peak}',
  'rec.headline': 'Best opportunity {when}: {range} ({label}, {score}/100). Target: {sp} — {technique} with {bait}.',
  'rec.or': ' or ',
  // calibration & data
  'cal.yes': 'Probability calibrated on {n} verified reports (Brier score {b}).',
  'cal.no': 'Not yet calibrated: {v} / {r} verified catch reports. Scores show relative suitability, not probabilities.',
  'water.method': 'modeled (Mohseni model: smoothed air temperature → water temperature)',
  'water.dischargeSource': 'Copernicus GloFAS (modelled)',
  'basis.forecast': 'forecast', 'basis.medium': 'medium-range forecast', 'basis.extended': 'extended forecast — low reliability',
  'analytics.notice': 'Past dates are model hindcasts (ERA5 reanalysis, or recent weather analysis for the last ~2 weeks): what the model would have predicted, not observed catches. Future dates are forecasts.',
  // moon
  'moon.0': 'New moon', 'moon.1': 'Waxing crescent', 'moon.2': 'First quarter', 'moon.3': 'Waxing gibbous',
  'moon.4': 'Full moon', 'moon.5': 'Waning gibbous', 'moon.6': 'Last quarter', 'moon.7': 'Waning crescent',
  // api
  'err.notFound': 'Location not found',
  'err.noData': 'No weather data yet for this location — the pipeline has not run.',
  'report.thanks': 'Thank you! Your report will be used for calibration once verified.',
  'report.thanksVerified': 'Thank you! Your report was recorded as verified.',
  // alerts
  'alert.title': '{name}: {label} conditions ({score}/100)',
  'alert.body': '{when} · {sp}',
};

const ka: Dict = {
  'wt.unknown': 'წყლის ტემპერატურა უცნობია',
  'wt.note': 'წყალი ~{t}°C (მოდელირებული) — {rel}. {sp}: ოპტიმუმი {lo}–{hi}°C',
  'wt.within': 'ოპტიმუმის ფარგლებშია',
  'wt.below': 'ოპტიმუმზე დაბალია',
  'wt.above': 'ოპტიმუმზე მაღალია',
  'season.spawn': '{sp}: ქვირითობის პერიოდი — კვება შემცირებულია',
  'season.peak': '{sp}: სეზონური კვების პიკი',
  'season.active': 'სეზონურად აქტიური პერიოდი',
  'season.low': 'სეზონურად დაბალი აქტივობა',
  'light.note': '{phase} — ამ სახეობისთვის {quality} განათება',
  'phase.night': 'ღამე', 'phase.lateTwilight': 'გვიანი ბინდი', 'phase.twilight': 'განთიადი / შებინდება',
  'phase.lowSun': 'დაბალი მზე', 'phase.dayOvercast': 'დღე, მოღრუბლული', 'phase.dayBright': 'დღე, მზიანი',
  'quality.prime': 'იდეალური', 'quality.fair': 'საშუალო', 'quality.poor': 'არახელსაყრელი',
  'pressure.unknown': 'წნევის ტენდენცია უცნობია',
  'pressure.stable': 'წნევა სტაბილურია ({d} ჰპა/24 სთ)',
  'pressure.slowFall': 'წნევა ნელა ეცემა ({d} ჰპა/24 სთ) — თევზი ხშირად აქტიურად იკვებება',
  'pressure.rise': 'ფრონტის შემდეგ წნევა იმატებს ({d} ჰპა/24 სთ) — კბენა ხშირად სუსტდება',
  'pressure.sharpDrop': 'წნევის მკვეთრი ვარდნა ({d} ჰპა/24 სთ) — არამდგრადი ამინდი',
  'pressure.preFront': 'ფრონტის წინ წნევა ეცემა ({d} ჰპა/3 სთ) — მოსალოდნელია ხანმოკლე აქტიური კვება',
  'pressure.rapidFall': 'წნევის სწრაფი ვარდნა ({d} ჰპა/3 სთ) — ქარიშხლის რისკი',
  'wind.unknown': 'ქარი უცნობია',
  'wind.gusts': 'ქარის საშიში შემოტევები {g} მ/წმ',
  'wind.strong': 'ძლიერი ქარი {w} მ/წმ',
  'wind.moderate': 'ზომიერი ქარი {w} მ/წმ — ტალღა და წყლის ჟანგბადით გაჯერება ხელს უწყობს',
  'wind.plain': 'ქარი {w} მ/წმ',
  'precip.thunder': 'ჭექა-ქუხილი — სახიფათოა, განსაკუთრებით ნახშირბადის ანკესით წყალთან',
  'precip.none': 'ნალექი არ არის',
  'precip.light': 'მსუბუქი წვიმა {p} მმ/სთ',
  'precip.moderate': 'ზომიერი წვიმა {p} მმ/სთ',
  'precip.heavy': 'ძლიერი წვიმა {p} მმ/სთ',
  'precip.snow': 'თოვლი',
  'clarity.high': 'მაღალი, ამღვრეული წყალი (ხარჯი {pct}% 60-დღიან მედიანასთან შედარებით)',
  'clarity.low': 'დაბალი ხარჯი ({pct}% მედიანასთან შედარებით) — გამჭვირვალე წყალი, ფრთხილი თევზი',
  'clarity.normal': 'ნორმალური ხარჯი ({pct}% მედიანასთან შედარებით)',
  'clarity.turbidRain': '72 საათში {r} მმ წვიმის შემდეგ წყალი სავარაუდოდ ამღვრეულია',
  'clarity.rainNormal': 'ბოლო 72 საათის ნალექი: {r} მმ — გამჭვირვალობა სავარაუდოდ ნორმალურია',
  'solunar.on': 'სოლუნარული აქტიური პერიოდი',
  'solunar.off': 'სოლუნარული პერიოდის გარეთ',
  'ice.open': 'ღია წყალი',
  'ice.yes': 'სავარაუდოდ ყინულით დაფარული — მხოლოდ ყინულზე თევზაობა; შეამოწმეთ ყინულის სისქე',
  'ice.no': 'სავარაუდოდ ყინულით დაფარული — ეს სახეობა ყინულიდან იშვიათად ებმება',
  'angler.weekend': 'შაბათ-კვირა — პოპულარულ ადგილებზე მეტი მეთევზეა',
  'angler.weekday': 'სამუშაო დღე — ნაკლები მეთევზე',
  'reports.some': 'ბოლო დადასტურებული ანგარიშებიდან წარმატებულია {s}/{n}',
  'reports.none': 'დადასტურებული ანგარიშები ჯერ არ არის',
  'safety.thunder': 'მოსალოდნელია ჭექა-ქუხილი — მოერიდეთ ღია წყალს.',
  'safety.gusts': 'ქარის შემოტევები {g} მ/წმ-მდე — ნავით გასვლა სახიფათოა.',
  'safety.ice': 'შესაძლოა ყინული იყოს — ყინულზე გასვლამდე შეამოწმეთ მისი სისქე.',
  'score.excellent': 'შესანიშნავი', 'score.veryGood': 'ძალიან კარგი', 'score.good': 'კარგი',
  'score.moderate': 'საშუალო', 'score.poor': 'სუსტი', 'score.veryPoor': 'ძალიან სუსტი',
  'conf.high': 'მაღალი', 'conf.medium': 'საშუალო', 'conf.low': 'დაბალი',
  'act.high': 'მაღალი', 'act.moderate': 'ზომიერი', 'act.low': 'დაბალი', 'act.veryLow': 'ძალიან დაბალი',
  'rec.today': 'დღეს', 'rec.tomorrow': 'ხვალ',
  'rec.even': 'თანაბრად {a}–{b}, პიკი დაახლოებით {peak}-ზე',
  'rec.headline': 'საუკეთესო შესაძლებლობა {when}: {range} ({label}, {score}/100). სამიზნე: {sp} — {technique}; სატყუარა: {bait}.',
  'rec.or': ' ან ',
  'cal.yes': 'ალბათობა დაკალიბრებულია {n} დადასტურებულ ანგარიშზე (ბრაიერის ქულა {b}).',
  'cal.no': 'ჯერ არ არის დაკალიბრებული: {v} / {r} დადასტურებული ანგარიში. ქულა ასახავს შედარებით ხელსაყრელობას და არა ალბათობას.',
  'water.method': 'მოდელირებული (მოჰსენის მოდელი: ჰაერის გასაშუალოებული ტემპერატურიდან — წყლის ტემპერატურა)',
  'water.dischargeSource': 'Copernicus GloFAS (მოდელირებული)',
  'basis.forecast': 'პროგნოზი', 'basis.medium': 'საშუალოვადიანი პროგნოზი', 'basis.extended': 'გახანგრძლივებული პროგნოზი — დაბალი სანდოობა',
  'analytics.notice': 'წარსული თარიღები მოდელის რეტროსპექტული შეფასებაა (ERA5 რეანალიზი, ბოლო ~2 კვირისთვის — ამინდის ანალიზი): ასე შეაფასებდა მოდელი მაშინ და არა რეალურად დაჭერილი თევზი. მომავალი თარიღები პროგნოზია.',
  'moon.0': 'ახალი მთვარე', 'moon.1': 'მზარდი ნამგალა', 'moon.2': 'პირველი მეოთხედი', 'moon.3': 'მზარდი მთვარე',
  'moon.4': 'სავსე მთვარე', 'moon.5': 'კლებადი მთვარე', 'moon.6': 'ბოლო მეოთხედი', 'moon.7': 'კლებადი ნამგალა',
  'err.notFound': 'ადგილი ვერ მოიძებნა',
  'err.noData': 'ამ ადგილისთვის ამინდის მონაცემები ჯერ არ არის — მონაცემთა განახლება ჯერ არ შესრულებულა.',
  'report.thanks': 'გმადლობთ! დადასტურების შემდეგ თქვენი ანგარიში კალიბრაციისთვის იქნება გამოყენებული.',
  'report.thanksVerified': 'გმადლობთ! თქვენი ანგარიში დადასტურებულად აღირიცხა.',
  'alert.title': '{name}: {label} პირობები ({score}/100)',
  'alert.body': '{when} · {sp}',
};

const DICTS: Record<Lang, Dict> = { en, ka };

const fmtNum = (lang: Lang, v: number) => {
  const s = Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10);
  return lang === 'ka' ? s.replace('.', ',') : s;
};

export function spName(lang: Lang, id: string) {
  const s = SPECIES_BY_ID.get(id);
  return s ? (lang === 'ka' ? s.nameKa : s.nameEn) : id;
}

export function t(lang: Lang, key: string, p?: Msg['p']): string {
  let s = DICTS[lang][key] ?? en[key] ?? key;
  if (p) {
    s = s.replace(/\{(\w+)\}/g, (_, name) => {
      const v = p[name];
      if (v === undefined) return '';
      if (name === 'sp' && typeof v === 'string') return spName(lang, v);
      // Nested message keys are written as "@key".
      if (typeof v === 'string' && v.startsWith('@')) return t(lang, v.slice(1));
      // Parameters named "d" are deltas and always carry a sign.
      if (name === 'd' && typeof v === 'number') return (v >= 0 ? '+' : '') + fmtNum(lang, v);
      return typeof v === 'number' ? fmtNum(lang, v) : v;
    });
  }
  return s;
}

/** Render a message; plain strings (legacy rows) pass through unchanged. */
export const render = (lang: Lang, m: Msg | string): string => (typeof m === 'string' ? m : t(lang, m.k, m.p));
