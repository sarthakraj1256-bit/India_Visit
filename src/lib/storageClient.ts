import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { auth, storage } from '@/src/lib/firebase';
import { EXTENSION_TO_MIME } from '../../shared/constants';

export const STORAGE_LIMITS = {
  AVATAR_MAX_BYTES: 2 * 1024 * 1024,
  DOCUMENT_MAX_BYTES: 10 * 1024 * 1024,
} as const;

export const ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const ALLOWED_DOCUMENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export { EXTENSION_TO_MIME };

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const SAFE_OBJECT_KEY = /^[a-zA-Z0-9_-]{1,80}\.(jpg|jpeg|png|webp|pdf)$/;

export function buildSafeObjectName(mimeType: string, seed?: string): string {
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) {
    throw new Error('Unsupported file type. Only JPEG, PNG, WebP, and PDF are allowed.');
  }
  const base = (
    seed ??
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`)
  )
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);

  if (!base) {
    throw new Error('Unable to construct safe filename.');
  }
  const candidate = `${base}.${ext}`;
  if (!SAFE_OBJECT_KEY.test(candidate)) {
    throw new Error('Filename does not satisfy security constraints.');
  }
  return candidate;
}

export function validateUploadFile(
  file: { name: string; type: string; size: number },
  purpose: 'avatar' | 'document'
): void {
  const lower = file.name.toLowerCase();
  if (lower.includes('..') || lower.includes('/') || lower.includes('\\')) {
    throw new Error('Invalid filename path.');
  }
  if (/\.(svg|html|htm|js|mjs|cjs|php|sh|exe|bat|cmd|zip|xml)$/i.test(lower)) {
    throw new Error('This file extension is blocked for security reasons.');
  }

  const allowedMimes = purpose === 'avatar' ? ALLOWED_AVATAR_MIMES : ALLOWED_DOCUMENT_MIMES;
  if (!allowedMimes.has(file.type)) {
    throw new Error(
      purpose === 'avatar'
        ? 'Avatars must be JPEG, PNG, or WebP images.'
        : 'Documents must be JPEG, PNG, WebP, or PDF files.'
    );
  }

  const extMatch = /\.([a-z0-9]+)$/i.exec(lower);
  const ext = extMatch?.[1] ?? '';
  const expectedMime = EXTENSION_TO_MIME[ext];
  if (!expectedMime || expectedMime !== file.type) {
    throw new Error(
      `File extension .${ext || '(none)'} does not match declared file type ${file.type}.`
    );
  }

  const maxBytes =
    purpose === 'avatar' ? STORAGE_LIMITS.AVATAR_MAX_BYTES : STORAGE_LIMITS.DOCUMENT_MAX_BYTES;
  if (file.size <= 0 || file.size > maxBytes) {
    throw new Error(
      `File size must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`
    );
  }
}

function requireVerifiedUid(): string {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required before accessing private storage.');
  }
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before uploading files.');
  }
  return user.uid;
}

function assertOwnedStoragePath(objectPath: string, uid: string): void {
  if (
    objectPath.includes('..') ||
    (!objectPath.startsWith(`users/${uid}/avatar/`) &&
      !objectPath.startsWith(`users/${uid}/documents/`))
  ) {
    throw new Error('Access denied: storage path is outside your personal folder.');
  }
}

export async function uploadOwnAvatar(file: File): Promise<{ path: string; url: string }> {
  const uid = requireVerifiedUid();
  validateUploadFile(file, 'avatar');
  const objectName = buildSafeObjectName(file.type);
  const objectPath = `users/${uid}/avatar/${objectName}`;
  const fileRef = ref(storage, objectPath);
  await uploadBytes(fileRef, file, { contentType: file.type });
  const url = await getDownloadURL(fileRef);
  return { path: objectPath, url };
}

export async function uploadPrivateDocument(file: File): Promise<{ path: string }> {
  const uid = requireVerifiedUid();
  validateUploadFile(file, 'document');
  const objectName = buildSafeObjectName(file.type);
  const objectPath = `users/${uid}/documents/${objectName}`;
  const fileRef = ref(storage, objectPath);
  await uploadBytes(fileRef, file, { contentType: file.type });
  return { path: objectPath };
}

export async function getPrivateDocumentUrl(objectPath: string): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required.');
  }
  assertOwnedStoragePath(objectPath, user.uid);
  return getDownloadURL(ref(storage, objectPath));
}

export async function deleteOwnStorageFile(objectPath: string): Promise<void> {
  const uid = requireVerifiedUid();
  assertOwnedStoragePath(objectPath, uid);
  await deleteObject(ref(storage, objectPath));
}
