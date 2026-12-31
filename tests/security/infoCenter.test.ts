import { describe, expect, it } from 'vitest';
import {
  BASELINE_INFO_ENTRIES,
  CORE_DISCLAIMER,
  INFO_BASELINE_REVIEWED_DATE,
} from '../../src/data/infoCenterBaseline';
import { validateInfoInput } from '../../src/lib/infoCenterApi';
import { INFO_SECTIONS } from '../../src/types/infoCenter';

describe('International Traveller Information Centre — Content & Validation Guards', () => {
  it('covers all 10 required sections with verified official HTTPS government sources', () => {
    const covered = new Set(BASELINE_INFO_ENTRIES.map((e) => e.section));
    for (const sec of INFO_SECTIONS) {
      expect(covered.has(sec.id)).toBe(true);
    }

    for (const entry of BASELINE_INFO_ENTRIES) {
      expect(entry.officialSourceUrl).toMatch(/^https:\/\/([\w-]+\.)*(gov\.in|rbi\.org\.in)(\/|$)/);
      expect(entry.lastReviewedDate).toBe(INFO_BASELINE_REVIEWED_DATE);
      expect(entry.status).toBe('published');
      expect(validateInfoInput(entry)).toBeNull();
    }
  });

  it('includes clear non-government disclaimers and avoids eligibility/issuance claims', () => {
    expect(CORE_DISCLAIMER).toMatch(/independent private platform/i);
    expect(CORE_DISCLAIMER).toMatch(/do not make visa eligibility decisions/i);
    expect(CORE_DISCLAIMER).toMatch(/guarantee visa approval/i);
    expect(CORE_DISCLAIMER).toMatch(/\.gov\.in/i);

    for (const entry of BASELINE_INFO_ENTRIES) {
      const text = `${entry.title} ${entry.summary} ${entry.details ?? ''}`.toLowerCase();
      expect(text).not.toContain('guaranteed approval');
      expect(text).not.toContain('we issue visas');
      expect(text).not.toContain('enter your passport number');
    }
  });

  it('rejects insecure URLs, impossible calendar dates, and oversized fields in CMS validation', () => {
    const base = BASELINE_INFO_ENTRIES[0];
    expect(validateInfoInput({ ...base, officialSourceUrl: 'http://indianvisaonline.gov.in/' })).toMatch(/https/i);
    expect(validateInfoInput({ ...base, lastReviewedDate: '2026-02-31' })).toMatch(/calendar date/i);
    expect(validateInfoInput({ ...base, title: 'Hi' })).toMatch(/Title must be between/i);
    expect(validateInfoInput({ ...base, summary: 'Too short' })).toMatch(/Summary must be between/i);
    expect(
      validateInfoInput({ ...base, checklistItems: Array.from({ length: 26 }, (_, i) => `Item ${i}`) })
    ).toMatch(/25/);
  });
});
