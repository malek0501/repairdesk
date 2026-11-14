'use client';

import { Pause, Play } from 'lucide-react';
import { useEffect, useState, useTransition } from 'react';
import { timerAction } from '@/app/actions/work';
import type { TimerInfo } from '@/lib/api';
import { formatDuration } from '@/lib/timeline';
import { fill, type Dict, type Locale } from '@/lib/i18n';

/** Work timer on a repair (timer module): start / stop for the current person, total time spent by everyone. */
export function TimerCard({ ticketId, initial, locale, t, editable }: { ticketId: string; initial: TimerInfo; locale: Locale; t: Dict; editable: boolean }) {
  const [info, setInfo] = useState(initial);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  // Ticks every 30 s while someone's timer runs, so the total moves without reloading.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    if (!info.running.length) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [info.running.length]);
  useEffect(() => setInfo(initial), [initial]);

  const toggle = () =>
    start(async () => {
      setError('');
      const r = await timerAction(locale, ticketId, info.mySince ? 'stop' : 'start');
      if (r.info) setInfo(r.info);
      if (r.error) setError(r.error);
    });

  const time = (ms: number) => formatDuration(Math.max(0, ms), locale);
  return (
    <div className="space-y-3">
      <p className="font-display text-lg font-semibold">{info.totalMinutes > 0 ? fill(t.timer.total, { time: time(info.totalMinutes * 60_000) }) : t.timer.none}</p>
      {now !== null && info.running.map((r) => (
        <p key={r.name + r.since} className="flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--success)' }}>
          <span className="size-2 animate-pulse rounded-full" style={{ background: 'var(--success)' }} aria-hidden />
          {fill(t.timer.running, { name: r.name, time: time(now - new Date(r.since).getTime()) })}
        </p>
      ))}
      {editable && (
        <button type="button" disabled={pending} onClick={toggle} className={`btn btn-sm w-full ${info.mySince ? 'btn-ghost' : 'btn-primary'}`}>
          {info.mySince ? <Pause aria-hidden className="size-4" /> : <Play aria-hidden className="size-4" />}
          {info.mySince ? t.timer.stop : t.timer.start}
        </button>
      )}
      {error && <p role="alert" className="text-sm font-medium" style={{ color: 'var(--danger)' }}>{error}</p>}
    </div>
  );
}
