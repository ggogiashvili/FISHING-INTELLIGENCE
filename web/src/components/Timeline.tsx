import { useEffect, useMemo } from 'react';
import { fmtDayTime, hourLocal } from '../lib/format';

interface Props {
  hours: string[];
  nowIndex: number;
  index: number;
  onChange: (i: number) => void;
  playing: boolean;
  onPlay: (p: boolean) => void;
}

export function Timeline({ hours, nowIndex, index, onChange, playing, onPlay }: Props) {
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => onChange(index + 1 >= hours.length ? nowIndex : index + 1), 450);
    return () => clearInterval(t);
  }, [playing, index, hours.length]);

  const dayTicks = useMemo(() => hours.map((h, i) => ({ h, i })).filter(({ h }) => hourLocal(h) === 0), [hours]);
  if (!hours.length) return null;
  const lead = index - nowIndex;
  const kind = lead < 0 ? 'Recent (analysis)' : lead === 0 ? 'Now — nowcast' : lead <= 72 ? 'Forecast-based prediction' : 'Medium-range forecast — lower confidence';
  const pct = (i: number) => (i / (hours.length - 1)) * 100;

  return (
    <div className="timeline">
      <button className="icon-btn" onClick={() => onPlay(!playing)} aria-label={playing ? 'Pause' : 'Play'}>{playing ? '❚❚' : '▶'}</button>
      <div className="tl-body">
        <div className="tl-head">
          <strong>{fmtDayTime(hours[index])}</strong>
          <span className={`tl-kind ${lead > 72 ? 'warn' : lead === 0 ? 'now' : ''}`}>{kind}{lead > 0 ? ` · +${lead} h` : ''}</span>
          {index !== nowIndex && <button className="link-btn" onClick={() => { onPlay(false); onChange(nowIndex); }}>Back to now</button>}
        </div>
        <div className="tl-track">
          <div className="tl-reliability" style={{ left: `${pct(nowIndex + 72)}%` }} title="Beyond 72 h: medium-range forecast, lower reliability" />
          {dayTicks.map(({ h, i }) => (
            <span key={h} className="tl-tick" style={{ left: `${pct(i)}%` }}>
              {new Date(h).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', timeZone: 'Asia/Tbilisi' })}
            </span>
          ))}
          <span className="tl-now" style={{ left: `${pct(nowIndex)}%` }} />
          <input type="range" min={0} max={hours.length - 1} value={index} onChange={(e) => { onPlay(false); onChange(Number(e.target.value)); }} aria-label="Forecast time" />
        </div>
      </div>
    </div>
  );
}
