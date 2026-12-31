import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteObject,
  getBytes,
  getMetadata,
  listAll,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const EMULATOR_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
const PROJECT_ID = 'gen-lang-client-0966069065';
const RULES_PATH = path.resolve(process.cwd(), 'storage.rules');

const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

// Only execute when the Firebase Storage Emulator is running.
// Run locally via: npm run test:emulator:storage
const suite = EMULATOR_HOST ? describe : describe.skip;

function parseEmulatorHost(raw: string | undefined): { host: string; port: number } {
  if (!raw) return { host: '127.0.0.1', port: 9199 };
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 9199 };
}

const smallBytes = (content = 'india-visit-test-payload') =>
  new TextEncoder().encode(content);

suite('Firebase Storage Security Rules — Live Local Emulator Suite (@firebase/rules-unit-testing)', () => {
  let testEnv: RulesTestEnvironment;

  const authed = (
    uid: string,
    options: { emailVerified?: boolean; claims?: Record<string, unknown> } = {}
  ) =>
    testEnv
      .authenticatedContext(uid, {
        email_verified: options.emailVerified ?? true,
        ...(options.claims ?? {}),
      })
      .storage();

  const unauthed = () => testEnv.unauthenticatedContext().storage();

  async function seedBaseObjects() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const storage = ctx.storage();

      await uploadBytes(
        ref(storage, 'users/userA/avatar/existing.jpg'),
        smallBytes('avatar-a'),
        { contentType: 'image/jpeg' }
      );
      await uploadBytes(
        ref(storage, 'users/userB/avatar/existing.png'),
        smallBytes('avatar-b'),
        { contentType: 'image/png' }
      );
      await uploadBytes(
        ref(storage, 'users/userA/documents/itinerary.pdf'),
        smallBytes('doc-a'),
        { contentType: 'application/pdf' }
      );
      await uploadBytes(
        ref(storage, 'users/userB/documents/passport.pdf'),
        smallBytes('doc-b'),
        { contentType: 'application/pdf' }
      );
      await uploadBytes(
        ref(storage, 'organisations/orgA/verification/kyb.pdf'),
        smallBytes('kyb-doc'),
        { contentType: 'application/pdf' }
      );
      await uploadBytes(
        ref(storage, 'public/destinations/jaipur/hero.webp'),
        smallBytes('jaipur-hero'),
        { contentType: 'image/webp' }
      );
    });
  }

  beforeAll(async () => {
    const { host, port } = parseEmulatorHost(EMULATOR_HOST);
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      storage: {
        host,
        port,
        rules: fs.readFileSync(RULES_PATH, 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearStorage();
    await seedBaseObjects();
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  it('denies unauthenticated read, upload, list, and delete on private and unknown paths', async () => {
    const anon = unauthed();

    // Private avatars & documents
    await assertFails(getBytes(ref(anon, 'users/userA/avatar/existing.jpg')));
    await assertFails(getMetadata(ref(anon, 'users/userA/avatar/existing.jpg')));
    await assertFails(
      uploadBytes(ref(anon, 'users/userA/avatar/anon.jpg'), smallBytes(), {
        contentType: 'image/jpeg',
      })
    );
    await assertFails(deleteObject(ref(anon, 'users/userA/avatar/existing.jpg')));

    await assertFails(getBytes(ref(anon, 'users/userA/documents/itinerary.pdf')));
    await assertFails(
      uploadBytes(ref(anon, 'users/userA/documents/anon.pdf'), smallBytes(), {
        contentType: 'application/pdf',
      })
    );
    await assertFails(deleteObject(ref(anon, 'users/userA/documents/itinerary.pdf')));

    // Listing directories is not permitted
    await assertFails(listAll(ref(anon, 'users/userA/documents')));

    // Organisation KYB and unknown paths
    await assertFails(getBytes(ref(anon, 'organisations/orgA/verification/kyb.pdf')));
    await assertFails(getBytes(ref(anon, 'uploads/userA/random.pdf')));
  });

  it('enforces verified vs unverified user permissions on owner paths', async () => {
    const verifiedA = authed('userA', { emailVerified: true });
    const unverifiedA = authed('userA', { emailVerified: false });

    // Current rules allow signed-in owner reads even before email verification
    await assertSucceeds(getBytes(ref(unverifiedA, 'users/userA/avatar/existing.jpg')));
    await assertSucceeds(getBytes(ref(unverifiedA, 'users/userA/documents/itinerary.pdf')));

    // Unverified owner CANNOT create, overwrite, or delete avatars or documents
    await assertFails(
      uploadBytes(ref(unverifiedA, 'users/userA/avatar/unverified.png'), smallBytes(), {
        contentType: 'image/png',
      })
    );
    await assertFails(
      uploadBytes(ref(unverifiedA, 'users/userA/avatar/existing.jpg'), smallBytes('overwrite'), {
        contentType: 'image/jpeg',
      })
    );
    await assertFails(deleteObject(ref(unverifiedA, 'users/userA/avatar/existing.jpg')));
    await assertFails(
      uploadBytes(ref(unverifiedA, 'users/userA/documents/unverified.pdf'), smallBytes(), {
        contentType: 'application/pdf',
      })
    );
    await assertFails(deleteObject(ref(unverifiedA, 'users/userA/documents/itinerary.pdf')));

    // Verified owner CAN read, create, update, and delete own files
    await assertSucceeds(getBytes(ref(verifiedA, 'users/userA/avatar/existing.jpg')));
    await assertSucceeds(
      uploadBytes(ref(verifiedA, 'users/userA/avatar/new_avatar.webp'), smallBytes(), {
        contentType: 'image/webp',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(verifiedA, 'users/userA/avatar/new_avatar.webp'), smallBytes('updated'), {
        contentType: 'image/webp',
      })
    );
    await assertSucceeds(deleteObject(ref(verifiedA, 'users/userA/avatar/new_avatar.webp')));

    await assertSucceeds(
      uploadBytes(ref(verifiedA, 'users/userA/documents/visa_copy.pdf'), smallBytes(), {
        contentType: 'application/pdf',
      })
    );
    await assertSucceeds(deleteObject(ref(verifiedA, 'users/userA/documents/visa_copy.pdf')));
  });

  it('enforces strict cross-user isolation on avatars and documents', async () => {
    const userA = authed('userA', { emailVerified: true });

    await assertFails(getBytes(ref(userA, 'users/userB/avatar/existing.png')));
    await assertFails(getMetadata(ref(userA, 'users/userB/avatar/existing.png')));
    await assertFails(
      uploadBytes(ref(userA, 'users/userB/avatar/hijack.png'), smallBytes(), {
        contentType: 'image/png',
      })
    );
    await assertFails(deleteObject(ref(userA, 'users/userB/avatar/existing.png')));

    await assertFails(getBytes(ref(userA, 'users/userB/documents/passport.pdf')));
    await assertFails(
      uploadBytes(ref(userA, 'users/userB/documents/hijack.pdf'), smallBytes(), {
        contentType: 'application/pdf',
      })
    );
    await assertFails(deleteObject(ref(userA, 'users/userB/documents/passport.pdf')));
  });

  it('denies access to all undeclared default-deny paths', async () => {
    const userA = authed('userA', { emailVerified: true });
    const adminA = authed('adminA', { emailVerified: true, claims: { role: 'super_admin' } });

    const deniedPaths = [
      'uploads/userA/doc.pdf',
      'tmp/scratch.png',
      'backups/export.pdf',
      'users/userA/other/file.png',
      'root.jpg',
    ];

    for (const p of deniedPaths) {
      await assertFails(getBytes(ref(userA, p)));
      await assertFails(
        uploadBytes(ref(userA, p), smallBytes(), { contentType: 'image/png' })
      );
      await assertFails(
        uploadBytes(ref(adminA, p), smallBytes(), { contentType: 'application/pdf' })
      );
    }
  });

  it('locks organisation KYB verification files from all client access (including admins)', async () => {
    const anon = unauthed();
    const partnerOwner = authed('partnerA', {
      emailVerified: true,
      claims: { role: 'partner_owner', organisationId: 'orgA' },
    });
    const admin = authed('adminA', {
      emailVerified: true,
      claims: { role: 'super_admin' },
    });

    for (const ctx of [anon, partnerOwner, admin]) {
      await assertFails(getBytes(ref(ctx, 'organisations/orgA/verification/kyb.pdf')));
      await assertFails(
        uploadBytes(ref(ctx, 'organisations/orgA/verification/new_kyb.pdf'), smallBytes(), {
          contentType: 'application/pdf',
        })
      );
      await assertFails(deleteObject(ref(ctx, 'organisations/orgA/verification/kyb.pdf')));
    }
  });

  it('allows public read-only access on destination media and denies all client writes', async () => {
    const anon = unauthed();
    const editor = authed('editorA', {
      emailVerified: true,
      claims: { role: 'content_editor' },
    });
    const admin = authed('adminA', {
      emailVerified: true,
      claims: { role: 'super_admin' },
    });

    await assertSucceeds(getBytes(ref(anon, 'public/destinations/jaipur/hero.webp')));
    await assertSucceeds(getBytes(ref(editor, 'public/destinations/jaipur/hero.webp')));

    for (const ctx of [anon, editor, admin]) {
      await assertFails(
        uploadBytes(ref(ctx, 'public/destinations/jaipur/new.webp'), smallBytes(), {
          contentType: 'image/webp',
        })
      );
      await assertFails(
        uploadBytes(ref(ctx, 'public/destinations/jaipur/hero.webp'), smallBytes('tampered'), {
          contentType: 'image/webp',
        })
      );
      await assertFails(deleteObject(ref(ctx, 'public/destinations/jaipur/hero.webp')));
    }
  });

  it('enforces exact file-size boundaries (0 bytes, 2 MiB avatar cap, 10 MiB document cap)', async () => {
    const userA = authed('userA', { emailVerified: true });

    // Avatar boundaries
    await assertFails(
      uploadBytes(ref(userA, 'users/userA/avatar/empty.jpg'), new Uint8Array(0), {
        contentType: 'image/jpeg',
      })
    );
    await assertSucceeds(
      uploadBytes(
        ref(userA, 'users/userA/avatar/exact_max.jpg'),
        new Uint8Array(AVATAR_MAX_BYTES),
        { contentType: 'image/jpeg' }
      )
    );
    await assertFails(
      uploadBytes(
        ref(userA, 'users/userA/avatar/over_max.jpg'),
        new Uint8Array(AVATAR_MAX_BYTES + 1),
        { contentType: 'image/jpeg' }
      )
    );

    // Document boundaries
    await assertFails(
      uploadBytes(ref(userA, 'users/userA/documents/empty.pdf'), new Uint8Array(0), {
        contentType: 'application/pdf',
      })
    );
    await assertSucceeds(
      uploadBytes(
        ref(userA, 'users/userA/documents/exact_max.pdf'),
        new Uint8Array(DOCUMENT_MAX_BYTES),
        { contentType: 'application/pdf' }
      )
    );
    await assertFails(
      uploadBytes(
        ref(userA, 'users/userA/documents/over_max.pdf'),
        new Uint8Array(DOCUMENT_MAX_BYTES + 1),
        { contentType: 'application/pdf' }
      )
    );
  });

  it('enforces allowed and disallowed MIME types for avatars and documents', async () => {
    const userA = authed('userA', { emailVerified: true });

    // Allowed avatar MIMEs
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/avatar/a1.jpg'), smallBytes(), {
        contentType: 'image/jpeg',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/avatar/a2.png'), smallBytes(), {
        contentType: 'image/png',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/avatar/a3.webp'), smallBytes(), {
        contentType: 'image/webp',
      })
    );

    // Disallowed avatar MIMEs
    for (const [name, mime] of [
      ['bad.pdf', 'application/pdf'],
      ['bad.svg', 'image/svg+xml'],
      ['bad.html', 'text/html'],
      ['bad.js', 'application/javascript'],
      ['bad.jpg', 'image/svg+xml'],
      ['bad.png', 'text/html'],
    ] as const) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/avatar/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }

    // Allowed document MIMEs
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/documents/d1.pdf'), smallBytes(), {
        contentType: 'application/pdf',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/documents/d2.jpeg'), smallBytes(), {
        contentType: 'image/jpeg',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/documents/d3.png'), smallBytes(), {
        contentType: 'image/png',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(userA, 'users/userA/documents/d4.webp'), smallBytes(), {
        contentType: 'image/webp',
      })
    );

    // Disallowed document MIMEs
    for (const [name, mime] of [
      ['bad.svg', 'image/svg+xml'],
      ['bad.html', 'text/html'],
      ['bad.zip', 'application/zip'],
      ['bad.xml', 'application/xml'],
      ['bad.pdf', 'text/html'],
      ['bad.pdf', 'application/javascript'],
    ] as const) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/documents/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }
  });

  it('rejects malformed filenames, dangerous extensions, uppercase extensions, long names, and traversal paths', async () => {
    const userA = authed('userA', { emailVerified: true });
    const tooLong = `${'a'.repeat(81)}.png`;

    const invalidAvatarNames = [
      'vector.svg',
      'page.html',
      'shell.php',
      'payload.exe',
      'invoice.pdf',
      'photo.JPG',
      'my photo.png',
      'nested/photo.png',
      '../userB/avatar/existing.png',
      '%2e%2e%2fuserB.png',
      'a..b.png',
      tooLong,
    ];

    for (const bad of invalidAvatarNames) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/avatar/${bad}`), smallBytes(), {
          contentType: 'image/png',
        })
      );
    }

    const invalidDocumentNames = [
      'vector.svg',
      'page.html',
      'script.js',
      'archive.zip',
      'doc.PDF',
      'my doc.pdf',
      'sub/doc.pdf',
      '../userB/documents/passport.pdf',
      '%2e%2e%2fpassport.pdf',
      tooLong.replace('.png', '.pdf'),
    ];

    for (const bad of invalidDocumentNames) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/documents/${bad}`), smallBytes(), {
          contentType: 'application/pdf',
        })
      );
    }
  });

  // -------------------------------------------------------------------------
  // Phase 2 Security Tests (enabled — run via: npm run test:emulator:storage)
  // -------------------------------------------------------------------------

  it('enforces strict extension and MIME-type coupling (positive and negative cases)', async () => {
    const userA = authed('userA', { emailVerified: true });

    // Positive: matching avatar pairs
    for (const [name, mime] of [
      ['ok_a.jpg', 'image/jpeg'],
      ['ok_b.jpeg', 'image/jpeg'],
      ['ok_c.png', 'image/png'],
      ['ok_d.webp', 'image/webp'],
    ] as const) {
      await assertSucceeds(
        uploadBytes(ref(userA, `users/userA/avatar/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }

    // Positive: matching document pairs
    for (const [name, mime] of [
      ['ok_doc.pdf', 'application/pdf'],
      ['ok_doc.jpg', 'image/jpeg'],
      ['ok_doc.jpeg', 'image/jpeg'],
      ['ok_doc.png', 'image/png'],
      ['ok_doc.webp', 'image/webp'],
    ] as const) {
      await assertSucceeds(
        uploadBytes(ref(userA, `users/userA/documents/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }

    // Negative: mismatched avatar pairs
    for (const [name, mime] of [
      ['mismatch.jpg', 'image/png'],
      ['mismatch.jpeg', 'image/webp'],
      ['mismatch.png', 'image/jpeg'],
      ['mismatch.webp', 'image/png'],
      ['mismatch.pdf', 'image/jpeg'],
    ] as const) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/avatar/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }

    // Negative: mismatched document pairs
    for (const [name, mime] of [
      ['fake.pdf', 'image/jpeg'],
      ['fake.pdf', 'image/png'],
      ['fake.pdf', 'image/webp'],
      ['photo.jpg', 'application/pdf'],
      ['photo.jpeg', 'image/png'],
      ['photo.png', 'application/pdf'],
      ['photo.webp', 'image/jpeg'],
    ] as const) {
      await assertFails(
        uploadBytes(ref(userA, `users/userA/documents/${name}`), smallBytes(), {
          contentType: mime,
        })
      );
    }
  });

  it('denies deactivated, suspended, and disabled accounts from reading, uploading, overwriting, or deleting private files', async () => {
    const blockedContexts = [
      authed('userA', { emailVerified: true, claims: { accountStatus: 'deactivated' } }),
      authed('userA', { emailVerified: true, claims: { accountStatus: 'suspended' } }),
      authed('userA', { emailVerified: true, claims: { disabled: true } }),
    ];

    for (const ctx of blockedContexts) {
      await assertFails(getBytes(ref(ctx, 'users/userA/avatar/existing.jpg')));
      await assertFails(getMetadata(ref(ctx, 'users/userA/avatar/existing.jpg')));
      await assertFails(
        uploadBytes(ref(ctx, 'users/userA/avatar/new.jpg'), smallBytes(), {
          contentType: 'image/jpeg',
        })
      );
      await assertFails(
        uploadBytes(ref(ctx, 'users/userA/avatar/existing.jpg'), smallBytes('overwrite'), {
          contentType: 'image/jpeg',
        })
      );
      await assertFails(deleteObject(ref(ctx, 'users/userA/avatar/existing.jpg')));

      await assertFails(getBytes(ref(ctx, 'users/userA/documents/itinerary.pdf')));
      await assertFails(
        uploadBytes(ref(ctx, 'users/userA/documents/new.pdf'), smallBytes(), {
          contentType: 'application/pdf',
        })
      );
      await assertFails(
        uploadBytes(ref(ctx, 'users/userA/documents/itinerary.pdf'), smallBytes('overwrite'), {
          contentType: 'application/pdf',
        })
      );
      await assertFails(deleteObject(ref(ctx, 'users/userA/documents/itinerary.pdf')));
    }

    // Active accounts (both explicit claim and legacy token without claim) remain permitted
    const explicitActive = authed('userA', {
      emailVerified: true,
      claims: { accountStatus: 'active', disabled: false },
    });
    const noClaimActive = authed('userA', { emailVerified: true });

    await assertSucceeds(getBytes(ref(explicitActive, 'users/userA/documents/itinerary.pdf')));
    await assertSucceeds(getBytes(ref(noClaimActive, 'users/userA/avatar/existing.jpg')));
  });
});
