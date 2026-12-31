import { useState } from 'react';
import { Bookmark, BookmarkCheck } from 'lucide-react';
import { DESTINATIONS, EXPERIENCES } from '@/src/data/content';
import { SafeImage } from '@/src/components/ui/SafeImage';
import type { TravellerProfileRecord } from '@/shared/types/api';

interface SavedSectionProps {
  profile: TravellerProfileRecord | null;
  onToggleSaved: (kind: 'destination' | 'experience', id: string) => Promise<void>;
  onGoToProfile: () => void;
  onPlanTrip: () => void;
}

type SavedFilter = 'all' | 'destinations' | 'experiences';

export function SavedSection({
  profile,
  onToggleSaved,
  onGoToProfile,
  onPlanTrip,
}: SavedSectionProps) {
  const [filter, setFilter] = useState<SavedFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const savedDestIds = profile?.savedDestinationIds ?? [];
  const savedExpIds = profile?.savedExperienceIds ?? [];

  const handleToggle = async (kind: 'destination' | 'experience', id: string) => {
    setError(null);
    setBusyId(`${kind}:${id}`);
    try {
      await onToggleSaved(kind, id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update saved list.');
    } finally {
      setBusyId(null);
    }
  };

  const showDestinations = filter === 'all' || filter === 'destinations';
  const showExperiences = filter === 'all' || filter === 'experiences';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Personal Shortlist</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Saved Destinations & Experiences
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-[58ch]">
            Bookmark regions and experience chapters you want to include in an upcoming
            India Visit trip brief.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-cream-warm rounded-lg border border-line self-start sm:self-auto">
          {(['all', 'destinations', 'experiences'] as SavedFilter[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                filter === item ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
              }`}
            >
              {item}
            </button>
          ))}
        </div>
      </div>

      {!profile && (
        <div className="rounded-xl bg-cream-warm border border-gold/50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-ink">
            Complete your traveller profile first so saved regions and experiences sync
            securely to your account.
          </p>
          <button
            type="button"
            onClick={onGoToProfile}
            className="min-h-[44px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep whitespace-nowrap shrink-0 cursor-pointer"
          >
            Complete Profile
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}

      {showDestinations && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              Regions ({savedDestIds.length} saved)
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {DESTINATIONS.map((dest) => {
              const saved = savedDestIds.includes(dest.id);
              const isBusy = busyId === `destination:${dest.id}`;
              return (
                <article
                  key={dest.id}
                  className="rounded-2xl bg-cream-light border border-line overflow-hidden flex flex-col"
                >
                  <div className="aspect-[16/9] w-full overflow-hidden bg-cream-warm">
                    <SafeImage
                      src={dest.imageUrl}
                      alt={dest.imageAlt}
                      fallbackTitle={dest.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex flex-col flex-1 gap-3">
                    <div className="text-xs text-ink-muted">
                      {dest.categoryLabel} · {dest.state} · Best {dest.seasonWindow}
                    </div>
                    <h3 className="font-editorial text-2xl font-medium text-burgundy">
                      {dest.name}
                    </h3>
                    <p className="text-sm text-ink-muted leading-relaxed flex-1">{dest.summary}</p>
                    <div className="pt-4 border-t border-line flex items-center justify-between gap-3">
                      <button
                        type="button"
                        disabled={isBusy || !profile}
                        onClick={() => void handleToggle('destination', dest.id)}
                        className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                          saved
                            ? 'bg-burgundy text-cream hover:bg-burgundy-deep'
                            : 'border border-line text-ink hover:bg-cream-warm'
                        }`}
                      >
                        {saved ? (
                          <>
                            <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
                            Saved
                          </>
                        ) : (
                          <>
                            <Bookmark className="w-4 h-4" aria-hidden="true" />
                            Save Region
                          </>
                        )}
                      </button>
                      {saved && (
                        <button
                          type="button"
                          onClick={onPlanTrip}
                          className="min-h-[42px] px-3 text-xs font-medium text-terracotta hover:text-burgundy cursor-pointer whitespace-nowrap"
                        >
                          Add to a Trip
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {showExperiences && (
        <section className="space-y-4">
          <h2 className="font-editorial text-2xl font-medium text-burgundy">
            Experience Chapters ({savedExpIds.length} saved)
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {EXPERIENCES.map((exp) => {
              const saved = savedExpIds.includes(exp.id);
              const isBusy = busyId === `experience:${exp.id}`;
              return (
                <article
                  key={exp.id}
                  className="rounded-2xl bg-cream-light border border-line p-6 flex flex-col gap-3"
                >
                  <div className="text-xs text-ink-muted tabular-nums">
                    Chapter {exp.index} · {exp.settingLabel} · {exp.durationLabel}
                  </div>
                  <h3 className="font-editorial text-2xl font-medium text-burgundy">
                    {exp.title}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed flex-1">
                    {exp.description}
                  </p>
                  <div className="pt-4 border-t border-line flex items-center justify-between">
                    <button
                      type="button"
                      disabled={isBusy || !profile}
                      onClick={() => void handleToggle('experience', exp.id)}
                      className={`min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                        saved
                          ? 'bg-burgundy text-cream hover:bg-burgundy-deep'
                          : 'border border-line text-ink hover:bg-cream-warm'
                      }`}
                    >
                      {saved ? (
                        <>
                          <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
                          Saved
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-4 h-4" aria-hidden="true" />
                          Save Chapter
                        </>
                      )}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
