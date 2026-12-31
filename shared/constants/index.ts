export const API_VERSION = 'v1';
export const API_PREFIX = `/api/${API_VERSION}`;

export const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const SAFE_FILENAME_PATTERN = /^[a-zA-Z0-9_-]{1,80}\.(jpg|jpeg|png|webp|pdf)$/;
export const IDEMPOTENCY_KEY_PATTERN = /^[a-zA-Z0-9_.:-]{8,128}$/;

export const PAGINATION_DEFAULTS = {
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 50,
  MIN_LIMIT: 1,
} as const;

export const REQUEST_LIMITS = {
  JSON_BODY_MAX: '512kb',
  MAX_UPLOAD_BYTES_IMAGE: 8 * 1024 * 1024, // 8 MB
  MAX_UPLOAD_BYTES_PDF: 10 * 1024 * 1024, // 10 MB
  MAX_UPLOAD_BYTES_AVATAR: 2 * 1024 * 1024, // 2 MB
} as const;

export const ALLOWED_UPLOAD_MIME_TYPES = {
  avatar: ['image/jpeg', 'image/png', 'image/webp'],
  media: ['image/jpeg', 'image/png', 'image/webp'],
  document: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'],
} as const;

export const EXTENSION_TO_MIME: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

export const BLOCKED_EXTENSION_REGEX = /\.(svg|html|htm|js|mjs|cjs|php|sh|exe|bat|cmd|zip|xml)$/i;

export const BOOKING_TRANSITIONS: Record<string, readonly string[]> = {
  requested: ['reviewing', 'cancelled', 'declined'],
  reviewing: ['confirmed', 'declined', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  declined: [],
  cancelled: [],
  completed: [],
};

export const TRIP_TRANSITIONS: Record<string, readonly string[]> = {
  draft: ['planning', 'cancelled'],
  planning: ['confirmed', 'cancelled'],
  confirmed: ['in_progress', 'cancelled'],
  in_progress: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

export const TICKET_TRANSITIONS: Record<string, readonly string[]> = {
  open: ['in_progress', 'waiting_user', 'resolved', 'closed'],
  in_progress: ['waiting_user', 'resolved', 'closed'],
  waiting_user: ['in_progress', 'resolved', 'closed'],
  resolved: ['closed'],
  closed: [],
};

export const TRIP_TERMINAL_STATUSES = new Set(['completed', 'cancelled']);
export const TICKET_TERMINAL_STATUSES = new Set(['closed', 'resolved']);
