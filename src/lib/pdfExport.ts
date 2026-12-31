import { jsPDF } from 'jspdf';
import type { ComputedRouteSummary, PlannerDay, TripPlanRecord } from '@/src/types/tripPlanner';
import {
  CATEGORY_BY_ID,
  formatDistance,
  formatDuration,
} from '@/src/data/tripPlannerCatalog';

export interface PdfItineraryInput {
  title: string;
  startDate: string;
  endDate: string;
  travellerCount: number;
  pace: TripPlanRecord['pace'];
  interests: TripPlanRecord['interests'];
  cities: TripPlanRecord['cities'];
  days: PlannerDay[];
  notes?: string;
  routeSummary?: ComputedRouteSummary | null;
  sourceAttribution: string;
  updatedAt: string;
}

const BURGUNDY: [number, number, number] = [94, 23, 36];
const TERRACOTTA: [number, number, number] = [176, 86, 58];
const INK: [number, number, number] = [38, 30, 28];
const MUTED: [number, number, number] = [108, 96, 90];
const RULE: [number, number, number] = [224, 214, 201];

export function exportItineraryToPdf(input: PdfItineraryInput): void {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 48;
    }
  };

  // Header band
  doc.setFillColor(...BURGUNDY);
  doc.rect(0, 0, pageWidth, 108, 'F');

  doc.setTextColor(250, 246, 239);
  doc.setFont('times', 'bold');
  doc.setFontSize(12);
  doc.text('INDIA VISIT  ·  TRIP ITINERARY', margin, 36);

  doc.setFontSize(24);
  const titleLines = doc.splitTextToSize(input.title || 'Untitled India Journey', maxWidth) as string[];
  doc.text(titleLines.slice(0, 2), margin, 68);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(235, 224, 206);
  const metaLine = `${input.startDate} to ${input.endDate}  |  ${input.travellerCount} ${input.travellerCount === 1 ? 'traveller' : 'travellers'}  |  ${input.pace} pace`;
  doc.text(metaLine, margin, 94);

  y = 132;

  // Destinations & Interests
  doc.setTextColor(...BURGUNDY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('DESTINATIONS', margin, y);
  y += 14;
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  const cityNames = input.cities.map((c) => (c.state ? `${c.name}, ${c.state}` : c.name)).join('  ->  ');
  const cityLines = doc.splitTextToSize(cityNames || 'No destination cities selected yet.', maxWidth) as string[];
  doc.text(cityLines, margin, y);
  y += cityLines.length * 14 + 8;

  if (input.interests.length > 0) {
    doc.setTextColor(...BURGUNDY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('TRAVEL INTERESTS', margin, y);
    y += 14;
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const interestText = input.interests
      .map((id) => CATEGORY_BY_ID[id]?.label ?? id)
      .join(', ');
    const intLines = doc.splitTextToSize(interestText, maxWidth) as string[];
    doc.text(intLines, margin, y);
    y += intLines.length * 14 + 10;
  }

  // Live Route Summary (only if fetched from Google Maps Platform)
  if (input.routeSummary && input.routeSummary.totalDistanceMeters > 0) {
    ensureSpace(72);
    doc.setDrawColor(...RULE);
    doc.setFillColor(248, 244, 236);
    doc.roundedRect(margin, y, maxWidth, 56, 6, 6, 'FD');

    doc.setTextColor(...TERRACOTTA);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.text(`ESTIMATED ROUTE (${input.routeSummary.travelMode})`, margin + 12, y + 18);

    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(
      `Total distance: ${formatDistance(input.routeSummary.totalDistanceMeters)}  ·  Estimated duration: ${formatDuration(input.routeSummary.totalDurationMillis)}`,
      margin + 12,
      y + 34
    );

    doc.setTextColor(...MUTED);
    doc.setFontSize(8);
    doc.text(
      `Source: ${input.routeSummary.source}  ·  Computed: ${new Date(input.routeSummary.computedAt).toLocaleString()}`,
      margin + 12,
      y + 47
    );
    y += 72;
  }

  // Notes
  if (input.notes && input.notes.trim().length > 0) {
    ensureSpace(44);
    doc.setTextColor(...BURGUNDY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text('TRIP NOTES', margin, y);
    y += 14;
    doc.setTextColor(...INK);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const noteLines = doc.splitTextToSize(input.notes.trim(), maxWidth) as string[];
    doc.text(noteLines, margin, y);
    y += noteLines.length * 13 + 12;
  }

  // Day-by-Day Itinerary
  doc.setDrawColor(...RULE);
  doc.line(margin, y, pageWidth - margin, y);
  y += 18;

  for (const day of input.days) {
    ensureSpace(48);
    doc.setTextColor(...BURGUNDY);
    doc.setFont('times', 'bold');
    doc.setFontSize(14);
    const dayHeading = `Day ${day.dayNumber}${day.date ? ` (${day.date})` : ''} — ${day.title}`;
    doc.text(dayHeading, margin, y);
    y += 18;

    if (day.stops.length === 0) {
      doc.setTextColor(...MUTED);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9.5);
      doc.text('No stops added for this day yet.', margin + 8, y);
      y += 18;
      continue;
    }

    for (const stop of day.stops) {
      ensureSpace(42);
      const timePrefix = stop.timeSlot ? `${stop.timeSlot}  ` : '';
      const durSuffix =
        stop.durationMinutes && stop.durationMinutes > 0
          ? `  (${stop.durationMinutes} min planned)`
          : '';
      doc.setTextColor(...TERRACOTTA);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.text(stop.type.toUpperCase(), margin + 8, y);

      doc.setTextColor(...INK);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      const stopTitle = `${timePrefix}${stop.title}${durSuffix}`;
      const stopTitleLines = doc.splitTextToSize(stopTitle, maxWidth - 88) as string[];
      doc.text(stopTitleLines, margin + 82, y);
      y += stopTitleLines.length * 13;

      if (stop.formattedAddress) {
        doc.setTextColor(...MUTED);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        const addrLines = doc.splitTextToSize(stop.formattedAddress, maxWidth - 88) as string[];
        doc.text(addrLines, margin + 82, y);
        y += addrLines.length * 11;
      }

      if (stop.notes) {
        doc.setTextColor(...INK);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        const nLines = doc.splitTextToSize(stop.notes, maxWidth - 88) as string[];
        doc.text(nLines, margin + 82, y);
        y += nLines.length * 11;
      }

      y += 7;
    }

    y += 10;
  }

  // Footer attribution & disclaimer on every page
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(...RULE);
    doc.line(margin, pageHeight - 40, pageWidth - margin, pageHeight - 40);
    doc.setTextColor(...MUTED);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(
      `Sources: ${input.sourceAttribution}. Last updated: ${new Date(input.updatedAt).toLocaleString()}.`,
      margin,
      pageHeight - 28
    );
    doc.text(
      `No live hotel availability or pricing is included in this export.  ·  Page ${i} of ${totalPages}`,
      margin,
      pageHeight - 17
    );
  }

  const safeSlug = (input.title || 'india-visit-itinerary')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  doc.save(`${safeSlug || 'india-visit-itinerary'}.pdf`);
}
