import { describe, expect, it } from 'vitest';
import { BASELINE_INFO_ENTRIES } from '../../src/data/infoCenterBaseline';
import {
  buildAppHash,
  getAdjacentInfoSections,
  INFO_SECTION_SLUGS,
  infoSectionHash,
  parseAppHash,
  PREP_DASHBOARD_TABS,
  searchInfoEntries,
  type AppRoute,
} from '../../src/lib/navigation';
import { INFO_SECTIONS } from '../../src/types/infoCenter';

describe('Navigation & Hash Routing', () => {
  it('round-trips homepage anchors, planner, shared itinerary, portal, and info-centre routes', () => {
    const cases: Array<{ hash: string; expected: AppRoute }> = [
      { hash: '', expected: { view: 'home', anchor: 'top' } },
      { hash: '#top', expected: { view: 'home', anchor: 'top' } },
      { hash: '#destinations', expected: { view: 'home', anchor: 'destinations' } },
      { hash: '#experiences', expected: { view: 'home', anchor: 'experiences' } },
      { hash: '#trust-pass', expected: { view: 'home', anchor: 'trust-pass' } },
      { hash: '#how-it-works', expected: { view: 'home', anchor: 'how-it-works' } },
      { hash: '#faq', expected: { view: 'home', anchor: 'faq' } },
      { hash: '#planner', expected: { view: 'planner' } },
      {
        hash: '#planner/share/abc123456789',
        expected: { view: 'shared', shareId: 'abc123456789' },
      },
      { hash: '#portal', expected: { view: 'portal', section: 'overview' } },
      { hash: '#portal/profile', expected: { view: 'portal', section: 'profile' } },
      { hash: '#portal/saved', expected: { view: 'portal', section: 'saved' } },
      { hash: '#portal/trips', expected: { view: 'portal', section: 'trips' } },
      { hash: '#info-center', expected: { view: 'info', mode: 'guide', section: 'visa_overview' } },
      {
        hash: '#info-center/visa-categories',
        expected: { view: 'info', mode: 'guide', section: 'visa_categories' },
      },
      {
        hash: '#info-center/documents',
        expected: { view: 'info', mode: 'guide', section: 'documents' },
      },
      {
        hash: '#info-center/emergency',
        expected: { view: 'info', mode: 'guide', section: 'emergency' },
      },
      { hash: '#info-center/prepare', expected: { view: 'info', mode: 'prepare', prepTab: 'overview' } },
      {
        hash: '#info-center/prepare/timeline',
        expected: { view: 'info', mode: 'prepare', prepTab: 'timeline' },
      },
      {
        hash: '#info-center/prepare/customs',
        expected: { view: 'info', mode: 'prepare', prepTab: 'customs' },
      },
      {
        hash: '#info-center/prepare/arrival',
        expected: { view: 'info', mode: 'prepare', prepTab: 'arrival' },
      },
      {
        hash: '#info-center/prepare/saved',
        expected: { view: 'info', mode: 'prepare', prepTab: 'saved' },
      },
      { hash: '#info-center/admin', expected: { view: 'info', mode: 'admin' } },
    ];

    for (const c of cases) {
      const parsed = parseAppHash(c.hash);
      expect(parsed).toEqual(c.expected);
      const rebuilt = buildAppHash(parsed);
      expect(rebuilt).toBe(c.hash === '#top' ? '' : c.hash);
    }
  });

  it('supports backward-compatible aliases and rejects unknown hashes safely', () => {
    expect(parseAppHash('#info-center/visa_categories')).toEqual({
      view: 'info',
      mode: 'guide',
      section: 'visa_categories',
    });
    expect(parseAppHash('#info-center/dashboard')).toEqual({
      view: 'info',
      mode: 'prepare',
      prepTab: 'overview',
    });
    expect(parseAppHash('#portal/nonexistent')).toEqual({ view: 'home', anchor: 'top' });
    expect(parseAppHash('#planner/share/short')).toEqual({ view: 'home', anchor: 'top' });
    expect(parseAppHash('#info-center/prepare/unknown')).toEqual({ view: 'home', anchor: 'top' });
    expect(parseAppHash('#completely-unknown')).toEqual({ view: 'home', anchor: 'top' });
  });

  it('maps every INFO_SECTIONS entry and PREP_DASHBOARD_TABS entry consistently', () => {
    for (const sec of INFO_SECTIONS) {
      expect(INFO_SECTION_SLUGS[sec.id]).toBeTruthy();
      const hash = infoSectionHash(sec.id);
      const parsed = parseAppHash(hash);
      expect(parsed).toEqual({ view: 'info', mode: 'guide', section: sec.id });
    }
    for (const tab of PREP_DASHBOARD_TABS) {
      const hash = buildAppHash({ view: 'info', mode: 'prepare', prepTab: tab });
      expect(parseAppHash(hash)).toEqual({ view: 'info', mode: 'prepare', prepTab: tab });
    }
  });

  it('computes adjacent Information Centre sections for Previous/Next controls', () => {
    const first = getAdjacentInfoSections(INFO_SECTIONS[0].id);
    expect(first.prev).toBeNull();
    expect(first.next?.id).toBe(INFO_SECTIONS[1].id);

    const middle = getAdjacentInfoSections('customs');
    expect(middle.prev?.id).toBe('entry_exit');
    expect(middle.next?.id).toBe('currency');

    const last = getAdjacentInfoSections(INFO_SECTIONS[INFO_SECTIONS.length - 1].id);
    expect(last.next).toBeNull();
    expect(last.prev?.id).toBe(INFO_SECTIONS[INFO_SECTIONS.length - 2].id);
  });

  it('searches official entries accurately with multi-token AND matching and no fabricated results', () => {
    expect(searchInfoEntries(BASELINE_INFO_ENTRIES, '').matchingEntries).toHaveLength(0);

    const customs = searchInfoEntries(BASELINE_INFO_ENTRIES, '25,000');
    expect(customs.matchingEntries.some((e) => e.id === 'customs_baggage_allowances')).toBe(true);

    const cdf = searchInfoEntries(BASELINE_INFO_ENTRIES, 'CDF currency');
    expect(cdf.matchingEntries.some((e) => e.id === 'currency_fema_rules')).toBe(true);

    const emergency = searchInfoEntries(BASELINE_INFO_ENTRIES, '112');
    expect(emergency.matchingEntries.some((e) => e.contactNumber === '112')).toBe(true);
    expect(emergency.suggestions.length).toBeGreaterThan(0);

    const empty = searchInfoEntries(BASELINE_INFO_ENTRIES, 'zxqv-no-such-visa-term');
    expect(empty.matchingEntries).toHaveLength(0);
    expect(empty.suggestions).toHaveLength(0);
  });
});
