import { useEffect, useState } from 'react';
import type { Profile } from '../api';
import { endOfHour, fmtTime, scoreColor } from '../lib/format';
import { useI18n } from '../i18n';

/** Wikipedia article per species — photo and attribution come from the page summary API. */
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
  const { t, lang } = useI18n();
  const photo = usePhoto(s.id);
  const curMonth = new Date().getMonth();
  const hind = s.hindcastMonthly;
  const months = t('months').split(',');
  const secondary = lang === 'ka' ? s.nameEn : s.nameKa;
  return (
    <article className="card species">
      <div className="sp-head">
        {photo ? <a href={photo.page} target="_blank" rel="noreferrer"><img src={photo.src} alt={s.name} loading="lazy" /></a> : <div className="sp-img-ph">🐟</div>}
        <div className="sp-title">
          <h3>{s.name}</h3>
          <div className="sub">{secondary} · <i>{s.latin}</i></div>
          <div className="sub">{t('sp.presence', { e: t(`ev.${s.evidence}`), a: Math.round(s.abundance * 100) })}</div>
        </div>
        <div className="sp-score" style={{ background: scoreColor(s.score) }}>{s.score ?? '–'}</div>
      </div>

      <div className="stat-grid">
        <div className="stat"><span>{t('sp.activityNow')}</span><b>{s.activityLabel ?? '—'}</b></div>
        <div className="stat"><span>{t('sp.preferredWater')}</span><b>{s.temp.optLo}–{s.temp.optHi}°C</b></div>
        <div className="stat"><span>{t('sp.bestToday')}</span><b>{s.bestHoursToday.length ? s.bestHoursToday.map((w) => `${fmtTime(w.start)}–${fmtTime(endOfHour(w.end))}`).join(', ') : '—'}</b></div>
        <div className="stat"><span>{t('sp.reports')}</span><b>{s.reports.total ? t('sp.repSuccess', { s: s.reports.successful, n: s.reports.total }) : t('sp.noneYet')}</b></div>
      </div>

      <div className="months" aria-hidden>
        {s.monthly.map((val, i) => (
          <div key={i} className={`m ${i === curMonth ? 'cur' : ''} ${s.spawnMonths.includes(i + 1) ? 'spawn' : ''}`}
            title={`${months[i]}: ${t('sp.prior')} ${Math.round(val * 100)}%${hind?.[i] != null ? ` · ${t('sp.hindcast')} ${hind[i]}` : ''}${s.spawnMonths.includes(i + 1) ? ` · ${t('sp.spawning')}` : ''}`}>
            <div className="bar" style={{ height: `${val * 100}%` }} />
            {hind?.[i] != null && <div className="dot" style={{ bottom: `${hind[i]}%` }} />}
            <span>{months[i]}</span>
          </div>
        ))}
      </div>
      <p className="fine">{t('sp.monthsNote')}</p>

      <div className="rec-grid">
        <div><span>{t('sp.baitNow')}</span>{s.tackleNow.bait.join(', ')}</div>
        <div><span>{t('p.technique')}</span>{s.tackleNow.technique}</div>
        <div><span>{t('sp.hooks')}</span>{s.tackleNow.tackle}</div>
      </div>
      <p className="sp-text"><b>{t('sp.feeding')}</b> {s.feeding} <b>{t('sp.timing')}</b> {s.bestHoursNote}</p>
      {s.explanation && s.explanation.negative.length > 0 && <p className="fine">{t('sp.limiting', { x: s.explanation.negative.join(' · ') })}</p>}
      {s.allTechniques.length > 1 && <p className="fine">{t('sp.otherTech', { x: s.allTechniques.filter((x) => x !== s.tackleNow.technique).join(', ') })}</p>}
    </article>
  );
}

export function SpeciesTab({ p }: { p: Profile }) {
  const { t } = useI18n();
  const sorted = [...p.species].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  return (
    <>
      <p className="fine">{t('sp.disclaimer')}</p>
      {sorted.map((s) => <SpeciesCard key={s.id} s={s} />)}
      <p className="fine">{t('sp.photos')}</p>
    </>
  );
}
