import { useEffect, useMemo } from 'react';
import { fmtDayTime, fmtTick, hourLocal } from '../lib/format';
import { useI18n } from '../i18n';

interface Props {
  hours: string[];
  nowIndex: number;
  index: number;
  onChange: (i: number) => void;
  playing: boolean;
  onPlay: (p: boolean) => void;
}

export function Timeline({ hours, nowIndex, index, onChange, playing, onPlay }: Props) {
  const { t, locale } = useI18n();
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => onChange(index + 1 >= hours.length ? nowIndex : index + 1), 450);
    return () => clearInterval(id);
  }, [playing, index, hours.length]);

  const dayTicks = useMemo(() => hours.map((h, i) => ({ h, i })).filter(({ h }) => hourLocal(h) === 0), [hours]);
  if (!hours.length) return null;
  const lead = index - nowIndex;
  const kind = lead < 0 ? t('tl.recent') : lead === 0 ? t('tl.now') : lead <= 72 ? t('tl.forecast') : t('tl.medium');
  const pct = (i: number) => (i / (hours.length - 1)) * 100;

  return (
    <div className="timeline">
      <button className="icon-btn" onClick={() => onPlay(!playing)} aria-label={playing ? t('tl.pause') : t('tl.play')}>{playing ? '❚❚' : '▶'}</button>
      <div className="tl-body">
        <div className="tl-head">
          <strong>{fmtDayTime(hours[index], locale)}</strong>
          <span className={`tl-kind ${lead > 72 ? 'warn' : lead === 0 ? 'now' : ''}`}>{kind}{lead > 0 ? ` · +${lead} h` : ''}</span>
          {index !== nowIndex && <button className="link-btn" onClick={() => { onPlay(false); onChange(nowIndex); }}>{t('tl.back')}</button>}
        </div>
        <div className="tl-track">
          <div className="tl-reliability" style={{ left: `${pct(nowIndex + 72)}%` }} title={t('tl.reliability')} />
          {dayTicks.map(({ h, i }) => (
            <span key={h} className="tl-tick" style={{ left: `${pct(i)}%` }}>
              {fmtTick(h, locale)}
            </span>
          ))}
          <span className="tl-now" style={{ left: `${pct(nowIndex)}%` }} />
          <input type="range" min={0} max={hours.length - 1} value={index} onChange={(e) => { onPlay(false); onChange(Number(e.target.value)); }} aria-label={t('tl.time')} />
        </div>
      </div>
    </div>
  );
}
