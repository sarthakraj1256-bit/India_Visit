import { z } from 'zod';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  BLOCKED_EXTENSION_REGEX,
  EXTENSION_TO_MIME,
  ID_PATTERN,
  ISO_DATE_PATTERN,
  PAGINATION_DEFAULTS,
  REQUEST_LIMITS,
  SAFE_FILENAME_PATTERN,
  SLUG_PATTERN,
} from '../constants';
import { USER_ROLES } from '../rbac/roles';

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const DANGEROUS_MARKUP = /<\s*\/?\s*(script|iframe|object|embed|svg)\b|on[a-z]+\s*=|javascript\s*:/i;

export const safeText = (min: number, max: number) =>
  z
    .string()
    .transform((v) => v.replace(CONTROL_CHARS, '').trim())
    .pipe(
      z
        .string()
        .min(min)
        .max(max)
        .refine((v) => !DANGEROUS_MARKUP.test(v), 'Potentially unsafe HTML or script content is not allowed.')
    );

export const idString = z.string().regex(ID_PATTERN, 'Invalid identifier format.');

export const idParamSchema = z.object({
  id: idString,
});

export const userIdParamSchema = z.object({
  userId: idString,
});

export const orgIdParamSchema = z.object({
  orgId: idString,
});

export const slugParamSchema = z.object({
  slug: z.string().min(2).max(80).regex(SLUG_PATTERN, 'Invalid slug format.'),
});

export const httpsUrlSchema = z
  .string()
  .max(512)
  .url()
  .refine((u) => {
    try {
      const parsed = new URL(u);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Only https:// URLs are allowed.');

function isRealCalendarDate(value: string): boolean {
  const parts = value.split('-');
  if (parts.length !== 3) return false;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .regex(ISO_DATE_PATTERN, 'Date must follow YYYY-MM-DD format.')
  .refine(isRealCalendarDate, 'Date must be a valid calendar date.');

export const paginationQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(PAGINATION_DEFAULTS.MIN_LIMIT)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.DEFAULT_LIMIT),
  cursor: z.string().max(256).optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// ---- Auth & Users ----
export const registerProfileSchema = z
  .object({
    displayName: safeText(2, 80),
    preferredLanguage: z
      .string()
      .regex(/^[a-z]{2}(?:-[A-Z]{2})?$/, 'Must be a valid BCP-47 locale.')
      .default('en-US'),
  })
  .strict();

export const updateSelfUserSchema = z
  .object({
    displayName: safeText(2, 80).optional(),
    preferredLanguage: z
      .string()
      .regex(/^[a-z]{2}(?:-[A-Z]{2})?$/, 'Must be a valid BCP-47 locale.')
      .optional(),
  })
  .strict();

// ---- Traveller Profile (PII) ----
export const travelPreferencesSchema = z
  .object({
    pace: z.enum(['relaxed', 'balanced', 'active']).optional(),
    budgetTier: z.enum(['boutique', 'luxury', 'ultra_luxury']).optional(),
    interests: z.array(safeText(2, 40)).max(12).optional(),
    preferredMonths: z
      .array(
        z.enum([
          'Jan',
          'Feb',
          'Mar',
          'Apr',
          'May',
          'Jun',
          'Jul',
          'Aug',
          'Sep',
          'Oct',
          'Nov',
          'Dec',
        ])
      )
      .max(12)
      .optional(),
  })
  .strict();

export const upsertTravellerProfileSchema = z
  .object({
    nationalityCode: z.string().regex(/^[A-Z]{2}$/, 'Use ISO-3166 alpha-2 code.'),
    passportCountryCode: z
      .string()
      .regex(/^[A-Z]{2}$/, 'Use ISO-3166 alpha-2 code.')
      .optional(),
    phone: z
      .string()
      .regex(/^\+[1-9]\d{6,14}$/, 'Phone must be in E.164 format.')
      .optional(),
    emergencyContact: z
      .object({
        name: safeText(2, 80),
        relation: safeText(2, 40),
        phone: z.string().regex(/^\+[1-9]\d{6,14}$/, 'Phone must be in E.164 format.'),
      })
      .strict()
      .optional(),
    dietaryNotes: safeText(0, 300).optional(),
    accessibilityNotes: safeText(0, 300).optional(),
    travelPreferences: travelPreferencesSchema.optional(),
    plannedTravelStart: isoDateSchema.optional(),
    plannedTravelEnd: isoDateSchema.optional(),
    defaultTravellerCount: z.number().int().min(1).max(20).optional(),
    savedDestinationIds: z.array(idString).max(50).optional(),
    savedExperienceIds: z.array(idString).max(50).optional(),
    consentAccepted: z.literal(true),
  })
  .strict()
  .refine(
    (d) => !d.plannedTravelStart || !d.plannedTravelEnd || d.plannedTravelEnd >= d.plannedTravelStart,
    {
      message: 'plannedTravelEnd must be on or after plannedTravelStart.',
      path: ['plannedTravelEnd'],
    }
  );

export const updateSavedItemSchema = z
  .object({
    kind: z.enum(['destination', 'experience']),
    itemId: idString,
    action: z.enum(['add', 'remove']),
  })
  .strict();

// ---- Trips ----
export const createTripSchema = z
  .object({
    title: safeText(3, 120),
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    travellerCount: z.number().int().min(1).max(20),
    pace: z.enum(['relaxed', 'balanced', 'active']).default('balanced'),
    budgetTier: z.enum(['boutique', 'luxury', 'ultra_luxury']).default('boutique'),
    notes: safeText(0, 1000).optional(),
  })
  .strict()
  .refine((d) => d.endDate >= d.startDate, {
    message: 'endDate must be on or after startDate.',
    path: ['endDate'],
  });

export const updateTripSchema = z
  .object({
    title: safeText(3, 120).optional(),
    startDate: isoDateSchema.optional(),
    endDate: isoDateSchema.optional(),
    travellerCount: z.number().int().min(1).max(20).optional(),
    pace: z.enum(['relaxed', 'balanced', 'active']).optional(),
    budgetTier: z.enum(['boutique', 'luxury', 'ultra_luxury']).optional(),
    status: z
      .enum(['draft', 'planning', 'confirmed', 'in_progress', 'completed', 'cancelled'])
      .optional(),
    notes: safeText(0, 1000).optional(),
  })
  .strict();

// ---- Itineraries ----
const itineraryItemSchema = z
  .object({
    id: idString,
    timeSlot: z.string().max(16).optional(),
    title: safeText(2, 140),
    type: z.enum(['stay', 'experience', 'transfer', 'dining', 'free_time', 'orientation']),
    notes: safeText(0, 600).optional(),
  })
  .strict();

const itineraryDaySchema = z
  .object({
    dayNumber: z.number().int().min(1).max(60),
    title: safeText(2, 120),
    destinationId: idString.optional(),
    items: z.array(itineraryItemSchema).max(20),
  })
  .strict();

function validateItineraryDaysUniqueness(
  days: Array<{ dayNumber: number; items: Array<{ id: string }> }> | undefined,
  ctx: z.RefinementCtx
): void {
  if (!days) return;
  const seenDays = new Set<number>();
  const seenItems = new Set<string>();
  for (let i = 0; i < days.length; i += 1) {
    const day = days[i];
    if (seenDays.has(day.dayNumber)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['days', i, 'dayNumber'],
        message: `Duplicate itinerary dayNumber ${day.dayNumber}.`,
      });
    }
    seenDays.add(day.dayNumber);
    for (let j = 0; j < day.items.length; j += 1) {
      const item = day.items[j];
      if (seenItems.has(item.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['days', i, 'items', j, 'id'],
          message: `Duplicate itinerary item id ${item.id}.`,
        });
      }
      seenItems.add(item.id);
    }
  }
}

export const createItinerarySchema = z
  .object({
    tripId: idString,
    title: safeText(3, 120),
    summary: safeText(0, 600).optional(),
    days: z.array(itineraryDaySchema).min(1).max(30),
  })
  .strict()
  .superRefine((data, ctx) => validateItineraryDaysUniqueness(data.days, ctx));

export const updateItinerarySchema = z
  .object({
    title: safeText(3, 120).optional(),
    summary: safeText(0, 600).optional(),
    days: z.array(itineraryDaySchema).min(1).max(30).optional(),
  })
  .strict()
  .superRefine((data, ctx) => validateItineraryDaysUniqueness(data.days, ctx));

// ---- Destinations ----
export const destinationQuerySchema = paginationQuerySchema.extend({
  category: z.enum(['heritage', 'waterways', 'cultural', 'himalayas', 'coastal']).optional(),
  state: safeText(1, 80).optional(),
  status: z.enum(['draft', 'review', 'published', 'archived']).optional(),
  sortBy: z.enum(['name', 'createdAt']).default('name'),
});

export const createDestinationSchema = z
  .object({
    slug: z.string().min(2).max(80).regex(SLUG_PATTERN),
    name: safeText(2, 120),
    state: safeText(2, 80),
    category: z.enum(['heritage', 'waterways', 'cultural', 'himalayas', 'coastal']),
    seasonWindow: safeText(3, 40),
    suggestedDays: safeText(3, 30),
    summary: safeText(10, 400),
    status: z.enum(['draft', 'review', 'published', 'archived']).default('draft'),
  })
  .strict();

// ---- Providers ----
export const createProviderSchema = z
  .object({
    name: safeText(2, 120),
    region: safeText(2, 80),
    category: z.enum(['hospitality', 'guide', 'transport', 'craft', 'wellness']),
    description: safeText(10, 1200),
    contactEmail: z.string().email().max(254),
  })
  .strict();

export const updateProviderStatusSchema = z
  .object({
    verificationStatus: z.enum(['pending', 'approved', 'rejected', 'suspended']),
    reason: safeText(3, 300).optional(),
  })
  .strict();

// ---- Experiences ----
export const experienceQuerySchema = paginationQuerySchema.extend({
  destinationId: idString.optional(),
  providerId: idString.optional(),
  category: z
    .enum(['heritage', 'culinary', 'wellness', 'craft', 'nature', 'spiritual'])
    .optional(),
  status: z.enum(['draft', 'pending_review', 'published', 'suspended']).optional(),
  sortBy: z.enum(['title', 'priceHintUsd', 'createdAt']).default('createdAt'),
});

export const createExperienceSchema = z
  .object({
    providerId: idString,
    destinationId: idString,
    title: safeText(3, 120),
    category: z.enum(['heritage', 'culinary', 'wellness', 'craft', 'nature', 'spiritual']),
    durationMinutes: z.number().int().min(15).max(1440),
    priceHintUsd: z.number().min(0).max(50000),
    description: safeText(10, 2000),
  })
  .strict();

export const publishExperienceSchema = z
  .object({
    status: z.enum(['draft', 'pending_review', 'published', 'suspended']),
  })
  .strict();

// ---- Partner Management ----
export const invitePartnerMemberSchema = z
  .object({
    userId: idString,
    role: z.enum(['partner_staff']),
  })
  .strict();

// ---- Booking Requests ----
export const createBookingRequestSchema = z
  .object({
    tripId: idString,
    experienceId: idString,
    preferredDate: isoDateSchema,
    guestCount: z.number().int().min(1).max(20),
    notes: safeText(0, 800).optional(),
  })
  .strict();

export const updateBookingStatusSchema = z
  .object({
    status: z.enum(['reviewing', 'confirmed', 'declined', 'cancelled', 'completed']),
    note: safeText(0, 400).optional(),
  })
  .strict();

export const bookingQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum(['requested', 'reviewing', 'confirmed', 'declined', 'cancelled', 'completed'])
    .optional(),
  tripId: idString.optional(),
  providerId: idString.optional(),
  sortBy: z.enum(['createdAt', 'preferredDate']).default('createdAt'),
});

// ---- Support Tickets ----
export const createTicketSchema = z
  .object({
    subject: safeText(4, 140),
    category: z.enum(['planning', 'booking', 'safety', 'account', 'technical']),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    message: safeText(5, 2000),
  })
  .strict();

export const addTicketMessageSchema = z
  .object({
    body: safeText(1, 2000),
  })
  .strict();

export const updateTicketSchema = z
  .object({
    status: z.enum(['open', 'in_progress', 'waiting_user', 'resolved', 'closed']).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    assignedAgentUid: idString.nullable().optional(),
  })
  .strict();

// ---- Notifications ----
export const createNotificationSchema = z
  .object({
    recipientUid: idString,
    title: safeText(2, 120),
    body: safeText(2, 600),
    category: z.enum(['booking', 'support', 'trip', 'system', 'security']).default('system'),
  })
  .strict();

// ---- AI Concierge ----
export const conciergePromptSchema = z
  .object({
    prompt: safeText(3, 1500),
    regionContext: safeText(0, 120).optional(),
    travelMonth: safeText(0, 30).optional(),
  })
  .strict();

export const culturalBriefSchema = z
  .object({
    region: safeText(2, 80),
    nationality: safeText(2, 60).optional(),
  })
  .strict();

// ---- File Upload Metadata Security Validation ----
export const fileUploadMetadataSchema = z
  .object({
    purpose: z.enum(['avatar', 'media', 'document']),
    fileName: z
      .string()
      .max(85)
      .refine((name) => !name.includes('..') && !name.includes('/') && !name.includes('\\'), {
        message: 'Path traversal characters are not allowed.',
      })
      .refine((name) => !BLOCKED_EXTENSION_REGEX.test(name), {
        message: 'File extension is explicitly blocked for security.',
      })
      .refine((name) => SAFE_FILENAME_PATTERN.test(name), {
        message: 'Filename must use alphanumeric characters, underscores, hyphens, and an allowed extension.',
      }),
    mimeType: z.string().max(80),
    sizeBytes: z.number().int().positive(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const allowedMimes = ALLOWED_UPLOAD_MIME_TYPES[data.purpose] as readonly string[];
    if (!allowedMimes.includes(data.mimeType)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mimeType'],
        message: `MIME type ${data.mimeType} is not permitted for ${data.purpose} uploads.`,
      });
    }
    const extMatch = /\.([a-z0-9]+)$/i.exec(data.fileName);
    const ext = extMatch?.[1]?.toLowerCase() ?? '';
    const expectedMime = EXTENSION_TO_MIME[ext];
    if (!expectedMime || expectedMime !== data.mimeType) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fileName'],
        message: `File extension .${ext || '(none)'} does not match declared MIME type ${data.mimeType}.`,
      });
    }
    const maxBytes =
      data.purpose === 'avatar'
        ? REQUEST_LIMITS.MAX_UPLOAD_BYTES_AVATAR
        : data.purpose === 'media'
          ? REQUEST_LIMITS.MAX_UPLOAD_BYTES_IMAGE
          : REQUEST_LIMITS.MAX_UPLOAD_BYTES_PDF;
    if (data.sizeBytes > maxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['sizeBytes'],
        message: `File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      });
    }
  });

export const deactivateAccountSchema = z
  .object({
    reason: safeText(1, 200).optional(),
  })
  .strict();

// ---- Admin Operations ----
export const assignUserRoleSchema = z
  .object({
    role: z.enum(USER_ROLES),
    organisationId: idString.nullable().optional(),
    reason: safeText(5, 300),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    status: z.enum(['active', 'suspended']),
    reason: safeText(5, 300),
  })
  .strict();

export const auditQuerySchema = paginationQuerySchema.extend({
  actorUid: idString.optional(),
  resourceType: safeText(1, 60).optional(),
  outcome: z.enum(['success', 'denied', 'failure']).optional(),
});
