/**
 * Species knowledge base.
 *
 * Parameters are drawn from general freshwater-fisheries literature (thermal preferences,
 * spawning seasons, diel activity). They are priors, not truths: the calibration loop and
 * verified catch reports are meant to refine them per region. Every species declares the
 * evidence level of its parameters so the UI can show it.
 */

export type WaterType = 'river' | 'lake' | 'reservoir' | 'pond' | 'mountain_lake';

export interface TackleRule {
  /** Conditions under which this rule applies. All present conditions must match. */
  when?: {
    tempMin?: number;
    tempMax?: number;
    murky?: boolean;
    ice?: boolean;
    night?: boolean;
    months?: number[]; // 1..12
  };
  bait: string[];
  technique: string;
  tackle: string;
}

export interface Species {
  id: string;
  nameEn: string;
  nameKa: string;
  latin: string;
  waterTypes: WaterType[];
  /** Preferred water temperature band and how fast suitability decays outside it (°C, gaussian sigma). */
  temp: { optLo: number; optHi: number; sigmaCold: number; sigmaWarm: number };
  /** Relative seasonal feeding activity, Jan..Dec (0..1), includes spawning dips and feeding peaks. */
  monthly: number[];
  spawnMonths: number[];
  /** Diel activity: relative activity at night, twilight (sun -6°..+10°) and full day. */
  light: { night: number; twilight: number; day: number };
  /** How much overcast sky lifts daytime activity (0..1). */
  overcastBonus: number;
  /** Sensitivity to pressure changes (0 = indifferent, 1 = very sensitive). */
  pressureSensitivity: number;
  /** Preferred wind on still water. */
  windPref: 'calm' | 'moderate' | 'any';
  /** Preference for clear water (1 = needs clear, 0 = indifferent / prefers murky). */
  clarityPref: number;
  /** Tolerance of high, rising, turbid flows (1 = feeds actively in floods). */
  floodTolerance: number;
  moonSensitivity: number;
  iceFishing: boolean;
  tackle: TackleRule[];
  bestHoursNote: string;
  feeding: string;
}

const M = (...v: number[]) => v;

export const SPECIES: Species[] = [
  {
    id: 'brown_trout', nameEn: 'Brown trout', nameKa: 'კალმახი', latin: 'Salmo trutta',
    waterTypes: ['river', 'mountain_lake', 'lake', 'reservoir'],
    temp: { optLo: 8, optHi: 16, sigmaCold: 5, sigmaWarm: 3 },
    monthly: M(0.35, 0.4, 0.6, 0.8, 0.9, 0.85, 0.65, 0.6, 0.85, 0.7, 0.45, 0.35),
    spawnMonths: [10, 11, 12],
    light: { night: 0.3, twilight: 1, day: 0.55 }, overcastBonus: 0.35,
    pressureSensitivity: 0.7, windPref: 'moderate', clarityPref: 0.85, floodTolerance: 0.25,
    moonSensitivity: 0.3, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['small jig (mormyshka)', 'maggot'], technique: 'Ice fishing', tackle: 'Short ice rod, 0.12–0.14 mm line, hook #12–14' },
      { when: { murky: true }, bait: ['earthworm', 'caddis larvae'], technique: 'Bottom / drift fishing', tackle: '0.18 mm line, hook #8–10, light split shot' },
      { when: { tempMax: 7 }, bait: ['weighted nymph', 'small worm'], technique: 'Nymphing / slow drift', tackle: '#4–5 fly rod or UL spinning, 0.14 mm tippet' },
      { when: { months: [6, 7, 8] }, bait: ['dry fly (caddis, mayfly)', 'small wobbler'], technique: 'Fly fishing at dawn/dusk', tackle: '#4–5 fly rod, 0.12–0.14 mm tippet' },
      { bait: ['spinner #1–2', 'small spoon 3–5 g', 'minnow wobbler 4–5 cm'], technique: 'Ultralight spinning', tackle: 'UL rod 1–7 g, 0.08–0.10 PE braid + 0.18 mm fluoro leader' },
    ],
    bestHoursNote: 'Dawn and dusk; overcast days extend the bite.',
    feeding: 'Predatory on drifting insects, larvae and small fish; holds behind rocks and in riffle tails.',
  },
  {
    id: 'rainbow_trout', nameEn: 'Rainbow trout', nameKa: 'ცისარტყელა კალმახი', latin: 'Oncorhynchus mykiss',
    waterTypes: ['pond', 'lake', 'reservoir', 'mountain_lake'],
    temp: { optLo: 10, optHi: 18, sigmaCold: 5, sigmaWarm: 3 },
    monthly: M(0.55, 0.55, 0.7, 0.85, 0.9, 0.8, 0.6, 0.55, 0.8, 0.85, 0.7, 0.6),
    spawnMonths: [2, 3, 4],
    light: { night: 0.25, twilight: 1, day: 0.65 }, overcastBonus: 0.3,
    pressureSensitivity: 0.6, windPref: 'moderate', clarityPref: 0.7, floodTolerance: 0.35,
    moonSensitivity: 0.25, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['mormyshka with maggot', 'small spoon'], technique: 'Ice fishing', tackle: 'Ice rod, 0.14 mm line' },
      { bait: ['PowerBait / paste', 'spoon 3–7 g', 'spinner #2'], technique: 'Spinning or float with paste', tackle: 'Light rod 3–15 g, 0.20 mm mono, hook #8–10' },
    ],
    bestHoursNote: 'Morning and late afternoon; active all day in cool water.',
    feeding: 'Opportunistic; takes insects, pellets, pastes and small lures.',
  },
  {
    id: 'common_carp', nameEn: 'Common carp', nameKa: 'კობრი', latin: 'Cyprinus carpio',
    waterTypes: ['lake', 'reservoir', 'pond', 'river'],
    temp: { optLo: 18, optHi: 26, sigmaCold: 6, sigmaWarm: 4 },
    monthly: M(0.15, 0.15, 0.3, 0.55, 0.75, 0.7, 0.85, 0.9, 1, 0.75, 0.4, 0.2),
    spawnMonths: [5, 6],
    light: { night: 0.75, twilight: 1, day: 0.6 }, overcastBonus: 0.2,
    pressureSensitivity: 0.6, windPref: 'moderate', clarityPref: 0.3, floodTolerance: 0.5,
    moonSensitivity: 0.35, iceFishing: false,
    tackle: [
      { when: { tempMax: 12 }, bait: ['maggot', 'bread flake', 'small pop-up'], technique: 'Light feeder / float', tackle: 'Feeder rod, 0.20 mm line, hook #10–12, minimal groundbait' },
      { when: { tempMin: 12, tempMax: 18 }, bait: ['sweetcorn', 'earthworm', 'pellets'], technique: 'Method feeder', tackle: 'Feeder rod 60–90 g, 0.25 mm line, hook #8' },
      { bait: ['boilies 15–20 mm', 'sweetcorn', 'tiger nuts'], technique: 'Carp rig (hair rig) on bottom', tackle: '3–3.5 lb carp rod, 0.30–0.35 mm mono, hook #4–6' },
    ],
    bestHoursNote: 'Early morning and at night in summer; midday in cool spring water.',
    feeding: 'Bottom feeder grubbing for larvae, molluscs and seeds; follows warm wind-blown margins.',
  },
  {
    id: 'crucian_carp', nameEn: 'Prussian / crucian carp', nameKa: 'კარჩხანა', latin: 'Carassius gibelio',
    waterTypes: ['lake', 'reservoir', 'pond', 'river'],
    temp: { optLo: 17, optHi: 25, sigmaCold: 6, sigmaWarm: 5 },
    monthly: M(0.15, 0.2, 0.35, 0.6, 0.8, 0.75, 0.85, 0.85, 0.8, 0.6, 0.35, 0.2),
    spawnMonths: [5, 6],
    light: { night: 0.4, twilight: 1, day: 0.75 }, overcastBonus: 0.15,
    pressureSensitivity: 0.5, windPref: 'calm', clarityPref: 0.2, floodTolerance: 0.5,
    moonSensitivity: 0.2, iceFishing: false,
    tackle: [
      { when: { tempMax: 14 }, bait: ['bloodworm', 'maggot'], technique: 'Fine float fishing', tackle: '0.12–0.14 mm line, hook #16–18' },
      { bait: ['maggot', 'bread', 'earthworm', 'semolina paste'], technique: 'Float near weed beds', tackle: 'Float rod 4–6 m, 0.16 mm line, hook #12–14' },
    ],
    bestHoursNote: 'Morning and evening; active through the day in warm, calm weather.',
    feeding: 'Omnivorous; feeds in weedy shallows on larvae, plankton and plant matter.',
  },
  {
    id: 'wels_catfish', nameEn: 'Wels catfish', nameKa: 'ლოქო', latin: 'Silurus glanis',
    waterTypes: ['river', 'reservoir', 'lake'],
    temp: { optLo: 20, optHi: 28, sigmaCold: 5, sigmaWarm: 4 },
    monthly: M(0.05, 0.05, 0.15, 0.35, 0.6, 0.65, 0.9, 1, 0.8, 0.45, 0.15, 0.05),
    spawnMonths: [5, 6],
    light: { night: 1, twilight: 0.85, day: 0.3 }, overcastBonus: 0.3,
    pressureSensitivity: 0.5, windPref: 'any', clarityPref: 0.1, floodTolerance: 0.9,
    moonSensitivity: 0.45, iceFishing: false,
    tackle: [
      { bait: ['live bait fish', 'chicken liver', 'bunch of worms', 'squid'], technique: 'Bottom rig or float at night; clonk in summer', tackle: 'Catfish rod 100–300 g, 0.60 mm mono or 0.40 mm braid, hook 4/0–8/0' },
    ],
    bestHoursNote: 'Night, especially warm nights before a storm and after rising water.',
    feeding: 'Ambush predator and scavenger; hunts in deep holes and along drop-offs after dark.',
  },
  {
    id: 'zander', nameEn: 'Zander (pike-perch)', nameKa: 'სუდაკი', latin: 'Sander lucioperca',
    waterTypes: ['reservoir', 'lake', 'river'],
    temp: { optLo: 14, optHi: 22, sigmaCold: 6, sigmaWarm: 4 },
    monthly: M(0.3, 0.3, 0.45, 0.45, 0.5, 0.75, 0.7, 0.75, 0.9, 1, 0.7, 0.4),
    spawnMonths: [4, 5],
    light: { night: 0.7, twilight: 1, day: 0.35 }, overcastBonus: 0.4,
    pressureSensitivity: 0.7, windPref: 'moderate', clarityPref: 0.4, floodTolerance: 0.4,
    moonSensitivity: 0.35, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['balance jig', 'vertical spoon'], technique: 'Ice jigging', tackle: 'Ice rod, 0.20 mm fluoro' },
      { bait: ['soft plastic shad 8–12 cm on jig head', 'live bait (small fish)'], technique: 'Jigging along drop-offs', tackle: 'Jig rod 10–35 g, 0.12 PE braid + fluoro leader' },
    ],
    bestHoursNote: 'Twilight and night; overcast or windy days improve daytime bite.',
    feeding: 'Low-light predator on small schooling fish; holds on hard bottom and drop-offs.',
  },
  {
    id: 'pike', nameEn: 'Northern pike', nameKa: 'ქარიყლაპია', latin: 'Esox lucius',
    waterTypes: ['lake', 'reservoir', 'river'],
    temp: { optLo: 10, optHi: 20, sigmaCold: 7, sigmaWarm: 4 },
    monthly: M(0.45, 0.4, 0.35, 0.6, 0.85, 0.75, 0.55, 0.6, 0.85, 1, 0.8, 0.5),
    spawnMonths: [2, 3],
    light: { night: 0.15, twilight: 0.9, day: 0.8 }, overcastBonus: 0.3,
    pressureSensitivity: 0.75, windPref: 'moderate', clarityPref: 0.75, floodTolerance: 0.3,
    moonSensitivity: 0.2, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['live bait on tip-up', 'jigging spoon'], technique: 'Ice fishing (tip-ups)', tackle: 'Wire leader mandatory' },
      { bait: ['spoon 10–20 g', 'jerkbait', 'spinnerbait', 'live bait'], technique: 'Spinning along weed edges', tackle: 'Spinning rod 15–40 g, 0.15 PE braid, wire/titanium leader' },
    ],
    bestHoursNote: 'Morning and late afternoon; strong bite before cold fronts in autumn.',
    feeding: 'Visual ambush predator in weed edges and reed beds.',
  },
  {
    id: 'perch', nameEn: 'European perch', nameKa: 'ფარგა', latin: 'Perca fluviatilis',
    waterTypes: ['lake', 'reservoir', 'river', 'pond'],
    temp: { optLo: 14, optHi: 23, sigmaCold: 7, sigmaWarm: 4 },
    monthly: M(0.45, 0.45, 0.5, 0.45, 0.7, 0.8, 0.8, 0.8, 0.9, 0.85, 0.6, 0.5),
    spawnMonths: [4],
    light: { night: 0.1, twilight: 0.85, day: 0.9 }, overcastBonus: 0.1,
    pressureSensitivity: 0.6, windPref: 'moderate', clarityPref: 0.6, floodTolerance: 0.35,
    moonSensitivity: 0.15, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['mormyshka with bloodworm', 'small balance jig'], technique: 'Ice fishing', tackle: '0.10–0.12 mm line' },
      { bait: ['micro jig 2–5 cm', 'spinner #0–2', 'earthworm'], technique: 'Micro-jigging / float', tackle: 'UL rod 1–8 g, 0.06–0.08 PE' },
    ],
    bestHoursNote: 'Daytime, peaking in the morning; a schooling fish — one catch means more.',
    feeding: 'Schooling daytime predator on fry and invertebrates.',
  },
  {
    id: 'barbel', nameEn: 'Barbel', nameKa: 'ჭანარი', latin: 'Barbus spp.',
    waterTypes: ['river', 'reservoir'],
    temp: { optLo: 14, optHi: 22, sigmaCold: 6, sigmaWarm: 4 },
    monthly: M(0.15, 0.15, 0.3, 0.5, 0.6, 0.6, 0.85, 0.9, 0.9, 0.7, 0.4, 0.2),
    spawnMonths: [5, 6],
    light: { night: 0.8, twilight: 1, day: 0.5 }, overcastBonus: 0.25,
    pressureSensitivity: 0.5, windPref: 'any', clarityPref: 0.35, floodTolerance: 0.65,
    moonSensitivity: 0.25, iceFishing: false,
    tackle: [
      { bait: ['earthworm', 'cheese', 'sweetcorn', 'caddis larvae'], technique: 'Bottom / feeder in current', tackle: 'Feeder rod 60–120 g, 0.25 mm line, hook #6–10' },
    ],
    bestHoursNote: 'Evening into night; feeds hard in rising, slightly coloured water.',
    feeding: 'Bottom feeder in fast gravel runs; noses through stones for larvae.',
  },
  {
    id: 'khramulya', nameEn: 'Kura scraper (khramulya)', nameKa: 'ხრამული', latin: 'Capoeta capoeta',
    waterTypes: ['river', 'reservoir'],
    temp: { optLo: 15, optHi: 23, sigmaCold: 6, sigmaWarm: 4 },
    monthly: M(0.15, 0.2, 0.35, 0.55, 0.65, 0.6, 0.8, 0.85, 0.85, 0.65, 0.35, 0.2),
    spawnMonths: [5, 6],
    light: { night: 0.2, twilight: 0.9, day: 0.85 }, overcastBonus: 0.1,
    pressureSensitivity: 0.5, windPref: 'any', clarityPref: 0.6, floodTolerance: 0.4,
    moonSensitivity: 0.15, iceFishing: false,
    tackle: [
      { bait: ['bread paste', 'earthworm', 'dough with cotton'], technique: 'Float or light bottom rig in riffles', tackle: '0.18–0.20 mm line, hook #10–12' },
    ],
    bestHoursNote: 'Daytime in warm months, best mid-morning to afternoon.',
    feeding: 'Grazes algae and periphyton off stones; also takes invertebrates.',
  },
  {
    id: 'chub', nameEn: 'Chub', nameKa: 'ქაშაპი', latin: 'Squalius spp.',
    waterTypes: ['river', 'reservoir'],
    temp: { optLo: 14, optHi: 24, sigmaCold: 7, sigmaWarm: 4 },
    monthly: M(0.3, 0.3, 0.4, 0.55, 0.7, 0.75, 0.85, 0.85, 0.8, 0.65, 0.45, 0.3),
    spawnMonths: [5, 6],
    light: { night: 0.3, twilight: 1, day: 0.75 }, overcastBonus: 0.15,
    pressureSensitivity: 0.45, windPref: 'any', clarityPref: 0.55, floodTolerance: 0.45,
    moonSensitivity: 0.15, iceFishing: false,
    tackle: [
      { when: { months: [6, 7, 8] }, bait: ['grasshopper', 'cherry', 'surface wobbler'], technique: 'Surface / free-line', tackle: 'UL rod, 0.18 mm line, hook #8' },
      { bait: ['bread', 'cheese', 'small spinner'], technique: 'Trotting float / UL spinning', tackle: '0.16–0.18 mm line, hook #10' },
    ],
    bestHoursNote: 'Morning and evening; feeds at the surface on hot summer days.',
    feeding: 'Omnivore in medium-fast water; takes insects, fruit and small fish.',
  },
  {
    id: 'bream', nameEn: 'Common bream', nameKa: 'კაპარჭინა', latin: 'Abramis brama',
    waterTypes: ['reservoir', 'lake', 'river'],
    temp: { optLo: 16, optHi: 24, sigmaCold: 6, sigmaWarm: 4 },
    monthly: M(0.2, 0.2, 0.35, 0.5, 0.55, 0.6, 0.85, 0.9, 0.85, 0.6, 0.35, 0.2),
    spawnMonths: [5],
    light: { night: 0.85, twilight: 1, day: 0.45 }, overcastBonus: 0.25,
    pressureSensitivity: 0.65, windPref: 'moderate', clarityPref: 0.3, floodTolerance: 0.4,
    moonSensitivity: 0.25, iceFishing: true,
    tackle: [
      { bait: ['maggot', 'earthworm', 'sweetcorn', 'groundbait'], technique: 'Feeder at distance', tackle: 'Feeder rod 60–100 g, 0.22 mm line, hook #10–14' },
    ],
    bestHoursNote: 'Evening and night; shoals feed over deeper flats.',
    feeding: 'Shoaling bottom feeder on larvae and molluscs over soft bottom.',
  },
  {
    id: 'whitefish', nameEn: 'Whitefish (sig)', nameKa: 'სიგი', latin: 'Coregonus lavaretus',
    waterTypes: ['mountain_lake', 'reservoir'],
    temp: { optLo: 6, optHi: 14, sigmaCold: 5, sigmaWarm: 3 },
    monthly: M(0.75, 0.75, 0.65, 0.5, 0.6, 0.6, 0.5, 0.5, 0.6, 0.7, 0.45, 0.6),
    spawnMonths: [11, 12],
    light: { night: 0.2, twilight: 0.9, day: 0.85 }, overcastBonus: 0.15,
    pressureSensitivity: 0.6, windPref: 'calm', clarityPref: 0.75, floodTolerance: 0.2,
    moonSensitivity: 0.2, iceFishing: true,
    tackle: [
      { when: { ice: true }, bait: ['mormyshka with maggot or bloodworm', 'tandem nymph rig'], technique: 'Ice fishing', tackle: 'Ice rod, 0.10–0.12 mm line, nod tip' },
      { bait: ['small nymph', 'maggot'], technique: 'Float / sbirulino', tackle: '0.14 mm leader, hook #14–16' },
    ],
    bestHoursNote: 'Daytime; winter ice fishing is the main season on high lakes.',
    feeding: 'Plankton and benthic invertebrate feeder in cold, deep, clear water.',
  },
  {
    id: 'grass_carp', nameEn: 'Grass carp', nameKa: 'თეთრი ამური', latin: 'Ctenopharyngodon idella',
    waterTypes: ['reservoir', 'pond', 'lake'],
    temp: { optLo: 22, optHi: 28, sigmaCold: 5, sigmaWarm: 4 },
    monthly: M(0.05, 0.05, 0.15, 0.35, 0.6, 0.8, 0.95, 1, 0.8, 0.45, 0.15, 0.05),
    spawnMonths: [],
    light: { night: 0.35, twilight: 0.9, day: 0.85 }, overcastBonus: 0.05,
    pressureSensitivity: 0.45, windPref: 'calm', clarityPref: 0.3, floodTolerance: 0.4,
    moonSensitivity: 0.15, iceFishing: false,
    tackle: [
      { bait: ['sweetcorn', 'green reed shoots', 'clover', 'bread'], technique: 'Float near vegetation / surface', tackle: 'Carp rod, 0.30 mm line, hook #6' },
    ],
    bestHoursNote: 'Hot summer days, morning and afternoon near weed beds.',
    feeding: 'Herbivore; grazes aquatic and overhanging vegetation in warm water.',
  },
  {
    id: 'silver_carp', nameEn: 'Silver carp', nameKa: 'სქელშუბლა', latin: 'Hypophthalmichthys molitrix',
    waterTypes: ['reservoir', 'lake', 'pond'],
    temp: { optLo: 22, optHi: 28, sigmaCold: 5, sigmaWarm: 4 },
    monthly: M(0.05, 0.05, 0.1, 0.3, 0.55, 0.8, 0.95, 1, 0.75, 0.4, 0.1, 0.05),
    spawnMonths: [],
    light: { night: 0.2, twilight: 0.8, day: 0.9 }, overcastBonus: 0.05,
    pressureSensitivity: 0.4, windPref: 'calm', clarityPref: 0.2, floodTolerance: 0.4,
    moonSensitivity: 0.1, iceFishing: false,
    tackle: [
      { bait: ['plankton feed / bran mix on a "nipple" rig', 'foam'], technique: 'Suspended plankton rig', tackle: 'Heavy feeder rod, 0.35 mm line, hook #6–8 on short leads' },
    ],
    bestHoursNote: 'Sunny, calm summer days when plankton blooms.',
    feeding: 'Filter feeder on phytoplankton in mid-water and near the surface.',
  },
];

export const SPECIES_BY_ID = new Map(SPECIES.map((s) => [s.id, s]));
