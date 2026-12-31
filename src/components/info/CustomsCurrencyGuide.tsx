import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Landmark, ShieldAlert } from 'lucide-react';
import { INFO_BASELINE_REVIEWED_DATE } from '@/src/data/infoCenterBaseline';
import {
  evaluateCurrencyDeclaration,
  evaluateCustomsAllowance,
  type TravellerCustomsCategory,
} from '@/src/lib/preparationPhase2';

export function CustomsCurrencyGuide() {
  // Customs self-check state
  const [category, setCategory] = useState<TravellerCustomsCategory>('tourist_foreign_origin');
  const [dutiableGoodsInr, setDutiableGoodsInr] = useState<number>(0);
  const [liquorLitres, setLiquorLitres] = useState<number>(0);
  const [cigarettesCount, setCigarettesCount] = useState<number>(0);
  const [cigarsCount, setCigarsCount] = useState<number>(0);
  const [tobaccoGrams, setTobaccoGrams] = useState<number>(0);
  const [hasSatellitePhone, setHasSatellitePhone] = useState(false);
  const [hasUnregisteredDrone, setHasUnregisteredDrone] = useState(false);

  // Currency (FEMA / RBI) self-check state
  const [inrCashNotes, setInrCashNotes] = useState<number>(0);
  const [foreignCashUsd, setForeignCashUsd] = useState<number>(0);
  const [totalForeignExchangeUsd, setTotalForeignExchangeUsd] = useState<number>(0);

  const customsResult = useMemo(
    () =>
      evaluateCustomsAllowance({
        category,
        dutiableGoodsInr,
        liquorLitres,
        cigarettesCount,
        cigarsCount,
        tobaccoGrams,
        hasSatellitePhone,
        hasUnregisteredDrone,
      }),
    [
      category,
      dutiableGoodsInr,
      liquorLitres,
      cigarettesCount,
      cigarsCount,
      tobaccoGrams,
      hasSatellitePhone,
      hasUnregisteredDrone,
    ]
  );

  const currencyResult = useMemo(
    () =>
      evaluateCurrencyDeclaration({
        inrCashNotes,
        foreignCashUsd,
        totalForeignExchangeUsd,
      }),
    [inrCashNotes, foreignCashUsd, totalForeignExchangeUsd]
  );

  return (
    <div className="space-y-8">
      {/* Intro header */}
      <div className="rounded-2xl bg-cream-light border border-line p-6 space-y-1.5">
        <div className="flex items-center gap-2 text-xs text-terracotta font-medium">
          <Landmark className="w-4 h-4" aria-hidden="true" />
          <span>Interactive Self-Check · Sources reviewed {INFO_BASELINE_REVIEWED_DATE}</span>
        </div>
        <h3 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
          Customs &amp; Currency Declaration Reference
        </h3>
        <p className="text-sm text-ink-muted max-w-[68ch]">
          Estimate whether your planned baggage or currency exceeds published CBIC &amp; RBI / FEMA
          thresholds. All calculations stay strictly in your browser and are never transmitted.
        </p>
      </div>

      {/* 1. Customs Baggage Allowance Calculator */}
      <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-line">
          <div>
            <h4 className="font-editorial text-2xl font-medium text-burgundy">
              1. Customs Baggage Allowance Check (CBIC)
            </h4>
            <p className="text-xs text-ink-muted mt-0.5">
              Personal allowances apply per passenger and cannot be combined or pooled.
            </p>
          </div>
          <a
            href="https://www.cbic.gov.in/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-burgundy underline hover:text-terracotta"
          >
            cbic.gov.in
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cust-category" className="block text-xs font-medium text-ink mb-1.5">
              Passenger category
            </label>
            <select
              id="cust-category"
              value={category}
              onChange={(e) => setCategory(e.target.value as TravellerCustomsCategory)}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink"
            >
              <option value="tourist_foreign_origin">
                Tourist of foreign origin (₹25,000 allowance)
              </option>
              <option value="resident_or_non_tourist">
                Resident / non-tourist visa holder (₹75,000 allowance)
              </option>
              <option value="land_border">
                Arriving by land border (no general allowance)
              </option>
            </select>
          </div>

          <div>
            <label htmlFor="cust-value" className="block text-xs font-medium text-ink mb-1.5">
              Estimated new/dutiable goods value (INR)
            </label>
            <input
              id="cust-value"
              type="number"
              min={0}
              step={500}
              value={dutiableGoodsInr}
              onChange={(e) => setDutiableGoodsInr(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="cust-liquor" className="block text-xs font-medium text-ink mb-1.5">
              Alcoholic liquor / wine (litres, limit 2L)
            </label>
            <input
              id="cust-liquor"
              type="number"
              min={0}
              step={0.5}
              value={liquorLitres}
              onChange={(e) => setLiquorLitres(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
            />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="cust-cig" className="block text-[11px] font-medium text-ink mb-1.5">
                Cigarettes (≤100)
              </label>
              <input
                id="cust-cig"
                type="number"
                min={0}
                value={cigarettesCount}
                onChange={(e) => setCigarettesCount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="cust-cigar" className="block text-[11px] font-medium text-ink mb-1.5">
                Cigars (≤25)
              </label>
              <input
                id="cust-cigar"
                type="number"
                min={0}
                value={cigarsCount}
                onChange={(e) => setCigarsCount(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="cust-tobacco" className="block text-[11px] font-medium text-ink mb-1.5">
                Tobacco g (≤125)
              </label>
              <input
                id="cust-tobacco"
                type="number"
                min={0}
                value={tobaccoGrams}
                onChange={(e) => setTobaccoGrams(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 pt-1 text-xs text-ink">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hasSatellitePhone}
              onChange={(e) => setHasSatellitePhone(e.target.checked)}
              className="w-4 h-4 accent-burgundy"
            />
            Carrying a satellite phone / communicator (e.g., inReach, Iridium)
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hasUnregisteredDrone}
              onChange={(e) => setHasUnregisteredDrone(e.target.checked)}
              className="w-4 h-4 accent-burgundy"
            />
            Carrying an unregistered drone (UAS)
          </label>
        </div>

        <div
          role="status"
          className={`rounded-xl border p-4 space-y-2 ${
            customsResult.channel === 'red'
              ? 'bg-red-50/70 border-red-200 text-red-950'
              : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            {customsResult.channel === 'red' ? (
              <>
                <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                <span>Indicative Channel: Red Channel (Declaration Recommended)</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>Indicative Channel: Green Channel (Within Published Thresholds)</span>
              </>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 text-xs tabular-nums">
            <div className="rounded-lg bg-white/75 border border-black/5 px-3 py-2">
              <span className="block text-ink-muted">General allowance</span>
              <strong className="text-sm">
                ₹{customsResult.allowanceInr.toLocaleString('en-IN')}
              </strong>
            </div>
            <div className="rounded-lg bg-white/75 border border-black/5 px-3 py-2">
              <span className="block text-ink-muted">Value above allowance</span>
              <strong className="text-sm">
                ₹{customsResult.excessInr.toLocaleString('en-IN')}
              </strong>
            </div>
            <div className="rounded-lg bg-white/75 border border-black/5 px-3 py-2">
              <span className="block text-ink-muted">Indicative duty (~38.5%)</span>
              <strong className="text-sm">
                ₹{customsResult.indicativeDutyInr.toLocaleString('en-IN')}
              </strong>
            </div>
          </div>

          {customsResult.reasons.length > 0 && (
            <ul className="list-disc pl-5 text-xs space-y-1 pt-1">
              {customsResult.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}

          <p className="text-[11px] opacity-80 leading-relaxed pt-1">{customsResult.disclaimer}</p>
        </div>
      </section>

      {/* 2. Currency Declaration (FEMA / RBI) Checker */}
      <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-line">
          <div>
            <h4 className="font-editorial text-2xl font-medium text-burgundy">
              2. Currency Declaration Form (CDF) Check (RBI / FEMA)
            </h4>
            <p className="text-xs text-ink-muted mt-0.5">
              Foreign currency has no upper import limit, but a CDF is mandatory above specified
              thresholds.
            </p>
          </div>
          <a
            href="https://www.rbi.org.in/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-burgundy underline hover:text-terracotta"
          >
            rbi.org.in
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label htmlFor="fx-inr" className="block text-xs font-medium text-ink mb-1.5">
              Indian Rupee cash notes (INR, limit ₹25,000)
            </label>
            <input
              id="fx-inr"
              type="number"
              min={0}
              step={1000}
              value={inrCashNotes}
              onChange={(e) => setInrCashNotes(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="fx-cash" className="block text-xs font-medium text-ink mb-1.5">
              Foreign cash notes (USD equiv., CDF &gt; $5,000)
            </label>
            <input
              id="fx-cash"
              type="number"
              min={0}
              step={100}
              value={foreignCashUsd}
              onChange={(e) => setForeignCashUsd(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
            />
          </div>

          <div>
            <label htmlFor="fx-total" className="block text-xs font-medium text-ink mb-1.5">
              Total foreign exchange incl. TCs (USD equiv., CDF &gt; $10,000)
            </label>
            <input
              id="fx-total"
              type="number"
              min={0}
              step={500}
              value={totalForeignExchangeUsd}
              onChange={(e) => setTotalForeignExchangeUsd(Math.max(0, Number(e.target.value) || 0))}
              className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-line bg-white text-sm text-ink tabular-nums"
            />
          </div>
        </div>

        <div
          role="status"
          className={`rounded-xl border p-4 space-y-2 ${
            currencyResult.channel === 'red'
              ? 'bg-amber-50/80 border-amber-200 text-amber-950'
              : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            {currencyResult.channel === 'red' ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
                <span>
                  {currencyResult.cdfRequired
                    ? 'Red Channel CDF Filing Likely Required'
                    : 'INR Cash Note Threshold Exceeded'}
                </span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                <span>No Currency Declaration Form (CDF) Triggered</span>
              </>
            )}
          </div>

          {currencyResult.reasons.length > 0 && (
            <ul className="list-disc pl-5 text-xs space-y-1">
              {currencyResult.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}

          <p className="text-[11px] opacity-80 leading-relaxed">{currencyResult.disclaimer}</p>
        </div>
      </section>
    </div>
  );
}
