/**
 * Seed list of Georgian fishing locations.
 *
 * PROVENANCE: hand-compiled starter set. Coordinates are approximate (±1–2 km) and flagged
 * `coord_verified = 0` until checked against OpenStreetMap (Phase 2 OSM import replaces this).
 * Species presence uses evidence levels:
 *   literature – widely documented for this water body
 *   assumed    – plausible from basin/habitat, awaiting verification by reports
 * Occupied territories are excluded because they cannot be visited legally.
 */
import type { WaterType } from './species.ts';

type Ev = 'literature' | 'assumed';
export interface SeedLocation {
  id: string; name: string; nameKa: string; type: WaterType; body: string; region: string;
  lat: number; lon: number; elev: number;
  access: { road: string; parking: boolean; walkMin: number; difficulty: 'easy' | 'moderate' | 'hard' };
  facilities: string[]; boat: boolean; popularity: number; safety?: string;
  species: Record<string, [number, Ev]>;
}

const easy = (road = 'paved'): SeedLocation['access'] => ({ road, parking: true, walkMin: 5, difficulty: 'easy' });
const mod = (road = 'gravel', walkMin = 15): SeedLocation['access'] => ({ road, parking: true, walkMin, difficulty: 'moderate' });
const hard = (road = 'dirt / 4x4', walkMin = 30): SeedLocation['access'] => ({ road, parking: false, walkMin, difficulty: 'hard' });

export const SEED_LOCATIONS: SeedLocation[] = [
  // ── Tbilisi ──────────────────────────────────────────────────────────────
  { id: 'tbilisi_sea', name: 'Tbilisi Sea', nameKa: 'თბილისის ზღვა', type: 'reservoir', body: 'Tbilisi Reservoir', region: 'Tbilisi',
    lat: 41.763, lon: 44.818, elev: 530, access: easy(), facilities: ['parking', 'cafe', 'boat rental', 'shop'], boat: true, popularity: 0.95,
    species: { common_carp: [0.8, 'literature'], crucian_carp: [0.7, 'literature'], wels_catfish: [0.5, 'literature'], zander: [0.5, 'assumed'], bream: [0.6, 'assumed'], silver_carp: [0.5, 'assumed'], grass_carp: [0.4, 'assumed'], perch: [0.4, 'assumed'] } },
  { id: 'lisi_lake', name: 'Lisi Lake', nameKa: 'ლისის ტბა', type: 'lake', body: 'Lisi', region: 'Tbilisi',
    lat: 41.744, lon: 44.732, elev: 620, access: easy(), facilities: ['parking', 'cafe', 'walking path'], boat: false, popularity: 0.85,
    species: { common_carp: [0.6, 'assumed'], crucian_carp: [0.7, 'assumed'], perch: [0.3, 'assumed'] } },
  { id: 'turtle_lake', name: 'Turtle Lake', nameKa: 'კუს ტბა', type: 'lake', body: 'Kus Tba', region: 'Tbilisi',
    lat: 41.687, lon: 44.758, elev: 690, access: easy(), facilities: ['parking', 'cafe'], boat: false, popularity: 0.6,
    species: { crucian_carp: [0.6, 'assumed'], common_carp: [0.4, 'assumed'] } },

  // ── Kvemo Kartli ─────────────────────────────────────────────────────────
  { id: 'jandari', name: 'Jandari Lake', nameKa: 'ჯანდარის ტბა', type: 'lake', body: 'Jandari', region: 'Kvemo Kartli',
    lat: 41.44, lon: 45.18, elev: 290, access: mod(), facilities: ['parking'], boat: true, popularity: 0.7,
    safety: 'Lake straddles the Georgia–Azerbaijan border; stay on the Georgian shore.',
    species: { common_carp: [0.8, 'literature'], wels_catfish: [0.6, 'literature'], zander: [0.6, 'assumed'], crucian_carp: [0.7, 'assumed'], bream: [0.5, 'assumed'], pike: [0.3, 'assumed'], silver_carp: [0.4, 'assumed'] } },
  { id: 'tsalka', name: 'Tsalka Reservoir', nameKa: 'წალკის წყალსაცავი', type: 'reservoir', body: 'Khrami', region: 'Kvemo Kartli',
    lat: 41.585, lon: 44.075, elev: 1500, access: mod(), facilities: ['parking'], boat: true, popularity: 0.65,
    species: { whitefish: [0.6, 'literature'], common_carp: [0.6, 'assumed'], crucian_carp: [0.7, 'assumed'], khramulya: [0.4, 'assumed'] } },
  { id: 'kumisi', name: 'Kumisi Lake', nameKa: 'კუმისის ტბა', type: 'lake', body: 'Kumisi', region: 'Kvemo Kartli',
    lat: 41.596, lon: 44.913, elev: 480, access: mod(), facilities: ['parking'], boat: false, popularity: 0.5,
    species: { common_carp: [0.6, 'assumed'], crucian_carp: [0.7, 'assumed'], silver_carp: [0.3, 'assumed'] } },
  { id: 'khrami_red_bridge', name: 'Khrami River (lower)', nameKa: 'ხრამი (ქვემო წელი)', type: 'river', body: 'Khrami', region: 'Kvemo Kartli',
    lat: 41.33, lon: 45.1, elev: 300, access: mod(), facilities: [], boat: false, popularity: 0.5,
    species: { khramulya: [0.7, 'literature'], barbel: [0.6, 'assumed'], chub: [0.5, 'assumed'], wels_catfish: [0.3, 'assumed'] } },

  // ── Mtskheta-Mtianeti ────────────────────────────────────────────────────
  { id: 'zhinvali', name: 'Zhinvali Reservoir', nameKa: 'ჟინვალის წყალსაცავი', type: 'reservoir', body: 'Aragvi', region: 'Mtskheta-Mtianeti',
    lat: 42.128, lon: 44.766, elev: 810, access: easy(), facilities: ['parking', 'viewpoint'], boat: false, popularity: 0.6,
    safety: "Tbilisi drinking-water source: fishing may be restricted in parts of the reservoir — check local rules.",
    species: { brown_trout: [0.5, 'literature'], khramulya: [0.4, 'assumed'], chub: [0.4, 'assumed'], common_carp: [0.3, 'assumed'] } },
  { id: 'bazaleti', name: 'Bazaleti Lake', nameKa: 'ბაზალეთის ტბა', type: 'lake', body: 'Bazaleti', region: 'Mtskheta-Mtianeti',
    lat: 42.042, lon: 44.689, elev: 880, access: mod(), facilities: ['parking', 'cafe'], boat: true, popularity: 0.6,
    species: { common_carp: [0.7, 'assumed'], crucian_carp: [0.8, 'assumed'], perch: [0.3, 'assumed'] } },
  { id: 'aragvi_pasanauri', name: 'Aragvi at Pasanauri', nameKa: 'არაგვი (ფასანაური)', type: 'river', body: 'Aragvi', region: 'Mtskheta-Mtianeti',
    lat: 42.35, lon: 44.69, elev: 1050, access: easy(), facilities: ['parking', 'guesthouses'], boat: false, popularity: 0.7,
    safety: 'Fast, cold water; snowmelt raises levels sharply in May–June.',
    species: { brown_trout: [0.7, 'literature'], chub: [0.3, 'assumed'] } },
  { id: 'aragvi_lower', name: 'Aragvi (lower, Saguramo)', nameKa: 'არაგვი (ქვემო წელი)', type: 'river', body: 'Aragvi', region: 'Mtskheta-Mtianeti',
    lat: 41.9, lon: 44.74, elev: 500, access: easy(), facilities: ['parking'], boat: false, popularity: 0.55,
    species: { khramulya: [0.6, 'assumed'], barbel: [0.5, 'assumed'], chub: [0.6, 'assumed'], brown_trout: [0.3, 'assumed'] } },
  { id: 'mtkvari_mtskheta', name: 'Mtkvari at Mtskheta', nameKa: 'მტკვარი (მცხეთა)', type: 'river', body: 'Mtkvari (Kura)', region: 'Mtskheta-Mtianeti',
    lat: 41.842, lon: 44.718, elev: 460, access: easy(), facilities: ['parking', 'cafe', 'shop'], boat: false, popularity: 0.75,
    species: { barbel: [0.6, 'literature'], khramulya: [0.7, 'literature'], chub: [0.6, 'assumed'], common_carp: [0.3, 'assumed'], wels_catfish: [0.2, 'assumed'] } },

  // ── Shida Kartli ─────────────────────────────────────────────────────────
  { id: 'mtkvari_gori', name: 'Mtkvari at Gori', nameKa: 'მტკვარი (გორი)', type: 'river', body: 'Mtkvari (Kura)', region: 'Shida Kartli',
    lat: 41.98, lon: 44.115, elev: 590, access: easy(), facilities: ['parking', 'shop'], boat: false, popularity: 0.55,
    species: { barbel: [0.6, 'literature'], khramulya: [0.6, 'literature'], chub: [0.6, 'assumed'], brown_trout: [0.2, 'assumed'] } },

  // ── Samtskhe-Javakheti ───────────────────────────────────────────────────
  { id: 'paravani', name: 'Paravani Lake', nameKa: 'ფარავნის ტბა', type: 'mountain_lake', body: 'Paravani', region: 'Samtskhe-Javakheti',
    lat: 41.455, lon: 43.81, elev: 2073, access: mod('paved / gravel', 5), facilities: ['parking', 'guesthouses'], boat: true, popularity: 0.75,
    safety: 'Freezes in winter. Never walk on ice without checking thickness (≥10 cm for one person).',
    species: { whitefish: [0.5, 'literature'], crucian_carp: [0.6, 'assumed'], common_carp: [0.5, 'assumed'], brown_trout: [0.4, 'assumed'], khramulya: [0.3, 'assumed'] } },
  { id: 'tabatskuri', name: 'Tabatskuri Lake', nameKa: 'ტაბაწყურის ტბა', type: 'mountain_lake', body: 'Tabatskuri', region: 'Samtskhe-Javakheti',
    lat: 41.65, lon: 43.625, elev: 1991, access: hard(), facilities: [], boat: false, popularity: 0.5,
    safety: 'Remote; road can be impassable after rain or snow. Freezes in winter.',
    species: { brown_trout: [0.6, 'literature'], whitefish: [0.6, 'literature'], crucian_carp: [0.4, 'assumed'] } },
  { id: 'khanchali', name: 'Khanchali Lake', nameKa: 'ხანჩალის ტბა', type: 'mountain_lake', body: 'Khanchali', region: 'Samtskhe-Javakheti',
    lat: 41.265, lon: 43.565, elev: 1928, access: mod(), facilities: [], boat: false, popularity: 0.35,
    species: { crucian_carp: [0.6, 'assumed'], common_carp: [0.4, 'assumed'], whitefish: [0.3, 'assumed'] } },
  { id: 'kartsakhi', name: 'Kartsakhi Lake', nameKa: 'ქარწახის ტბა', type: 'mountain_lake', body: 'Kartsakhi', region: 'Samtskhe-Javakheti',
    lat: 41.215, lon: 43.265, elev: 1799, access: mod(), facilities: [], boat: false, popularity: 0.35,
    safety: 'Border lake with Türkiye — respect border-zone signage.',
    species: { crucian_carp: [0.6, 'assumed'], common_carp: [0.4, 'assumed'], whitefish: [0.3, 'assumed'], brown_trout: [0.3, 'assumed'] } },
  { id: 'saghamo', name: 'Saghamo Lake', nameKa: 'საღამოს ტბა', type: 'mountain_lake', body: 'Saghamo', region: 'Samtskhe-Javakheti',
    lat: 41.305, lon: 43.745, elev: 1996, access: mod('paved', 5), facilities: [], boat: false, popularity: 0.4,
    species: { crucian_carp: [0.6, 'assumed'], common_carp: [0.4, 'assumed'], whitefish: [0.3, 'assumed'] } },
  { id: 'madatapa', name: 'Madatapa Lake', nameKa: 'მადატაფას ტბა', type: 'mountain_lake', body: 'Madatapa', region: 'Samtskhe-Javakheti',
    lat: 41.18, lon: 43.785, elev: 2108, access: hard(), facilities: [], boat: false, popularity: 0.25,
    safety: 'Part of Javakheti Protected Areas — check permitted zones before fishing.',
    species: { crucian_carp: [0.5, 'assumed'], common_carp: [0.3, 'assumed'] } },
  { id: 'mtkvari_borjomi', name: 'Mtkvari at Borjomi', nameKa: 'მტკვარი (ბორჯომი)', type: 'river', body: 'Mtkvari (Kura)', region: 'Samtskhe-Javakheti',
    lat: 41.84, lon: 43.39, elev: 800, access: easy(), facilities: ['parking', 'cafe', 'guesthouses'], boat: false, popularity: 0.65,
    species: { brown_trout: [0.5, 'literature'], barbel: [0.6, 'assumed'], khramulya: [0.6, 'assumed'], chub: [0.6, 'assumed'] } },

  // ── Kakheti ──────────────────────────────────────────────────────────────
  { id: 'sioni', name: 'Sioni Reservoir', nameKa: 'სიონის წყალსაცავი', type: 'reservoir', body: 'Iori', region: 'Mtskheta-Mtianeti',
    lat: 41.99, lon: 45.03, elev: 1070, access: mod('paved', 10), facilities: ['parking'], boat: true, popularity: 0.55,
    species: { common_carp: [0.6, 'assumed'], crucian_carp: [0.6, 'assumed'], khramulya: [0.5, 'assumed'], barbel: [0.4, 'assumed'], brown_trout: [0.3, 'assumed'], zander: [0.3, 'assumed'] } },
  { id: 'dalismta', name: 'Dali Mta Reservoir', nameKa: 'დალის მთის წყალსაცავი', type: 'reservoir', body: 'Alazani canal', region: 'Kakheti',
    lat: 41.3, lon: 46.18, elev: 450, access: hard('dirt', 10), facilities: [], boat: true, popularity: 0.45,
    species: { common_carp: [0.7, 'assumed'], wels_catfish: [0.5, 'assumed'], zander: [0.4, 'assumed'], crucian_carp: [0.6, 'assumed'], silver_carp: [0.4, 'assumed'], grass_carp: [0.4, 'assumed'] } },
  { id: 'alazani_kvareli', name: 'Alazani near Kvareli', nameKa: 'ალაზანი (ყვარელი)', type: 'river', body: 'Alazani', region: 'Kakheti',
    lat: 41.94, lon: 45.68, elev: 380, access: mod(), facilities: ['parking'], boat: false, popularity: 0.6,
    species: { wels_catfish: [0.6, 'literature'], barbel: [0.6, 'assumed'], common_carp: [0.5, 'assumed'], khramulya: [0.5, 'assumed'], chub: [0.5, 'assumed'], zander: [0.3, 'assumed'] } },
  { id: 'mtkvari_gardabani', name: 'Mtkvari near Gardabani', nameKa: 'მტკვარი (გარდაბანი)', type: 'river', body: 'Mtkvari (Kura)', region: 'Kvemo Kartli',
    lat: 41.46, lon: 45.09, elev: 270, access: mod(), facilities: [], boat: false, popularity: 0.5,
    species: { wels_catfish: [0.6, 'literature'], common_carp: [0.6, 'assumed'], barbel: [0.6, 'assumed'], khramulya: [0.6, 'assumed'], zander: [0.3, 'assumed'], bream: [0.4, 'assumed'] } },

  // ── Imereti ──────────────────────────────────────────────────────────────
  { id: 'rioni_kutaisi', name: 'Rioni at Kutaisi', nameKa: 'რიონი (ქუთაისი)', type: 'river', body: 'Rioni', region: 'Imereti',
    lat: 42.27, lon: 42.705, elev: 130, access: easy(), facilities: ['parking', 'cafe', 'shop'], boat: false, popularity: 0.6,
    species: { barbel: [0.6, 'assumed'], chub: [0.6, 'assumed'], common_carp: [0.3, 'assumed'], wels_catfish: [0.2, 'assumed'] } },
  { id: 'gumati', name: 'Gumati Reservoir', nameKa: 'გუმათის წყალსაცავი', type: 'reservoir', body: 'Rioni', region: 'Imereti',
    lat: 42.335, lon: 42.69, elev: 240, access: mod(), facilities: ['parking'], boat: false, popularity: 0.4,
    species: { common_carp: [0.5, 'assumed'], barbel: [0.5, 'assumed'], chub: [0.5, 'assumed'] } },
  { id: 'tkibuli', name: 'Tkibuli Reservoir', nameKa: 'ტყიბულის წყალსაცავი', type: 'reservoir', body: 'Tkibuli', region: 'Imereti',
    lat: 42.335, lon: 42.96, elev: 550, access: mod(), facilities: ['parking'], boat: false, popularity: 0.4,
    species: { common_carp: [0.5, 'assumed'], crucian_carp: [0.5, 'assumed'], chub: [0.4, 'assumed'], brown_trout: [0.2, 'assumed'] } },

  // ── Racha-Lechkhumi & Kvemo Svaneti ──────────────────────────────────────
  { id: 'shaori', name: 'Shaori Reservoir', nameKa: 'შაორის წყალსაცავი', type: 'reservoir', body: 'Shaori', region: 'Racha-Lechkhumi & Kvemo Svaneti',
    lat: 42.39, lon: 43.065, elev: 1130, access: mod(), facilities: ['parking'], boat: false, popularity: 0.45,
    species: { common_carp: [0.5, 'assumed'], crucian_carp: [0.5, 'assumed'], brown_trout: [0.4, 'assumed'] } },
  { id: 'rioni_oni', name: 'Upper Rioni near Oni', nameKa: 'რიონი (ონი)', type: 'river', body: 'Rioni', region: 'Racha-Lechkhumi & Kvemo Svaneti',
    lat: 42.58, lon: 43.44, elev: 800, access: easy(), facilities: ['parking', 'guesthouses'], boat: false, popularity: 0.5,
    safety: 'Mountain river: sudden rises after rain upstream.',
    species: { brown_trout: [0.6, 'literature'], chub: [0.3, 'assumed'], barbel: [0.3, 'assumed'] } },

  // ── Samegrelo-Zemo Svaneti ───────────────────────────────────────────────
  { id: 'enguri_reservoir', name: 'Enguri (Jvari) Reservoir', nameKa: 'ენგურის წყალსაცავი', type: 'reservoir', body: 'Enguri', region: 'Samegrelo-Zemo Svaneti',
    lat: 42.8, lon: 42.05, elev: 510, access: mod(), facilities: ['parking', 'viewpoint'], boat: false, popularity: 0.4,
    safety: 'Steep banks and fluctuating water level due to hydropower operation.',
    species: { brown_trout: [0.4, 'assumed'], chub: [0.4, 'assumed'], barbel: [0.3, 'assumed'] } },
  { id: 'enguri_khaishi', name: 'Enguri near Khaishi', nameKa: 'ენგური (ხაიში)', type: 'river', body: 'Enguri', region: 'Samegrelo-Zemo Svaneti',
    lat: 42.96, lon: 42.2, elev: 730, access: mod('paved', 10), facilities: [], boat: false, popularity: 0.35,
    safety: 'Powerful glacial river; wading is dangerous.',
    species: { brown_trout: [0.5, 'literature'] } },
  { id: 'paliastomi', name: 'Paliastomi Lake', nameKa: 'პალიასტომის ტბა', type: 'lake', body: 'Paliastomi', region: 'Samegrelo-Zemo Svaneti',
    lat: 42.12, lon: 41.735, elev: 1, access: mod(), facilities: ['parking', 'boat rental'], boat: true, popularity: 0.5,
    safety: 'Part of Kolkheti National Park — fishing allowed only in designated zones.',
    species: { common_carp: [0.6, 'assumed'], crucian_carp: [0.6, 'assumed'], pike: [0.4, 'assumed'], perch: [0.4, 'assumed'], zander: [0.3, 'assumed'], bream: [0.3, 'assumed'] } },

  // ── Adjara ───────────────────────────────────────────────────────────────
  { id: 'chorokhi', name: 'Chorokhi near Batumi', nameKa: 'ჭოროხი', type: 'river', body: 'Chorokhi', region: 'Adjara',
    lat: 41.57, lon: 41.62, elev: 20, access: easy(), facilities: ['parking'], boat: false, popularity: 0.55,
    safety: 'Strong current; Black Sea salmon (protected) migrate here — release any accidental catch.',
    species: { chub: [0.5, 'assumed'], barbel: [0.5, 'assumed'], brown_trout: [0.3, 'assumed'] } },
  { id: 'adjaristskali', name: 'Adjaristskali at Keda', nameKa: 'აჭარისწყალი (ქედა)', type: 'river', body: 'Adjaristskali', region: 'Adjara',
    lat: 41.6, lon: 41.94, elev: 250, access: easy(), facilities: ['parking', 'guesthouses'], boat: false, popularity: 0.5,
    species: { brown_trout: [0.5, 'literature'], chub: [0.5, 'assumed'], barbel: [0.4, 'assumed'] } },
  { id: 'kintrishi', name: 'Kintrishi River', nameKa: 'კინტრიში', type: 'river', body: 'Kintrishi', region: 'Adjara',
    lat: 41.77, lon: 41.85, elev: 150, access: mod('paved', 10), facilities: [], boat: false, popularity: 0.35,
    species: { brown_trout: [0.5, 'assumed'], chub: [0.4, 'assumed'] } },
];

/** Georgian safety notes, keyed by location id. */
export const SAFETY_KA: Record<string, string> = {
  jandari: 'ტბა საქართველო-აზერბაიჯანის საზღვარზე მდებარეობს; დარჩით ქართულ სანაპიროზე.',
  zhinvali: 'თბილისის სასმელი წყლის წყაროა: წყალსაცავის ნაწილში თევზაობა შეიძლება შეზღუდული იყოს — გაეცანით ადგილობრივ წესებს.',
  aragvi_pasanauri: 'სწრაფი, ცივი წყალი; მაის-ივნისში თოვლის დნობა წყლის დონეს მკვეთრად ზრდის.',
  paravani: 'ზამთარში იყინება. ყინულზე არასოდეს გახვიდეთ სისქის შემოწმების გარეშე (ერთი ადამიანისთვის ≥10 სმ).',
  tabatskuri: 'მიუვალი ადგილია; წვიმის ან თოვლის შემდეგ გზა შეიძლება გაუვალი იყოს. ზამთარში იყინება.',
  kartsakhi: 'სასაზღვრო ტბაა თურქეთთან — დაიცავით სასაზღვრო ზონის ნიშნები.',
  madatapa: 'ჯავახეთის დაცული ტერიტორიების ნაწილია — თევზაობამდე გაარკვიეთ დაშვებული ზონები.',
  rioni_oni: 'მთის მდინარეა: ზემო წელში წვიმის შემდეგ წყალი მოულოდნელად მატულობს.',
  enguri_reservoir: 'ციცაბო ნაპირები და ცვალებადი დონე ჰიდროელექტროსადგურის მუშაობის გამო.',
  enguri_khaishi: 'ძლიერი მყინვარული მდინარეა; წყალში შესვლა სახიფათოა.',
  paliastomi: 'კოლხეთის ეროვნული პარკის ნაწილია — თევზაობა მხოლოდ გამოყოფილ ზონებშია ნებადართული.',
  chorokhi: 'ძლიერი დინება; აქ შავი ზღვის ორაგული (დაცული სახეობა) მიგრირებს — შემთხვევით დაჭერილი თევზი გაუშვით.',
};
