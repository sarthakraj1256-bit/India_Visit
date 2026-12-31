import { useMemo, useState } from 'react';
import { CalendarClock, CheckSquare, ExternalLink, Info, RotateCcw, Square } from 'lucide-react';
import {
  buildPreparationTimeline,
  loadCheckedMap,
  saveCheckedMap,
  TIMELINE_DISCLAIMER,
  TIMELINE_STORAGE_KEY,
  type TimelineStatus,
} from '@/src/lib/preparationPhase2';
import type { TravellerPreparationProfile } from '@/src/types/preparation';

interface PreparationTimelineProps {
  profile: TravellerPreparationProfile;
}

const STATUS_STYLES: Record<TimelineStatus, { label: string; className: string }> = {
  upcoming: {
    label: 'Upcoming',
    className: 'bg-cream-warm text-ink-muted border-line',
  },
  due_soon: {
    label: 'Coming up soon',
    className: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  active_window: {
    label: 'Current window',
    className: 'bg-burgundy/10 text-burgundy border-burgundy/30',
  },
  passed: {
    label: 'Target passed',
    className: 'bg-stone-100 text-stone-700 border-stone-200',
  },
};

export function PreparationTimeline({ profile }: PreparationTimelineProps) {
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadCheckedMap(TIMELINE_STORAGE_KEY)
  );

  const { milestones, lastReviewedDate } = useMemo(
    () => buildPreparationTimeline(profile),
    [profile]
  );

  const allTaskIds = useMemo(
    () => milestones.flatMap((m) => m.tasks.map((t) => t.id)),
    [milestones]
  );
  const completedCount = allTaskIds.filter((id) => checkedMap[id]).length;
  const pct = allTaskIds.length > 0 ? Math.round((completedCount / allTaskIds.length) * 100) : 0;

  const toggleTask = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCheckedMap(TIMELINE_STORAGE_KEY, next);
      return next;
    });
  };

  const resetAll = () => {
    setCheckedMap({});
    saveCheckedMap(TIMELINE_STORAGE_KEY, {});
  };

  return (
    <section aria-label="Travel preparation timeline" className="space-y-6">
      <div className="rounded-2xl bg-cream-light border border-line p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-terracotta font-medium">
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
            <span>Anchored to arrival date: {profile.arrivalDate}</span>
          </div>
          <h3 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
            Your Travel Preparation Timeline
          </h3>
          <p className="text-xs text-ink-muted tabular-nums">
            {completedCount} of {allTaskIds.length} planning milestones checked ({pct}%) · Sources
            reviewed {lastReviewedDate}
          </p>
        </div>
        {completedCount > 0 && (
          <button
            type="button"
            onClick={resetAll}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm self-start sm:self-center cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset timeline ticks
          </button>
        )}
      </div>

      <div className="h-1.5 rounded-full bg-cream-warm overflow-hidden border border-line/60">
        <div
          className="h-full bg-burgundy transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>

      <ol className="relative space-y-5 before:content-[''] before:hidden sm:before:block before:absolute before:left-[19px] before:top-4 before:bottom-4 before:w-px before:bg-line">
        {milestones.map((ms) => {
          const doneInMilestone = ms.tasks.filter((t) => checkedMap[t.id]).length;
          const allDone = doneInMilestone === ms.tasks.length && ms.tasks.length > 0;
          const badge = STATUS_STYLES[ms.status];

          return (
            <li key={ms.id} className="relative sm:pl-12">
              <span
                aria-hidden="true"
                className={`hidden sm:flex absolute left-2 top-5 w-6 h-6 rounded-full border items-center justify-center text-[11px] font-semibold ${
                  allDone
                    ? 'bg-burgundy border-burgundy text-cream'
                    : ms.status === 'active_window'
                      ? 'bg-terracotta border-terracotta text-cream'
                      : 'bg-cream-light border-line text-burgundy'
                }`}
              >
                {allDone ? '✓' : '·'}
              </span>

              <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-line/70">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold uppercase tracking-wide text-terracotta">
                        {ms.windowLabel}
                      </span>
                      {ms.targetDate && (
                        <>
                          <span aria-hidden="true" className="text-ink-muted">
                            ·
                          </span>
                          <span className="text-ink-muted tabular-nums">
                            Around {ms.targetDate}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="font-editorial text-xl font-medium text-burgundy">
                      {ms.title}
                    </h4>
                    <p className="text-xs text-ink-muted leading-relaxed">{ms.description}</p>
                  </div>

                  <span
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                      allDone ? 'bg-emerald-50 text-emerald-900 border-emerald-200' : badge.className
                    }`}
                  >
                    {allDone ? 'Completed' : badge.label}
                  </span>
                </div>

                <ul className="space-y-2">
                  {ms.tasks.map((task) => {
                    const checked = Boolean(checkedMap[task.id]);
                    return (
                      <li
                        key={task.id}
                        className="rounded-xl border border-line/80 bg-white/75 px-3.5 py-2.5 flex items-start justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          className="flex-1 text-left flex items-start gap-2.5 text-sm cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
                        >
                          {checked ? (
                            <CheckSquare
                              className="w-4 h-4 text-burgundy shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          ) : (
                            <Square
                              className="w-4 h-4 text-ink-muted group-hover:text-burgundy shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                          )}
                          <span
                            className={
                              checked
                                ? 'text-ink-muted line-through leading-relaxed'
                                : 'text-ink leading-relaxed'
                            }
                          >
                            {task.label}
                          </span>
                        </button>
                        <a
                          href={task.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={`Official source: ${task.sourceName}`}
                          className="shrink-0 mt-0.5 text-burgundy/75 hover:text-terracotta"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span className="sr-only">Open official source ({task.sourceName})</span>
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </li>
          );
        })}
      </ol>

      <div className="rounded-xl bg-cream-warm border border-line p-4 flex items-start gap-2.5 text-xs text-ink-muted leading-relaxed">
        <Info className="w-4 h-4 text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          {TIMELINE_DISCLAIMER} Checkmarks are stored privately in this browser and are never
          uploaded.
        </p>
      </div>
    </section>
  );
}
