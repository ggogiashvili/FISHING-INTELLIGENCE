import { useEffect, useState } from 'react';
import type { Profile } from '../api';
import { MONTHS, fmtTime, scoreColor } from '../lib/format';

/** Wikipedia article per species — photo and attribution are loaded from the page summary API. */
const WIKI: Record<string, string> = {
  brown_trout: 'Brown_trout', rainbow_trout: 'Rainbow_trout', common_carp: 'Common_carp', crucian_carp: 'Prussian_carp',
  wels_catfish: 'Wels_catfish', zander: 'Zander', pike: 'Northern_pike', perch: 'European_perch', barbel: 'Barbus',
  khramulya: 'Capoeta_capoeta', chub: 'Common_chub', bream: 'Common_bream', whitefish: 'Coregonus_lavaretus',
  grass_carp: 'Grass_carp', silver_carp: 'Silver_carp',
};

const photoCache = new Map<string, Promise<{ src: string; page: string } | null>>();
function usePhoto(id: string) {
  const [photo, setPhoto] = useState<{ src: string; page: string } | null>(null);
  useEffect(() => {
    const title = WIKI[id];
    if (!title) return;
    if (!photoCache.has(title)) {
      photoCache.set(title, fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => (j?.thumbnail?.source ? { src: j.thumbnail.source, page: j.content_urls?.desktop?.page ?? '' } : null))
        .catch(() => null));
    }
    photoCache.get(title)!.then(setPhoto);
  }, [id]);
  return photo;
}

function SpeciesCard({ s }: { s: Profile['species'][number] }) {
  const photo = usePhoto(s.id);
  const curMonth = new Date().getMonth();
  const hind = s.hindcastMonthly;
  return (
    <article className="card species">
      <div className="sp-head">
        {photo ? <a href={photo.page} target="_blank" rel="noreferrer"><img src={photo.src} alt={s.nameEn} loading="lazy" /></a> : <div className="sp-img-ph">🐟</div>}
        <div className="sp-title">
          <h3>{s.nameEn}</h3>
          <div className="sub">{s.nameKa} · <i>{s.latin}</i></div>
          <div className="sub">Presence: {s.evidence === 'literature' ? 'documented' : s.evidence} · relative abundance {Math.round(s.abundance * 100)}%</div>
        </div>
        <div className="sp-score" style={{ background: scoreColor(s.score) }}>{s.score ?? '–'}</div>
      </div>

      <div className="stat-grid">
        <div className="stat"><span>Activity now</span><b>{s.activityLabel ?? '—'}</b></div>
        <div className="stat"><span>Preferred water</span><b>{s.temp.optLo}–{s.temp.optHi}°C</b></div>
        <div className="stat"><span>Best hours today</span><b>{s.bestHoursToday.length ? s.bestHoursToday.map((w) => `${fmtTime(w.start)}–${fmtTime(new Date(Date.parse(w.end) + 3600_000).toISOString())}`).join(', ') : '—'}</b></div>
        <div className="stat"><span>Reports</span><b>{s.reports.total ? `${s.reports.successful}/${s.reports.total} successful` : 'none yet'}</b></div>
      </div>

      <div className="months" aria-label="Seasonal activity">
        {s.monthly.map((v, i) => (
          <div key={i} className={`m ${i === curMonth ? 'cur' : ''} ${s.spawnMonths.includes(i + 1) ? 'spawn' : ''}`}
            title={`${MONTHS[i]}: prior ${Math.round(v * 100)}%${hind?.[i] != null ? ` · hindcast ${hind[i]}` : ''}${s.spawnMonths.includes(i + 1) ? ' · spawning' : ''}`}>
            <div className="bar" style={{ height: `${v * 100}%` }} />
            {hind?.[i] != null && <div className="dot" style={{ bottom: `${hind[i]}%` }} />}
            <span>{MONTHS[i]}</span>
          </div>
        ))}
      </div>
      <p className="fine">Bars: seasonal activity prior · dots: mean daily best score from the 1-year model hindcast · striped: spawning months.</p>

      <div className="rec-grid">
        <div><span>Bait now</span>{s.tackleNow.bait.join(', ')}</div>
        <div><span>Technique</span>{s.tackleNow.technique}</div>
        <div><span>Hooks & tackle</span>{s.tackleNow.tackle}</div>
      </div>
      <p className="sp-text"><b>Feeding:</b> {s.feeding} <b>Timing:</b> {s.bestHoursNote}</p>
      {s.explanation && s.explanation.negative.length > 0 && <p className="fine">Limiting now: {s.explanation.negative.join(' · ')}</p>}
      {s.allTechniques.length > 1 && <p className="fine">Other techniques: {s.allTechniques.filter((t) => t !== s.tackleNow.technique).join(', ')}</p>}
    </article>
  );
}

export function SpeciesTab({ p }: { p: Profile }) {
  const sorted = [...p.species].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return (
    <>
      <p className="fine">Species lists are a starter dataset: “documented” species are widely reported for this water; others are assumed from basin and habitat and will be confirmed by verified catch reports.</p>
      {sorted.map((s) => <SpeciesCard key={s.id} s={s} />)}
      <p className="fine">Photos: Wikipedia (see linked page for author and license).</p>
    </>
  );
}
