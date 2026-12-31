import { jsPDF } from 'jspdf';
import { countryNameByCode } from '@/src/data/countries';
import { CORE_DISCLAIMER, INFO_BASELINE_REVIEWED_DATE } from '@/src/data/infoCenterBaseline';
import { buildPersonalisedGuidance, loadLocalPreparationProfile } from '@/src/lib/preparationApi';
import { buildPreparationTimeline } from '@/src/lib/preparationPhase2';
import { ARRIVAL_ENTRY_POINTS } from '@/src/types/preparation';
import type { PublicInformationArticleProjection } from '@/shared/types/infoCms';
import { richTextToPlainText } from '@/src/lib/infoCmsPublicApi';

export interface TravelPackPdfOptions {
  publishedArticles?: PublicInformationArticleProjection[];
}

/**
 * Generates a clean, offline-ready PDF Travel Pack containing official Indian
 * government links, emergency numbers, (when configured) the traveller's
 * non-passport preparation profile and checklist, and optional published CMS articles.
 * Unpublished, draft, rejected, pending, or archived articles are strictly excluded.
 */
export function filterArticlesForTravelPack(
  articles: PublicInformationArticleProjection[] = []
): PublicInformationArticleProjection[] {
  return articles.filter(
    (a) => a.status === 'published' && a.approvalStatus === 'approved'
  );
}

export function downloadTravelPackPdf(options: TravelPackPdfOptions = {}): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 44;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      y = 52;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(74, 21, 32); // India Visit burgundy
  doc.text('India Visit — Traveller Preparation Pack', margin, y);
  y += 20;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(92, 82, 76);
  doc.text(
    `Reference sources reviewed: ${INFO_BASELINE_REVIEWED_DATE} · Generated: ${new Date().toISOString().slice(0, 10)}`,
    margin,
    y
  );
  y += 18;

  const disclaimerLines = doc.splitTextToSize(CORE_DISCLAIMER, maxWidth);
  doc.setFontSize(8.5);
  doc.setTextColor(100, 90, 84);
  doc.text(disclaimerLines, margin, y);
  y += disclaimerLines.length * 11 + 14;

  const profile = loadLocalPreparationProfile();

  if (profile) {
    const guidance = buildPersonalisedGuidance(profile);
    const entryMeta = ARRIVAL_ENTRY_POINTS.find((e) => e.id === profile.arrivalEntryPoint);

    ensureSpace(120);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(74, 21, 32);
    doc.text('Your Trip Snapshot', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(38, 32, 30);
    const summaryLines = [
      `Purpose: ${guidance.purposeLabel}`,
      `Nationality / Residence: ${countryNameByCode(profile.nationalityCode)} / ${countryNameByCode(profile.residenceCountryCode)}`,
      `Trip Dates: ${profile.arrivalDate} to ${profile.departureDate} (${profile.travellerCount} ${profile.travellerCount === 1 ? 'traveller' : 'travellers'})`,
      `Entry Point: ${entryMeta ? entryMeta.label : profile.arrivalEntryPoint}`,
      profile.intendedCities.length > 0
        ? `Intended Cities: ${profile.intendedCities.join(', ')}`
        : 'Intended Cities: Not specified',
    ];
    for (const line of summaryLines) {
      const wrapped = doc.splitTextToSize(line, maxWidth);
      doc.text(wrapped, margin, y);
      y += wrapped.length * 14;
    }
    y += 10;

    ensureSpace(100);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(74, 21, 32);
    doc.text('Preparation Checklist', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(38, 32, 30);
    for (const item of guidance.checklist) {
      const wrapped = doc.splitTextToSize(`[ ] ${item.label}`, maxWidth - 8);
      ensureSpace(wrapped.length * 13 + 6);
      doc.text(wrapped, margin + 4, y);
      y += wrapped.length * 13 + 4;
    }
    y += 10;

    const { milestones } = buildPreparationTimeline(profile);
    ensureSpace(80);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(74, 21, 32);
    doc.text('Preparation Timeline (Planning Reminders Only)', margin, y);
    y += 16;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(38, 32, 30);
    for (const ms of milestones) {
      const label = `${ms.windowLabel}${ms.targetDate ? ` (${ms.targetDate})` : ''}: ${ms.title}`;
      const wrapped = doc.splitTextToSize(`• ${label}`, maxWidth - 8);
      ensureSpace(wrapped.length * 13 + 4);
      doc.text(wrapped, margin + 4, y);
      y += wrapped.length * 13 + 3;
    }
    y += 10;
  }

  ensureSpace(110);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(74, 21, 32);
  doc.text('Official Government Portals', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(38, 32, 30);
  const officialPortals = [
    'Indian e-Visa Portal (MHA): https://indianvisaonline.gov.in/evisa/',
    'Indian Visa Online (Regular Visas): https://indianvisaonline.gov.in/',
    'Bureau of Immigration (BoI): https://boi.gov.in/',
    'e-FRRO Registration & Extensions: https://indianfrro.gov.in/',
    'CBIC Customs Baggage Rules: https://www.cbic.gov.in/',
    'Reserve Bank of India (FEMA Currency): https://www.rbi.org.in/',
    'Incredible India (Ministry of Tourism): https://www.incredibleindia.gov.in/',
  ];
  for (const portal of officialPortals) {
    ensureSpace(16);
    doc.text(`• ${portal}`, margin + 4, y);
    y += 14;
  }
  y += 10;

  ensureSpace(90);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(74, 21, 32);
  doc.text('National Emergency & Helpline Contacts (India)', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(38, 32, 30);
  const contacts = [
    'Unified Emergency (Police / Fire / Ambulance): 112 (112.gov.in)',
    'Ministry of Tourism Helpline: 1800-11-1363 / 1363 (incredibleindia.gov.in)',
    'National Cyber Crime / Financial Fraud Helpline: 1930 (cybercrime.gov.in)',
    'Legacy Lines: Police 100 · Fire 101 · Ambulance 102 / 108 · Women 1091 / 181 · Railways 139',
  ];
  for (const line of contacts) {
    const wrapped = doc.splitTextToSize(`• ${line}`, maxWidth - 8);
    ensureSpace(wrapped.length * 13 + 4);
    doc.text(wrapped, margin + 4, y);
    y += wrapped.length * 13 + 3;
  }

  const safeArticles = filterArticlesForTravelPack(options.publishedArticles);
  if (safeArticles.length > 0) {
    y += 10;
    ensureSpace(100);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(74, 21, 32);
    doc.text('Saved & Relevant Published Guides', margin, y);
    y += 16;

    for (const article of safeArticles.slice(0, 10)) {
      ensureSpace(90);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(74, 21, 32);
      const titleLines = doc.splitTextToSize(article.title, maxWidth);
      doc.text(titleLines, margin, y);
      y += titleLines.length * 13 + 2;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(38, 32, 30);
      const summaryLines = doc.splitTextToSize(article.summary, maxWidth);
      ensureSpace(summaryLines.length * 12 + 8);
      doc.text(summaryLines, margin, y);
      y += summaryLines.length * 12 + 3;

      const bodyExcerpt = richTextToPlainText(article.content).slice(0, 500);
      if (bodyExcerpt) {
        doc.setFontSize(8.5);
        doc.setTextColor(72, 64, 58);
        const bodyLines = doc.splitTextToSize(bodyExcerpt, maxWidth);
        ensureSpace(bodyLines.length * 11 + 6);
        doc.text(bodyLines, margin, y);
        y += bodyLines.length * 11 + 3;
      }

      if (article.sourceWarning) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(146, 64, 14);
        const warnLines = doc.splitTextToSize(
          `Source Notice: ${article.sourceWarning.message}`,
          maxWidth
        );
        ensureSpace(warnLines.length * 11 + 4);
        doc.text(warnLines, margin, y);
        y += warnLines.length * 11 + 2;
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.2);
      doc.setTextColor(92, 82, 76);
      const metaLines = [
        `Source: ${article.officialSourceTitle ? `${article.officialSourceTitle} — ` : ''}${article.officialSourceAuthority} (${article.officialSourceUrl})`,
        `Last verified: ${article.lastVerifiedDate ?? 'Not specified'} · PDF generated: ${new Date().toISOString().slice(0, 10)}`,
      ];
      for (const m of metaLines) {
        const wrapped = doc.splitTextToSize(m, maxWidth);
        ensureSpace(wrapped.length * 11 + 4);
        doc.text(wrapped, margin, y);
        y += wrapped.length * 11 + 2;
      }
      y += 8;
    }
  }

  doc.save('india-visit-travel-pack.pdf');
}
