import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Check,
  Plus,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useNavigation } from '@/src/context/NavigationContext';
import { COUNTRY_OPTIONS, LANGUAGE_OPTIONS } from '@/src/data/countries';
import { EDITORIAL_CITIES } from '@/src/data/tripPlannerCatalog';
import {
  loadLocalDraft,
  loadPortalPrefillForOnboarding,
  saveLocalDraft,
  sanitizeStringList,
  validatePreparationStep,
  type StepValidationErrors,
} from '@/src/lib/preparationApi';
import {
  ARRANGEMENTS_STATUS_OPTIONS,
  ARRIVAL_ENTRY_POINTS,
  EMPTY_PREPARATION_DRAFT,
  PREP_FIELD_LIMITS,
  PURPOSE_OF_VISIT_OPTIONS,
  type ArrangementsStatus,
  type PreparationDraft,
} from '@/src/types/preparation';

interface PreparationOnboardingProps {
  initialDraft?: PreparationDraft | null;
  isEditing?: boolean;
  isSignedIn: boolean;
  emailVerified: boolean;
  onComplete: (draft: PreparationDraft) => Promise<void>;
  onCancel?: () => void;
  onBrowseAsGuest?: () => void;
}

const STEP_META: Array<{ step: 1 | 2 | 3 | 4; label: string; title: string; subtitle: string }> = [
  {
    step: 1,
    label: 'Basic info',
    title: 'Basic travel information',
    subtitle: 'Used only to tailor general orientation and official portal links.',
  },
  {
    step: 2,
    label: 'Trip details',
    title: 'Your planned trip to India',
    subtitle: 'Helps organize relevant visa category overviews and a neutral preparation timeline.',
  },
  {
    step: 3,
    label: 'Arrival',
    title: 'Arrival & route overview',
    subtitle: 'Helps highlight airport arrival guidance and authorized entry-point reminders.',
  },
  {
    step: 4,
    label: 'Preferences',
    title: 'Preparation preferences',
    subtitle: 'All notes in this step are optional — skip anything you prefer not to share.',
  },
];

export function PreparationOnboarding({
  initialDraft,
  isEditing = false,
  isSignedIn,
  emailVerified,
  onComplete,
  onCancel,
  onBrowseAsGuest,
}: PreparationOnboardingProps) {
  const { setUnsavedPrompt } = useNavigation();
  const [draft, setDraft] = useState<PreparationDraft>(() => {
    if (initialDraft) return initialDraft;
    return loadLocalDraft() ?? EMPTY_PREPARATION_DRAFT;
  });
  const [errors, setErrors] = useState<StepValidationErrors>({});
  const [customCity, setCustomCity] = useState('');
  const [sameAsNationality, setSameAsNationality] = useState(
    Boolean(
      initialDraft &&
        initialDraft.nationalityCode &&
        initialDraft.nationalityCode === initialDraft.residenceCountryCode
    )
  );
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [prefillAvailable, setPrefillAvailable] = useState<Partial<PreparationDraft> | null>(null);
  const isDirtyRef = useRef(false);

  useEffect(() => {
    return () => {
      setUnsavedPrompt(null);
    };
  }, [setUnsavedPrompt]);

  useEffect(() => {
    if (isEditing || !isSignedIn) return;
    let active = true;
    void loadPortalPrefillForOnboarding().then((prefill) => {
      if (active && prefill) {
        setPrefillAvailable(prefill);
      }
    });
    return () => {
      active = false;
    };
  }, [isEditing, isSignedIn]);

  const currentStep = draft.currentStep;
  const activeStepMeta = STEP_META.find((s) => s.step === currentStep) ?? STEP_META[0];
  const progressPct = (currentStep / 4) * 100;

  const updateField = <K extends keyof PreparationDraft>(key: K, value: PreparationDraft[K]) => {
    setDraftNotice(null);
    setSubmitError(null);
    if (!isDirtyRef.current) {
      isDirtyRef.current = true;
      setUnsavedPrompt(
        'You have unsaved changes in your traveller preparation setup. Use "Save & resume later" or complete setup before leaving.'
      );
    }
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDraft((prev) => {
      const next: PreparationDraft = { ...prev, [key]: value };
      if (key === 'nationalityCode' && sameAsNationality) {
        next.residenceCountryCode = String(value);
      }
      return next;
    });
  };

  const applyPortalPrefill = () => {
    if (!prefillAvailable) return;
    setDraft((prev) => ({
      ...prev,
      nationalityCode: prev.nationalityCode || prefillAvailable.nationalityCode || '',
      residenceCountryCode:
        prev.residenceCountryCode || prefillAvailable.nationalityCode || '',
      arrivalDate: prev.arrivalDate || prefillAvailable.arrivalDate || '',
      departureDate: prev.departureDate || prefillAvailable.departureDate || '',
      travellerCount: prefillAvailable.travellerCount ?? prev.travellerCount,
      dietaryNeeds: prev.dietaryNeeds || prefillAvailable.dietaryNeeds || '',
      accessibilityNeeds: prev.accessibilityNeeds || prefillAvailable.accessibilityNeeds || '',
    }));
    setPrefillAvailable(null);
    setDraftNotice('Filled available non-sensitive details from your Traveller Portal profile.');
  };

  const handleSaveDraft = () => {
    saveLocalDraft(draft);
    isDirtyRef.current = false;
    setUnsavedPrompt(null);
    setDraftNotice('Progress saved privately in this browser. You can resume anytime.');
  };

  const handleNext = () => {
    const stepErrors = validatePreparationStep(currentStep, draft);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setErrors({});
    if (currentStep < 4) {
      const nextStep = (currentStep + 1) as 1 | 2 | 3 | 4;
      const updated = { ...draft, currentStep: nextStep };
      setDraft(updated);
      saveLocalDraft(updated);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setErrors({});
    if (currentStep > 1) {
      const prevStep = (currentStep - 1) as 1 | 2 | 3 | 4;
      const updated = { ...draft, currentStep: prevStep };
      setDraft(updated);
      saveLocalDraft(updated);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSkipOptionalStep3 = () => {
    setErrors({});
    const updated: PreparationDraft = {
      ...draft,
      arrivalEntryPoint: draft.arrivalEntryPoint || 'UNDECIDED',
      intendedCities: [],
      arrangementsStatus: '',
      currentStep: 4,
    };
    setDraft(updated);
    saveLocalDraft(updated);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const stepErrors = validatePreparationStep(4, draft);
    if (Object.keys(stepErrors).length > 0) {
      setErrors(stepErrors);
      return;
    }
    setSaving(true);
    try {
      await onComplete(draft);
      isDirtyRef.current = false;
      setUnsavedPrompt(null);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Could not save your preparation profile. Please review your entries.'
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleCity = (cityName: string) => {
    const exists = draft.intendedCities.some((c) => c.toLowerCase() === cityName.toLowerCase());
    if (exists) {
      updateField(
        'intendedCities',
        draft.intendedCities.filter((c) => c.toLowerCase() !== cityName.toLowerCase())
      );
    } else if (draft.intendedCities.length < PREP_FIELD_LIMITS.maxIntendedCities) {
      updateField(
        'intendedCities',
        sanitizeStringList(
          [...draft.intendedCities, cityName],
          PREP_FIELD_LIMITS.maxIntendedCities,
          PREP_FIELD_LIMITS.cityNameMax
        )
      );
    }
  };

  const addCustomCity = () => {
    const trimmed = customCity.trim();
    if (trimmed.length < PREP_FIELD_LIMITS.cityNameMin) return;
    if (draft.intendedCities.length >= PREP_FIELD_LIMITS.maxIntendedCities) return;
    updateField(
      'intendedCities',
      sanitizeStringList(
        [...draft.intendedCities, trimmed],
        PREP_FIELD_LIMITS.maxIntendedCities,
        PREP_FIELD_LIMITS.cityNameMax
      )
    );
    setCustomCity('');
  };

  const selectedEntryMeta = ARRIVAL_ENTRY_POINTS.find((ep) => ep.id === draft.arrivalEntryPoint);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* Privacy assurance banner */}
      <div className="rounded-xl bg-cream-warm border border-line px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-ink leading-relaxed">
          <ShieldCheck className="w-4 h-4 text-terracotta shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <strong>Privacy first:</strong> Never enter passport numbers, passport scans, payment
            details, or government portal passwords.{' '}
            {isSignedIn && emailVerified
              ? 'Completed preferences sync privately to your account.'
              : 'You can complete this privately as a guest — stored only in this browser.'}
          </p>
        </div>
        {onBrowseAsGuest && !isEditing && (
          <button
            type="button"
            onClick={onBrowseAsGuest}
            className="text-xs font-medium text-burgundy underline hover:text-terracotta whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            Browse guide without setup
          </button>
        )}
      </div>

      {prefillAvailable && (
        <div className="rounded-xl bg-cream-light border border-burgundy/25 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-ink">
            <Sparkles className="w-4 h-4 text-burgundy shrink-0 mt-0.5" aria-hidden="true" />
            <p>
              We found matching preferences in your Traveller Portal profile (nationality, dates,
              or comfort notes). Your existing portal record will not be changed.
            </p>
          </div>
          <button
            type="button"
            onClick={applyPortalPrefill}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep whitespace-nowrap cursor-pointer"
          >
            Prefill details
          </button>
        </div>
      )}

      {/* Progress & Stepper */}
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span className="font-medium text-burgundy tabular-nums">
            Step {currentStep} of 4 · {activeStepMeta.label}
          </span>
          <button
            type="button"
            onClick={handleSaveDraft}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-burgundy hover:text-terracotta cursor-pointer"
          >
            <BookmarkCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Save &amp; resume later
          </button>
        </div>

        <div
          className="h-1.5 rounded-full bg-cream-warm overflow-hidden border border-line/60"
          role="progressbar"
          aria-valuenow={currentStep}
          aria-valuemin={1}
          aria-valuemax={4}
          aria-label="Onboarding progress"
        >
          <div
            className="h-full bg-burgundy transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <ol className="grid grid-cols-4 gap-2" aria-label="Setup steps">
          {STEP_META.map((item) => {
            const done = item.step < currentStep;
            const active = item.step === currentStep;
            return (
              <li key={item.step}>
                <button
                  type="button"
                  disabled={item.step > currentStep}
                  onClick={() => {
                    if (item.step < currentStep) {
                      setErrors({});
                      setDraft((prev) => ({ ...prev, currentStep: item.step }));
                    }
                  }}
                  className={`w-full text-left flex items-center gap-2 px-2 py-2 rounded-lg text-xs transition-colors ${
                    active
                      ? 'text-burgundy font-semibold bg-cream-light border border-burgundy/30'
                      : done
                        ? 'text-ink hover:bg-cream-warm cursor-pointer'
                        : 'text-ink-muted/70 cursor-default'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] shrink-0 ${
                      active
                        ? 'bg-burgundy text-cream'
                        : done
                          ? 'bg-burgundy/15 text-burgundy'
                          : 'bg-cream-warm text-ink-muted'
                    }`}
                  >
                    {done ? <Check className="w-3 h-3" aria-hidden="true" /> : item.step}
                  </span>
                  <span className="truncate hidden sm:inline">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {draftNotice && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs"
        >
          {draftNotice}
        </div>
      )}

      {submitError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs"
        >
          {submitError}
        </div>
      )}

      {/* Main Wizard Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8 space-y-6"
      >
        <div className="pb-4 border-b border-line space-y-1">
          <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy">
            {activeStepMeta.title}
          </h2>
          <p className="text-sm text-ink-muted">{activeStepMeta.subtitle}</p>
        </div>

        {/* STEP 1 — Basic travel information */}
        {currentStep === 1 && (
          <div className="space-y-5">
            <div>
              <label
                htmlFor="prep-nationality"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Nationality <span className="text-terracotta">*</span>
              </label>
              <select
                id="prep-nationality"
                value={draft.nationalityCode}
                onChange={(e) => updateField('nationalityCode', e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="">Select nationality…</option>
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-ink-muted">
                Why we ask: Helps link you to official Ministry of Home Affairs guidance to verify
                rules for your nationality. We never determine visa eligibility here.
              </p>
              {errors.nationalityCode && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.nationalityCode}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="prep-residence" className="text-sm font-medium text-ink">
                  Country of residence <span className="text-terracotta">*</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs text-ink-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameAsNationality}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setSameAsNationality(checked);
                      if (checked && draft.nationalityCode) {
                        updateField('residenceCountryCode', draft.nationalityCode);
                      }
                    }}
                    className="w-3.5 h-3.5 accent-burgundy"
                  />
                  Same as nationality
                </label>
              </div>
              <select
                id="prep-residence"
                value={draft.residenceCountryCode}
                onChange={(e) => {
                  setSameAsNationality(false);
                  updateField('residenceCountryCode', e.target.value);
                }}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="">Select country of residence…</option>
                {COUNTRY_OPTIONS.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
              <p className="text-xs text-ink-muted">
                Why we ask: Embassy or regular-visa submissions are typically routed through the
                country where you live.
              </p>
              {errors.residenceCountryCode && (
                <p className="text-xs text-red-700" role="alert">
                  {errors.residenceCountryCode}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="prep-language"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Preferred language <span className="text-terracotta">*</span>
              </label>
              <select
                id="prep-language"
                value={draft.preferredLanguage}
                onChange={(e) => updateField('preferredLanguage', e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                {LANGUAGE_OPTIONS.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-ink-muted">
                Why we ask: Helps remember your reading preference and notes multilingual tourist
                helpline options (India’s 1800-11-1363 covers 12 languages).
              </p>
              {errors.preferredLanguage && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.preferredLanguage}
                </p>
              )}
            </div>
          </div>
        )}

        {/* STEP 2 — Trip information */}
        {currentStep === 2 && (
          <div className="space-y-6">
            <fieldset className="space-y-2.5">
              <legend className="text-sm font-medium text-ink">
                Purpose of visit <span className="text-terracotta">*</span>
              </legend>
              <p className="text-xs text-ink-muted">
                Why we ask: Surface relevant official category explanations for reference only.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                {PURPOSE_OF_VISIT_OPTIONS.map((opt) => {
                  const selected = draft.purposeOfVisit === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateField('purposeOfVisit', opt.id)}
                      className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer min-h-[56px] ${
                        selected
                          ? 'bg-burgundy/5 border-burgundy text-burgundy'
                          : 'bg-white border-line text-ink hover:border-burgundy/40'
                      }`}
                    >
                      <span className="block text-sm font-medium">{opt.label}</span>
                      <span className="block mt-0.5 text-xs text-ink-muted leading-snug">
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.purposeOfVisit && (
                <p className="text-xs text-red-700" role="alert">
                  {errors.purposeOfVisit}
                </p>
              )}
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="prep-arrival" className="block text-sm font-medium text-ink mb-1.5">
                  Expected arrival <span className="text-terracotta">*</span>
                </label>
                <input
                  id="prep-arrival"
                  type="date"
                  value={draft.arrivalDate}
                  onChange={(e) => updateField('arrivalDate', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
                {errors.arrivalDate && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    {errors.arrivalDate}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="prep-departure"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Expected departure <span className="text-terracotta">*</span>
                </label>
                <input
                  id="prep-departure"
                  type="date"
                  min={draft.arrivalDate || undefined}
                  value={draft.departureDate}
                  onChange={(e) => updateField('departureDate', e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
                {errors.departureDate && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    {errors.departureDate}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="prep-travellers"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Travellers <span className="text-terracotta">*</span>
                </label>
                <input
                  id="prep-travellers"
                  type="number"
                  min={PREP_FIELD_LIMITS.travellerMin}
                  max={PREP_FIELD_LIMITS.travellerMax}
                  step={1}
                  value={draft.travellerCount}
                  onChange={(e) =>
                    updateField('travellerCount', e.target.value === '' ? 0 : Number(e.target.value))
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
                {errors.travellerCount && (
                  <p className="mt-1 text-xs text-red-700" role="alert">
                    {errors.travellerCount}
                  </p>
                )}
              </div>
            </div>
            <p className="text-xs text-ink-muted -mt-3">
              Why we ask: Displays how many days remain until your trip and trip length. Customs
              allowances apply per passenger and cannot be pooled.
            </p>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-ink">
                Is this your first visit to India? <span className="text-terracotta">*</span>
              </legend>
              <div className="grid grid-cols-2 gap-3 max-w-xs">
                {[
                  { val: true, label: 'Yes, first visit' },
                  { val: false, label: 'No, returning' },
                ].map((opt) => {
                  const selected = draft.isFirstVisit === opt.val;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => updateField('isFirstVisit', opt.val)}
                      className={`min-h-[44px] px-4 py-2 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-white text-ink border-line hover:border-burgundy/40'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-ink-muted">
                Why we ask: First-time visitors see extra orientation prompts for the airport arrival
                walkthrough.
              </p>
              {errors.isFirstVisit && (
                <p className="text-xs text-red-700" role="alert">
                  {errors.isFirstVisit}
                </p>
              )}
            </fieldset>
          </div>
        )}

        {/* STEP 3 — Arrival information */}
        {currentStep === 3 && (
          <div className="space-y-6">
            <div>
              <label
                htmlFor="prep-entry-point"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Expected arrival airport or entry point
              </label>
              <select
                id="prep-entry-point"
                value={draft.arrivalEntryPoint}
                onChange={(e) => updateField('arrivalEntryPoint', e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                {ARRIVAL_ENTRY_POINTS.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-xs text-ink-muted">
                Why we ask: Helps remind you to verify authorized Immigration Check Posts (ICPs)
                for your chosen visa type on official portals.
              </p>
              {selectedEntryMeta?.note && (
                <p className="mt-2 px-3.5 py-2.5 rounded-lg bg-cream-warm border border-burgundy/25 text-xs text-burgundy">
                  {selectedEntryMeta.note}
                </p>
              )}
              {errors.arrivalEntryPoint && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.arrivalEntryPoint}
                </p>
              )}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">
                  Intended destination cities{' '}
                  <span className="text-xs font-normal text-ink-muted">(optional)</span>
                </span>
                <span className="text-xs text-ink-muted tabular-nums">
                  {draft.intendedCities.length} / {PREP_FIELD_LIMITS.maxIntendedCities}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {EDITORIAL_CITIES.map((city) => {
                  const selected = draft.intendedCities.some(
                    (c) => c.toLowerCase() === city.name.toLowerCase()
                  );
                  return (
                    <button
                      key={city.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleCity(city.name)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-white text-ink-muted border-line hover:border-burgundy/40 hover:text-burgundy'
                      }`}
                    >
                      {city.name}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2 max-w-sm pt-1">
                <input
                  type="text"
                  value={customCity}
                  onChange={(e) => setCustomCity(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomCity();
                    }
                  }}
                  maxLength={PREP_FIELD_LIMITS.cityNameMax}
                  placeholder="Add another Indian city…"
                  aria-label="Add another intended destination city"
                  className="flex-1 min-h-[40px] px-3 py-1.5 text-xs rounded-lg border border-line bg-white text-ink"
                />
                <button
                  type="button"
                  onClick={addCustomCity}
                  className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-lg border border-line text-xs font-medium text-burgundy hover:bg-cream-warm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add
                </button>
              </div>

              {draft.intendedCities.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {draft.intendedCities.map((city) => (
                    <span
                      key={city}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-cream-warm text-xs text-burgundy border border-line"
                    >
                      {city}
                      <button
                        type="button"
                        onClick={() => toggleCity(city)}
                        aria-label={`Remove ${city}`}
                        className="text-ink-muted hover:text-burgundy cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {errors.intendedCities && (
                <p className="text-xs text-red-700" role="alert">
                  {errors.intendedCities}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="prep-arrangements"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Travel arrangements status{' '}
                <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </label>
              <select
                id="prep-arrangements"
                value={draft.arrangementsStatus}
                onChange={(e) =>
                  updateField('arrangementsStatus', e.target.value as ArrangementsStatus | '')
                }
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              >
                <option value="">Prefer not to say / Skip</option>
                {ARRANGEMENTS_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label} — {opt.description}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={handleSkipOptionalStep3}
              className="text-xs font-medium text-burgundy underline hover:text-terracotta cursor-pointer"
            >
              Skip optional arrival questions and continue
            </button>
          </div>
        )}

        {/* STEP 4 — Preparation preferences */}
        {currentStep === 4 && (
          <div className="space-y-5">
            <div>
              <label
                htmlFor="prep-accessibility"
                className="block text-sm font-medium text-ink mb-1.5"
              >
                Accessibility requirements{' '}
                <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </label>
              <textarea
                id="prep-accessibility"
                rows={2}
                maxLength={PREP_FIELD_LIMITS.accessibilityMax}
                value={draft.accessibilityNeeds}
                onChange={(e) => updateField('accessibilityNeeds', e.target.value)}
                placeholder="e.g., wheelchair assistance at airports, step-free rooms, shaded rest stops"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
              <div className="mt-1 flex justify-between text-[11px] text-ink-muted">
                <span>Adds a reminder on your dashboard to confirm mobility support early.</span>
                <span className="tabular-nums">
                  {draft.accessibilityNeeds.length}/{PREP_FIELD_LIMITS.accessibilityMax}
                </span>
              </div>
              {errors.accessibilityNeeds && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.accessibilityNeeds}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="prep-dietary" className="block text-sm font-medium text-ink mb-1.5">
                Dietary requirements{' '}
                <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </label>
              <textarea
                id="prep-dietary"
                rows={2}
                maxLength={PREP_FIELD_LIMITS.dietaryMax}
                value={draft.dietaryNeeds}
                onChange={(e) => updateField('dietaryNeeds', e.target.value)}
                placeholder="e.g., vegetarian, nut allergy, gluten-free"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
              <div className="mt-1 flex justify-between text-[11px] text-ink-muted">
                <span>Private note visible only to you on your preparation dashboard.</span>
                <span className="tabular-nums">
                  {draft.dietaryNeeds.length}/{PREP_FIELD_LIMITS.dietaryMax}
                </span>
              </div>
              {errors.dietaryNeeds && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.dietaryNeeds}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="prep-notes" className="block text-sm font-medium text-ink mb-1.5">
                Additional preparation notes{' '}
                <span className="text-xs font-normal text-ink-muted">(optional)</span>
              </label>
              <textarea
                id="prep-notes"
                rows={3}
                maxLength={PREP_FIELD_LIMITS.notesMax}
                value={draft.preparationNotes}
                onChange={(e) => updateField('preparationNotes', e.target.value)}
                placeholder="Personal reminders (do NOT enter passport numbers, ticket PINs, or ID numbers)"
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
              <div className="mt-1 flex justify-between text-[11px] text-ink-muted">
                <span>Keep personal identifiers and document numbers out of this field.</span>
                <span className="tabular-nums">
                  {draft.preparationNotes.length}/{PREP_FIELD_LIMITS.notesMax}
                </span>
              </div>
              {errors.preparationNotes && (
                <p className="mt-1 text-xs text-red-700" role="alert">
                  {errors.preparationNotes}
                </p>
              )}
            </div>

            <div className="pt-2">
              <label className="flex items-start gap-3 p-4 rounded-xl bg-cream-warm border border-line text-xs text-ink leading-relaxed cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.consentAccepted}
                  onChange={(e) => updateField('consentAccepted', e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-burgundy shrink-0"
                />
                <span>
                  I understand this dashboard is strictly for personal informational preparation.
                  India Visit is not affiliated with any government agency and does not assess visa
                  eligibility or guarantee approval. I have not entered passport numbers or sensitive
                  credentials.
                </span>
              </label>
              {errors.consentAccepted && (
                <p className="mt-1.5 text-xs text-red-700" role="alert">
                  {errors.consentAccepted}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Navigation Footer */}
        <div className="pt-5 border-t border-line flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {currentStep > 1 ? (
              <button
                type="button"
                onClick={handleBack}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-lg border border-line text-sm font-medium text-ink hover:bg-cream-warm cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                Back
              </button>
            ) : onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center min-h-[44px] px-4 py-2 rounded-lg border border-line text-sm font-medium text-ink hover:bg-cream-warm cursor-pointer"
              >
                Cancel
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-3">
            {currentStep < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-6 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
              >
                Continue
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                {saving
                  ? 'Saving…'
                  : isEditing
                    ? 'Save changes'
                    : 'Open my preparation dashboard'}
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
