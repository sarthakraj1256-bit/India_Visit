import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  ExternalLink,
  PlaneLanding,
  RotateCcw,
  Square,
} from 'lucide-react';
import {
  ARRIVAL_STORAGE_KEY,
  buildArrivalWalkthrough,
  loadCheckedMap,
  saveCheckedMap,
} from '@/src/lib/preparationPhase2';
import { ARRIVAL_ENTRY_POINTS } from '@/src/types/preparation';

interface AirportArrivalGuideProps {
  defaultEntryPointId: string;
}

export function AirportArrivalGuide({ defaultEntryPointId }: AirportArrivalGuideProps) {
  const [selectedPort, setSelectedPort] = useState(defaultEntryPointId || 'DEL');
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>(() =>
    loadCheckedMap(ARRIVAL_STORAGE_KEY)
  );

  const walkthrough = useMemo(() => buildArrivalWalkthrough(selectedPort), [selectedPort]);
  const completedCount = walkthrough.steps.filter((s) => checkedMap[s.id]).length;
  const pct =
    walkthrough.steps.length > 0
      ? Math.round((completedCount / walkthrough.steps.length) * 100)
      : 0;

  const toggleStep = (id: string) => {
    setCheckedMap((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      saveCheckedMap(ARRIVAL_STORAGE_KEY, next);
      return next;
    });
  };

  const resetSteps = () => {
    setCheckedMap({});
    saveCheckedMap(ARRIVAL_STORAGE_KEY, {});
  };

  return (
    <section aria-label="Airport arrival walkthrough" className="space-y-6">
      <div className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-terracotta font-medium">
              <PlaneLanding className="w-4 h-4" aria-hidden="true" />
              <span>Sequential Arrival Walkthrough</span>
            </div>
            <h3 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
              Arriving in India
            </h3>
            <p className="text-xs text-ink-muted tabular-nums">
              {completedCount} of {walkthrough.steps.length} arrival stages reviewed ({pct}%)
            </p>
          </div>
          {completedCount > 0 && (
            <button
              type="button"
              onClick={resetSteps}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm self-start sm:self-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Reset walkthrough
            </button>
          )}
        </div>

        <div className="max-w-lg">
          <label htmlFor="arrival-port-select" className="block text-xs font-medium text-ink mb-1.5">
            Preview arrival port notes
          </label>
          <select
            id="arrival-port-select"
            value={selectedPort}
            onChange={(e) => setSelectedPort(e.target.value)}
            className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink"
          >
            {ARRIVAL_ENTRY_POINTS.map((ep) => (
              <option key={ep.id} value={ep.id}>
                {ep.label}
              </option>
            ))}
          </select>
        </div>

        {walkthrough.portNote && (
          <div
            className={`rounded-xl border p-4 text-xs leading-relaxed flex items-start gap-2.5 ${
              walkthrough.isSpecialPort
                ? 'bg-amber-50 border-amber-200 text-amber-950'
                : 'bg-cream-warm border-line text-ink'
            }`}
          >
            <AlertTriangle
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                walkthrough.isSpecialPort ? 'text-amber-700' : 'text-terracotta'
              }`}
              aria-hidden="true"
            />
            <p>{walkthrough.portNote}</p>
          </div>
        )}
      </div>

      <ol className="space-y-3">
        {walkthrough.steps.map((step) => {
          const checked = Boolean(checkedMap[step.id]);
          return (
            <li
              key={step.id}
              className={`rounded-2xl border p-5 transition-colors ${
                checked ? 'bg-cream-warm/70 border-burgundy/25' : 'bg-cream-light border-line'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleStep(step.id)}
                className="w-full text-left flex items-start gap-3.5 cursor-pointer group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-terracotta rounded"
              >
                <span className="w-7 h-7 rounded-full bg-burgundy text-cream text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                  {step.stage}
                </span>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <h4
                      className={`font-editorial text-xl font-medium ${
                        checked ? 'text-ink-muted line-through' : 'text-burgundy'
                      }`}
                    >
                      {step.title}
                    </h4>
                    {checked ? (
                      <CheckSquare
                        className="w-4 h-4 text-burgundy shrink-0 mt-1"
                        aria-hidden="true"
                      />
                    ) : (
                      <Square
                        className="w-4 h-4 text-ink-muted group-hover:text-burgundy shrink-0 mt-1"
                        aria-hidden="true"
                      />
                    )}
                  </div>
                  <p className="text-sm text-ink leading-relaxed">{step.summary}</p>
                  <p className="text-xs text-ink-muted leading-relaxed pt-0.5">
                    <strong className="text-terracotta">Tip:</strong> {step.tip}
                  </p>
                </div>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="rounded-xl bg-cream-warm border border-line p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span>Always follow terminal signage and verify authorized Immigration Check Posts (ICPs).</span>
        <a
          href="https://boi.gov.in/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-burgundy underline hover:text-terracotta"
        >
          boi.gov.in
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
