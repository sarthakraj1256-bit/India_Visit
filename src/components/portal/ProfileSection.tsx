import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock, Save, Upload } from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  countryNameByCode,
  INTEREST_OPTIONS,
  LANGUAGE_OPTIONS,
  maskPhoneNumber,
  MONTH_OPTIONS,
} from '@/src/data/countries';
import { uploadOwnAvatar, uploadPrivateDocument, validateUploadFile } from '@/src/lib/storageClient';
import type { TravellerProfileRecord, UserRecord } from '@/shared/types/api';
import type { UpsertProfilePayload } from '@/src/components/portal/types';

interface ProfileSectionProps {
  account: UserRecord | null;
  profile: TravellerProfileRecord | null;
  fallbackDisplayName: string;
  emailVerified: boolean;
  onSave: (payload: UpsertProfilePayload) => Promise<void>;
}

export function ProfileSection({
  account,
  profile,
  fallbackDisplayName,
  emailVerified,
  onSave,
}: ProfileSectionProps) {
  const [editing, setEditing] = useState(!profile);
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [displayName, setDisplayName] = useState(account?.displayName ?? fallbackDisplayName);
  const [preferredLanguage, setPreferredLanguage] = useState(account?.preferredLanguage ?? 'en-US');
  const [nationalityCode, setNationalityCode] = useState(profile?.nationalityCode ?? 'US');
  const [passportCountryCode, setPassportCountryCode] = useState(
    profile?.passportCountryCode ?? profile?.nationalityCode ?? ''
  );
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [emergencyName, setEmergencyName] = useState(profile?.emergencyContact?.name ?? '');
  const [emergencyRelation, setEmergencyRelation] = useState(
    profile?.emergencyContact?.relation ?? ''
  );
  const [emergencyPhone, setEmergencyPhone] = useState(profile?.emergencyContact?.phone ?? '');
  const [dietaryNotes, setDietaryNotes] = useState(profile?.dietaryNotes ?? '');
  const [accessibilityNotes, setAccessibilityNotes] = useState(profile?.accessibilityNotes ?? '');
  const [pace, setPace] = useState<'relaxed' | 'balanced' | 'active'>(
    profile?.travelPreferences?.pace ?? 'balanced'
  );
  const [budgetTier, setBudgetTier] = useState<'boutique' | 'luxury' | 'ultra_luxury'>(
    profile?.travelPreferences?.budgetTier ?? 'boutique'
  );
  const [interests, setInterests] = useState<string[]>(profile?.travelPreferences?.interests ?? []);
  const [preferredMonths, setPreferredMonths] = useState<string[]>(
    profile?.travelPreferences?.preferredMonths ?? []
  );
  const [plannedTravelStart, setPlannedTravelStart] = useState(profile?.plannedTravelStart ?? '');
  const [plannedTravelEnd, setPlannedTravelEnd] = useState(profile?.plannedTravelEnd ?? '');
  const [defaultTravellerCount, setDefaultTravellerCount] = useState<number>(
    profile?.defaultTravellerCount ?? 2
  );
  const [consentAccepted, setConsentAccepted] = useState(Boolean(profile?.consentAcceptedAt));

  // Private upload helper state (client-validated via storageClient.ts)
  const [uploadNotice, setUploadNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    setDisplayName(account?.displayName ?? fallbackDisplayName);
    setPreferredLanguage(account?.preferredLanguage ?? 'en-US');
  }, [account, fallbackDisplayName]);

  useEffect(() => {
    if (!profile) return;
    setNationalityCode(profile.nationalityCode);
    setPassportCountryCode(profile.passportCountryCode ?? '');
    setPhone(profile.phone ?? '');
    setEmergencyName(profile.emergencyContact?.name ?? '');
    setEmergencyRelation(profile.emergencyContact?.relation ?? '');
    setEmergencyPhone(profile.emergencyContact?.phone ?? '');
    setDietaryNotes(profile.dietaryNotes ?? '');
    setAccessibilityNotes(profile.accessibilityNotes ?? '');
    setPace(profile.travelPreferences?.pace ?? 'balanced');
    setBudgetTier(profile.travelPreferences?.budgetTier ?? 'boutique');
    setInterests(profile.travelPreferences?.interests ?? []);
    setPreferredMonths(profile.travelPreferences?.preferredMonths ?? []);
    setPlannedTravelStart(profile.plannedTravelStart ?? '');
    setPlannedTravelEnd(profile.plannedTravelEnd ?? '');
    setDefaultTravellerCount(profile.defaultTravellerCount ?? 2);
    setConsentAccepted(true);
  }, [profile]);

  const toggleItem = (list: string[], value: string, max: number, setter: (v: string[]) => void) => {
    if (list.includes(value)) {
      setter(list.filter((item) => item !== value));
    } else if (list.length < max) {
      setter([...list, value]);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!emailVerified) {
      setFeedback({ kind: 'err', text: 'Verify your email address before saving your profile.' });
      return;
    }
    if (!consentAccepted) {
      setFeedback({
        kind: 'err',
        text: 'Please accept private traveller data processing consent to save your profile.',
      });
      return;
    }
    if (plannedTravelStart && plannedTravelEnd && plannedTravelEnd < plannedTravelStart) {
      setFeedback({
        kind: 'err',
        text: 'Return date must be on or after your planned arrival date.',
      });
      return;
    }

    const hasAnyEmergency = emergencyName.trim() || emergencyRelation.trim() || emergencyPhone.trim();
    if (
      hasAnyEmergency &&
      (!emergencyName.trim() || !emergencyRelation.trim() || !emergencyPhone.trim())
    ) {
      setFeedback({
        kind: 'err',
        text: 'Complete all three emergency contact fields (name, relation, E.164 phone) or leave them blank.',
      });
      return;
    }

    setSaving(true);
    try {
      await onSave({
        displayName: displayName.trim() || undefined,
        preferredLanguage,
        nationalityCode,
        passportCountryCode: passportCountryCode || undefined,
        phone: phone.trim() || undefined,
        emergencyContact: hasAnyEmergency
          ? {
              name: emergencyName.trim(),
              relation: emergencyRelation.trim(),
              phone: emergencyPhone.trim(),
            }
          : undefined,
        dietaryNotes: dietaryNotes.trim() || undefined,
        accessibilityNotes: accessibilityNotes.trim() || undefined,
        travelPreferences: {
          pace,
          budgetTier,
          interests,
          preferredMonths,
        },
        plannedTravelStart: plannedTravelStart || undefined,
        plannedTravelEnd: plannedTravelEnd || undefined,
        defaultTravellerCount,
        consentAccepted: true,
      });
      setFeedback({ kind: 'ok', text: 'Your traveller profile and preferences are saved.' });
      setEditing(false);
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to save profile right now.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = async (file: File | undefined, purpose: 'avatar' | 'document') => {
    if (!file) return;
    setUploadNotice(null);
    try {
      validateUploadFile(file, purpose);
    } catch (err) {
      setUploadNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'File failed validation checks.',
      });
      return;
    }

    setUploading(true);
    try {
      if (purpose === 'avatar') {
        await uploadOwnAvatar(file);
        setUploadNotice({ kind: 'ok', text: 'Private avatar uploaded to your personal folder.' });
      } else {
        await uploadPrivateDocument(file);
        setUploadNotice({
          kind: 'ok',
          text: 'Private travel document uploaded securely (owner-only access).',
        });
      }
    } catch (err) {
      setUploadNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Upload could not complete.',
      });
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Private Record</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Traveller Profile & Preferences
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-[60ch]">
            Only you can view or edit these details. Sensitive fields remain masked by
            default, and passport numbers are never collected here.
          </p>
        </div>
        {profile && (
          <div className="flex items-center gap-2 shrink-0">
            {!editing && (
              <button
                type="button"
                onClick={() => setRevealSensitive((v) => !v)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-line text-xs font-medium text-ink hover:bg-cream-warm transition-colors cursor-pointer"
              >
                {revealSensitive ? (
                  <>
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                    Mask details
                  </>
                ) : (
                  <>
                    <Eye className="w-4 h-4" aria-hidden="true" />
                    Reveal details
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setEditing((v) => !v);
              }}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
            >
              {editing ? 'Cancel Editing' : 'Edit Profile'}
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl text-sm border ${
            feedback.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!editing && profile ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 rounded-2xl bg-cream-light border border-line p-6 space-y-6">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              Identity & Travel Window
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-5 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">Full Name</dt>
                <dd className="mt-1 font-medium text-ink">
                  {account?.displayName ?? fallbackDisplayName}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Preferred Language</dt>
                <dd className="mt-1 font-medium text-ink">
                  {LANGUAGE_OPTIONS.find((l) => l.code === account?.preferredLanguage)?.label ??
                    account?.preferredLanguage ??
                    'English (US)'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Nationality</dt>
                <dd className="mt-1 font-medium text-ink">
                  {countryNameByCode(profile.nationalityCode)} ({profile.nationalityCode})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Passport Country</dt>
                <dd className="mt-1 font-medium text-ink">
                  {profile.passportCountryCode
                    ? `${countryNameByCode(profile.passportCountryCode)} (${profile.passportCountryCode})`
                    : 'Not specified'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Planned Travel Dates</dt>
                <dd className="mt-1 font-medium text-ink tabular-nums">
                  {profile.plannedTravelStart || profile.plannedTravelEnd
                    ? `${profile.plannedTravelStart || 'Flexible'} – ${profile.plannedTravelEnd || 'Flexible'}`
                    : 'Not set'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Default Number of Travellers</dt>
                <dd className="mt-1 font-medium text-ink tabular-nums">
                  {profile.defaultTravellerCount ?? 2}
                </dd>
              </div>
            </dl>

            <div className="pt-5 border-t border-line space-y-4">
              <h3 className="text-sm font-semibold text-burgundy">Travel Preferences</h3>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-muted capitalize">
                <span>Pace: {profile.travelPreferences?.pace ?? 'balanced'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Tier: {(profile.travelPreferences?.budgetTier ?? 'boutique').replace('_', ' ')}
                </span>
              </div>
              {profile.travelPreferences?.interests && profile.travelPreferences.interests.length > 0 && (
                <p className="text-sm text-ink">
                  <span className="text-xs text-ink-muted block mb-1">Interests</span>
                  {profile.travelPreferences.interests.join(' · ')}
                </p>
              )}
              {profile.travelPreferences?.preferredMonths &&
                profile.travelPreferences.preferredMonths.length > 0 && (
                  <p className="text-sm text-ink">
                    <span className="text-xs text-ink-muted block mb-1">Preferred Months</span>
                    {profile.travelPreferences.preferredMonths.join(' · ')}
                  </p>
                )}
            </div>
          </section>

          <section className="lg:col-span-5 rounded-2xl bg-cream-light border border-line p-6 space-y-5">
            <div className="flex items-center gap-2 text-burgundy">
              <Lock className="w-4 h-4" aria-hidden="true" />
              <h2 className="font-editorial text-2xl font-medium">Sensitive Details</h2>
            </div>
            <dl className="space-y-4 text-sm">
              <div>
                <dt className="text-xs text-ink-muted">Phone Number</dt>
                <dd className="mt-1 font-medium text-ink tabular-nums">
                  {revealSensitive ? profile.phone || 'Not provided' : maskPhoneNumber(profile.phone)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Emergency Contact</dt>
                <dd className="mt-1 text-ink">
                  {profile.emergencyContact ? (
                    revealSensitive ? (
                      <span>
                        {profile.emergencyContact.name} · {profile.emergencyContact.relation} ·{' '}
                        <span className="tabular-nums">{profile.emergencyContact.phone}</span>
                      </span>
                    ) : (
                      <span>
                        {profile.emergencyContact.name} · {maskPhoneNumber(profile.emergencyContact.phone)}
                      </span>
                    )
                  ) : (
                    <span className="text-ink-muted">Not provided</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Dietary Notes</dt>
                <dd className="mt-1 text-ink">
                  {revealSensitive
                    ? profile.dietaryNotes || 'None noted'
                    : profile.dietaryNotes
                      ? 'Saved (click Reveal details)'
                      : 'None noted'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-ink-muted">Accessibility Notes</dt>
                <dd className="mt-1 text-ink">
                  {revealSensitive
                    ? profile.accessibilityNotes || 'None noted'
                    : profile.accessibilityNotes
                      ? 'Saved (click Reveal details)'
                      : 'None noted'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="rounded-2xl bg-cream-light border border-line p-6 sm:p-8 space-y-8">
          {/* Section 1: Identity & Nationality */}
          <div className="space-y-4">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              01. Identity & Passport Country
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-name">
                  Display Name
                </label>
                <input
                  id="p-name"
                  type="text"
                  minLength={2}
                  maxLength={80}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-lang">
                  Preferred Language
                </label>
                <select
                  id="p-lang"
                  value={preferredLanguage}
                  onChange={(e) => setPreferredLanguage(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                >
                  {LANGUAGE_OPTIONS.map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-nat">
                  Nationality *
                </label>
                <select
                  id="p-nat"
                  required
                  value={nationalityCode}
                  onChange={(e) => setNationalityCode(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                >
                  {COUNTRY_OPTIONS.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name} ({country.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-passport">
                  Passport Issuing Country (no passport number stored)
                </label>
                <select
                  id="p-passport"
                  value={passportCountryCode}
                  onChange={(e) => setPassportCountryCode(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                >
                  <option value="">Same as nationality / omit</option>
                  {COUNTRY_OPTIONS.map((country) => (
                    <option key={country.code} value={country.code}>
                      {country.name} ({country.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Travel Dates & Group Size */}
          <div className="pt-6 border-t border-line space-y-4">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              02. Planned Dates & Group Size
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-start">
                  Earliest Arrival Date
                </label>
                <input
                  id="p-start"
                  type="date"
                  value={plannedTravelStart}
                  onChange={(e) => setPlannedTravelStart(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-end">
                  Departure Date
                </label>
                <input
                  id="p-end"
                  type="date"
                  min={plannedTravelStart || undefined}
                  value={plannedTravelEnd}
                  onChange={(e) => setPlannedTravelEnd(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-count">
                  Number of Travellers
                </label>
                <input
                  id="p-count"
                  type="number"
                  min={1}
                  max={20}
                  value={defaultTravellerCount}
                  onChange={(e) =>
                    setDefaultTravellerCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
                  }
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Section 3: Travel Preferences */}
          <div className="pt-6 border-t border-line space-y-5">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              03. Travel Preferences
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <span className="block text-xs font-medium text-ink-muted mb-2">Preferred Pace</span>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-cream-warm rounded-lg border border-line">
                  {(['relaxed', 'balanced', 'active'] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setPace(option)}
                      className={`min-h-[40px] px-2 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer ${
                        pace === option
                          ? 'bg-burgundy text-cream'
                          : 'text-ink-muted hover:text-burgundy'
                      }`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="block text-xs font-medium text-ink-muted mb-2">Stay & Budget Tier</span>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-cream-warm rounded-lg border border-line">
                  {(['boutique', 'luxury', 'ultra_luxury'] as const).map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setBudgetTier(option)}
                      className={`min-h-[40px] px-2 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        budgetTier === option
                          ? 'bg-burgundy text-cream'
                          : 'text-ink-muted hover:text-burgundy'
                      }`}
                    >
                      {option === 'ultra_luxury' ? 'Ultra' : option}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-ink-muted mb-2">
                Interests (select up to 12)
              </span>
              <div className="flex flex-wrap gap-2">
                {INTEREST_OPTIONS.map((item) => {
                  const active = interests.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => toggleItem(interests, item, 12, setInterests)}
                      aria-pressed={active}
                      className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-cream text-ink-muted border-line hover:text-burgundy hover:border-burgundy/40'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-ink-muted mb-2">Preferred Months</span>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {MONTH_OPTIONS.map((month) => {
                  const active = preferredMonths.includes(month);
                  return (
                    <button
                      key={month}
                      type="button"
                      onClick={() => toggleItem(preferredMonths, month, 12, setPreferredMonths)}
                      aria-pressed={active}
                      className={`min-h-[40px] px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-cream text-ink-muted border-line hover:text-burgundy'
                      }`}
                    >
                      {month}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Section 4: Safety & Comfort */}
          <div className="pt-6 border-t border-line space-y-4">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              04. Private Contact & Safety Notes
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-phone">
                  Mobile Number (E.164, e.g. +447700900123)
                </label>
                <input
                  id="p-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+14155550123"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
              <div className="hidden sm:block" aria-hidden="true" />
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-ec-name">
                  Emergency Contact Name
                </label>
                <input
                  id="p-ec-name"
                  type="text"
                  maxLength={80}
                  value={emergencyName}
                  onChange={(e) => setEmergencyName(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-ec-rel">
                  Relationship
                </label>
                <input
                  id="p-ec-rel"
                  type="text"
                  maxLength={40}
                  value={emergencyRelation}
                  onChange={(e) => setEmergencyRelation(e.target.value)}
                  placeholder="Spouse, Sibling, Parent"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-ec-phone">
                  Emergency Contact Phone (E.164)
                </label>
                <input
                  id="p-ec-phone"
                  type="tel"
                  value={emergencyPhone}
                  onChange={(e) => setEmergencyPhone(e.target.value)}
                  placeholder="+14155550199"
                  className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-diet">
                  Dietary Notes (optional)
                </label>
                <textarea
                  id="p-diet"
                  rows={3}
                  maxLength={300}
                  value={dietaryNotes}
                  onChange={(e) => setDietaryNotes(e.target.value)}
                  placeholder="Vegetarian, nut allergy, mild spice preference"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="p-access">
                  Accessibility Notes (optional)
                </label>
                <textarea
                  id="p-access"
                  rows={3}
                  maxLength={300}
                  value={accessibilityNotes}
                  onChange={(e) => setAccessibilityNotes(e.target.value)}
                  placeholder="Step-free rooms, fewer stairs, shaded breaks"
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>
            </div>
          </div>

          <label className="flex items-start gap-3 p-4 rounded-xl bg-cream-warm border border-line text-xs text-ink leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              required
              checked={consentAccepted}
              onChange={(e) => setConsentAccepted(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-burgundy shrink-0"
            />
            <span>
              I consent to India Visit storing my private traveller profile strictly for
              personal trip planning and authorized ticket-scoped support requests.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving || !emailVerified}
              className="min-h-[48px] inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              {saving ? 'Saving…' : 'Save Profile'}
            </button>
            {profile && (
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="min-h-[48px] px-5 py-3 rounded-lg border border-line text-sm font-medium text-ink hover:bg-cream-warm transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {/* Private Storage Uploads (coupled extension↔MIME validation via storageClient.ts) */}
      <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
        <div className="flex items-center gap-2 text-burgundy">
          <Upload className="w-4 h-4" aria-hidden="true" />
          <h2 className="font-editorial text-2xl font-medium">Private Media & Documents</h2>
        </div>
        <p className="text-sm text-ink-muted max-w-[65ch]">
          Uploads are restricted to your private owner-only folder. Accepted formats enforce
          matching file extension and MIME type (JPEG, PNG, WebP up to 2 MB for avatars; plus
          PDF up to 10 MB for documents).
        </p>

        {uploadNotice && (
          <div
            role="status"
            className={`px-4 py-3 rounded-lg text-xs border ${
              uploadNotice.kind === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {uploadNotice.text}
          </div>
        )}

        <div className="flex flex-wrap gap-3">
          <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-line bg-cream text-xs font-medium text-ink hover:bg-cream-warm transition-colors cursor-pointer">
            <span>{uploading ? 'Uploading…' : 'Upload Avatar Image'}</span>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              disabled={uploading || !emailVerified}
              className="sr-only"
              onChange={(e) => {
                void handleFileUpload(e.target.files?.[0], 'avatar');
                e.target.value = '';
              }}
            />
          </label>
          <label className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-line bg-cream text-xs font-medium text-ink hover:bg-cream-warm transition-colors cursor-pointer">
            <span>{uploading ? 'Uploading…' : 'Upload Private Document'}</span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              disabled={uploading || !emailVerified}
              className="sr-only"
              onChange={(e) => {
                void handleFileUpload(e.target.files?.[0], 'document');
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </section>
    </div>
  );
}
