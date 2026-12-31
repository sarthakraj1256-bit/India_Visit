import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const readRepoFile = (relPath: string) =>
  fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');

describe('Firebase Rules, Blueprint & Secrets Static Policy Verification', () => {
  const firestoreRules = readRepoFile('firestore.rules');
  const mirroredFirestoreRules = readRepoFile('firebase/firestore.rules');
  const storageRules = readRepoFile('storage.rules');
  const mirroredStorageRules = readRepoFile('firebase/storage.rules');
  const blueprintRaw = readRepoFile('firebase-blueprint.json');
  const mirroredBlueprintRaw = readRepoFile('firebase/firebase-blueprint.json');
  const envExample = readRepoFile('.env.example');

  it('keeps all 3 mirror pairs byte-for-byte identical', () => {
    expect(firestoreRules).toEqual(mirroredFirestoreRules);
    expect(storageRules).toEqual(mirroredStorageRules);
    expect(blueprintRaw).toEqual(mirroredBlueprintRaw);
  });

  it('enforces rules for all 20 required collections plus compatibility collections', () => {
    const requiredCollections = [
      'users',
      'userRoles',
      'travellerProfiles',
      'consentRecords',
      'organisations',
      'organisationMembers',
      'destinations',
      'experiences',
      'providers',
      'providerVerifications',
      'trips',
      'itineraries',
      'bookingRequests',
      'bookingEvents',
      'visaContent',
      'customsContent',
      'supportTickets',
      'notifications',
      'auditLogs',
      'integrationConfigs',
      'bookings',
      'supportPiiGrants',
      'idempotencyKeys',
    ];
    for (const col of requiredCollections) {
      expect(firestoreRules).toMatch(new RegExp(`match\\s+\\/${col}\\/\\{[^}]+\\}\\s*\\{`));
    }
  });

  it('enforces global default-deny catch-all and zero open public wildcards', () => {
    expect(firestoreRules).toMatch(/match\s+\/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
    expect(firestoreRules).not.toMatch(/allow\s+(read|write|create|update|delete)\s*:\s*if\s+true\s*;/);
  });

  it('protects server-managed and immutable ledger collections against client writes', () => {
    expect(firestoreRules).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*?allow create, update, delete:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/idempotencyKeys\/\{keyHash\}[\s\S]*?allow read, write:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/organisationMembers\/\{membershipId\}[\s\S]*?allow write:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/supportPiiGrants\/\{grantId\}[\s\S]*?allow create, update, delete:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/bookingEvents\/\{eventId\}[\s\S]*?allow create, update, delete:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/consentRecords\/\{recordId\}[\s\S]*?allow update, delete:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/providerVerifications\/\{verificationId\}[\s\S]*?allow update, delete:\s*if false;/);
    expect(firestoreRules).toMatch(/match \/userRoles\/\{uid\}[\s\S]*?allow create, update:[\s\S]*?isSuperAdmin\(\)[\s\S]*?allow delete:\s*if false;/);
  });

  it('allows self-deactivation only (active -> deactivated) and prevents self-suspension or reactivation', () => {
    const userBlock = firestoreRules.match(/match \/users\/\{uid\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(userBlock).toContain("existing().status == 'active'");
    expect(userBlock).toContain("incoming().status == 'deactivated'");
    expect(userBlock).toContain("affectedKeys().hasOnly(['status', 'deactivatedAt', 'deactivationReason', 'updatedAt'])");
    expect(userBlock).toContain('incoming().deactivatedAt == request.time');
    expect(userBlock).toContain('allow delete: if false;');
  });

  it('replaces blanket support-agent profile reads with ticket-scoped, time-limited PII authorization', () => {
    const profileBlock = firestoreRules.match(/match \/travellerProfiles\/\{uid\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(profileBlock).not.toContain('isSupportOrAdmin()');
    expect(profileBlock).toContain('request.auth.uid == uid || isAdmin() || hasTicketScopedPiiAccess(uid)');
    expect(profileBlock).toContain('allow list: if isAdmin();');
    expect(firestoreRules).toContain('function hasTicketScopedPiiAccess(targetUid)');
    expect(firestoreRules).toContain('expiresAt > request.time');
    expect(firestoreRules).toContain("assignedAgentUid == request.auth.uid");
    expect(firestoreRules).toContain("!(get(/databases/$(database)/documents/supportTickets/");
  });

  it('validates nested emergencyContact fields strictly on travellerProfiles', () => {
    expect(firestoreRules).toContain('function isValidEmergencyContact(ec)');
    expect(firestoreRules).toContain("ec.keys().hasAll(['name', 'relation', 'phone'])");
    expect(firestoreRules).toContain("ec.keys().hasOnly(['name', 'relation', 'phone'])");
    expect(firestoreRules).toContain('isValidE164Phone(ec.phone)');
    expect(firestoreRules).toContain("(!('emergencyContact' in data) || isValidEmergencyContact(data.emergencyContact))");
  });

  it('enforces self-registration as traveller only, separated userRoles precedence, email verification, and request.time', () => {
    expect(firestoreRules).toContain("data.role == 'traveller'");
    expect(firestoreRules).toContain('exists(userRoleDocPath(request.auth.uid))');
    expect(firestoreRules).toContain('request.auth.token.email_verified == true');
    expect(firestoreRules).toContain('request.time');
    expect(firestoreRules).toContain('function isValidId(id)');
    expect(firestoreRules).toContain('existing().ownerId == request.auth.uid');
  });

  it('enforces strict booking transition policy for both bookingRequests and bookings alias', () => {
    expect(firestoreRules).toContain('function isBookingStatus(status)');
    expect(firestoreRules).toContain('function isValidBookingTransition(fromStatus, toStatus)');
    expect(firestoreRules).toContain("data.status == 'requested'");
    expect(firestoreRules).toContain(
      "get(/databases/$(database)/documents/experiences/$(incoming().experienceId)).data.providerId == incoming().providerId"
    );
    for (const colName of ['bookingRequests', 'bookings']) {
      const bookingBlock = firestoreRules.match(new RegExp(`match \\/${colName}\\/\\{bookingId\\}[\\s\\S]*?\\n    \\}`))?.[0] ?? '';
      expect(bookingBlock).toContain('isBookingStatus(incoming().status)');
      expect(bookingBlock).toContain("!(existing().status in ['declined', 'cancelled', 'completed'])");
      expect(bookingBlock).toContain('isValidBookingTransition(existing().status, incoming().status)');
      expect(bookingBlock).toContain("existing().travellerId == request.auth.uid && incoming().status == 'cancelled'");
      expect(bookingBlock).toContain('isSupportOrAdmin() && isValidBookingTransition(existing().status, incoming().status)');
      expect(bookingBlock).toContain('allow delete: if false;');
    }
  });

  it('enforces strict provider creation/update schemas, organisations pending creation, and providerVerifications link', () => {
    expect(firestoreRules).toContain('function isValidProviderCreate(data)');
    expect(firestoreRules).toContain('function isValidProviderUpdate(data)');
    expect(firestoreRules).toContain("data.verificationStatus == 'pending'");
    expect(firestoreRules).toContain('data.ownerUid == request.auth.uid');
    expect(firestoreRules).toContain('isValidEmail(data.contactEmail)');
    expect(firestoreRules).toContain("data.status == 'pending'");
    expect(firestoreRules).toContain('exists(/databases/$(database)/documents/providers/$(data.providerId))');
    const providerBlock = firestoreRules.match(/match \/providers\/\{providerId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(providerBlock).toContain('isValidProviderCreate(incoming())');
    expect(providerBlock).toContain('isValidProviderUpdate(incoming())');
    expect(providerBlock).toContain('allow delete: if false;');
  });

  it('hardens public guide collections (visaContent, customsContent) with https URL checks and non-secret integrationConfigs', () => {
    expect(firestoreRules).toContain('function isValidPublicGuideContent(data, requiredKey)');
    expect(firestoreRules).toContain('isValidHttpsUrl(data.officialSourceUrl)');
    expect(firestoreRules).toMatch(/match \/visaContent\/\{docId\}[\s\S]*?existing\(\)\.status == 'published'/);
    expect(firestoreRules).toMatch(/match \/customsContent\/\{docId\}[\s\S]*?existing\(\)\.status == 'published'/);
    const intCfgBlock = firestoreRules.match(/match \/integrationConfigs\/\{configId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(intCfgBlock).toContain('allow read: if isAdmin();');
    expect(intCfgBlock).toContain('isSuperAdmin()');
    expect(firestoreRules).toContain("data.keys().hasOnly(['provider', 'enabled', 'mode', 'notes', 'updatedBy', 'updatedAt'])");
    expect(intCfgBlock).toContain('allow delete: if false;');
  });

  it('hardens experiences with strict keys, provider/destination existence, draft creation, and publication control', () => {
    expect(firestoreRules).toContain('function isValidExperience(data)');
    const expBlock = firestoreRules.match(/match \/experiences\/\{experienceId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(expBlock).toContain('isValidExperience(incoming())');
    expect(expBlock).toContain('exists(/databases/$(database)/documents/providers/$(incoming().providerId))');
    expect(expBlock).toContain('exists(/databases/$(database)/documents/destinations/$(incoming().destinationId))');
    expect(expBlock).toContain("incoming().status == 'draft'");
    expect(expBlock).toContain("incoming().status in ['draft', 'pending_review']");
    expect(expBlock).toContain('incoming().providerId == existing().providerId');
    expect(expBlock).toContain('incoming().createdBy == existing().createdBy');
  });

  it('enforces trip date ordering, status transitions, and parent-trip terminal locks on itineraries', () => {
    expect(firestoreRules).toContain('function isValidIsoDate(d)');
    expect(firestoreRules).toContain('data.endDate >= data.startDate');
    expect(firestoreRules).toContain('function isValidTripTransition(fromStatus, toStatus)');
    const tripBlock = firestoreRules.match(/match \/trips\/\{tripId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(tripBlock).toContain("!(existing().status in ['completed', 'cancelled'])");
    expect(tripBlock).toContain('isValidTripTransition(existing().status, incoming().status)');
    expect(tripBlock).toContain('incoming().ownerId == existing().ownerId');

    const itinBlock = firestoreRules.match(/match \/itineraries\/\{itineraryId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    const terminalLocks = itinBlock.match(/!\(get\(\/databases\/\$\(database\)\/documents\/trips\/.*?\)\.data\.status in \['completed', 'cancelled'\]\)/g) ?? [];
    expect(terminalLocks.length).toBeGreaterThanOrEqual(2);
  });

  it('hardens supportTickets creation, owner message-only updates, and agent status transitions', () => {
    expect(firestoreRules).toContain('function isValidTicketCreate(data)');
    expect(firestoreRules).toContain('function isValidTicketMessage(msg, expectedSenderUid)');
    expect(firestoreRules).toContain('function isValidTicketTransition(fromStatus, toStatus)');
    const ticketBlock = firestoreRules.match(/match \/supportTickets\/\{ticketId\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(ticketBlock).toContain("existing().status != 'closed'");
    expect(ticketBlock).toContain("affectedKeys().hasOnly(['messages', 'updatedAt'])");
    expect(ticketBlock).toContain('isValidTicketTransition(existing().status, incoming().status)');
    expect(ticketBlock).toContain("incoming().assignedAgentUid == request.auth.uid");
    expect(ticketBlock).toContain('allow delete: if false;');
  });

  it('enforces Storage default-deny, active-account checks, coupled extension/MIME validation, owner-only reads, locked org KYB files, and blocks SVG/HTML', () => {
    expect(storageRules).toMatch(/match\s+\/\{allPaths=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
    expect(storageRules).toContain('function isActiveAccount()');
    expect(storageRules).toContain("request.auth.token.accountStatus in ['deactivated', 'suspended']");
    expect(storageRules).toContain('request.auth.token.disabled == true');
    expect(storageRules).toContain('function isAllowedAvatarFile(fileName)');
    expect(storageRules).toContain('function isAllowedDocumentFile(fileName)');
    expect(storageRules).toContain("fileName.matches('^[a-zA-Z0-9_\\\\-]{1,80}\\\\.(jpg|jpeg)$') && request.resource.contentType == 'image/jpeg'");
    expect(storageRules).toContain("fileName.matches('^[a-zA-Z0-9_\\\\-]{1,80}\\\\.png$') && request.resource.contentType == 'image/png'");
    expect(storageRules).toContain("fileName.matches('^[a-zA-Z0-9_\\\\-]{1,80}\\\\.webp$') && request.resource.contentType == 'image/webp'");
    expect(storageRules).toContain("fileName.matches('^[a-zA-Z0-9_\\\\-]{1,80}\\\\.pdf$') && request.resource.contentType == 'application/pdf'");
    expect(storageRules).not.toContain('image/svg+xml');
    expect(storageRules).not.toContain('text/html');
    expect(storageRules).toContain('2 * 1024 * 1024');
    expect(storageRules).toContain('10 * 1024 * 1024');
    expect(storageRules).toMatch(/match \/users\/\{uid\}\/avatar\/\{fileName\}[\s\S]*?allow read:\s*if isActiveSignedIn\(\) && request\.auth\.uid == uid;[\s\S]*?isActiveVerified\(\)[\s\S]*?isAllowedAvatarFile\(fileName\)/);
    expect(storageRules).toMatch(/match \/users\/\{uid\}\/documents\/\{fileName\}[\s\S]*?allow read:\s*if isActiveSignedIn\(\) && request\.auth\.uid == uid;[\s\S]*?isActiveVerified\(\)[\s\S]*?isAllowedDocumentFile\(fileName\)/);
    expect(storageRules).toMatch(/match \/organisations\/\{orgId\}\/verification\/\{fileName\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
    expect(storageRules).toMatch(/match \/public\/destinations\/\{destinationId\}\/\{fileName\}[\s\S]*?allow write:\s*if false;/);
  });

  it('ships valid JSON blueprint defining all 31 collections and placeholder-only .env.example', () => {
    const bp = JSON.parse(blueprintRaw) as {
      entities?: Record<string, unknown>;
      firestore?: Record<string, unknown>;
    };
    expect(Object.keys(bp.entities ?? {}).length).toBe(31);
    expect(Object.keys(bp.firestore ?? {}).length).toBe(31);
    expect(bp.entities).toHaveProperty('TripPlan');
    expect(bp.entities).toHaveProperty('SharedItinerary');
    expect(bp.entities).toHaveProperty('TravellerPreparationProfile');
    expect(bp.entities).toHaveProperty('InformationArticle');
    expect(bp.entities).toHaveProperty('OfficialSource');
    expect(bp.entities).toHaveProperty('InformationReview');
    expect(bp.entities).toHaveProperty('InformationVersion');
    expect(bp.entities).toHaveProperty('InformationAuditLog');
    expect(bp.entities).toHaveProperty('ContentCategory');
    expect(bp.entities).toHaveProperty('InformationMaintenanceTask');
    expect(bp.entities).toHaveProperty('InformationLinkCheck');
    for (const col of [
      'informationArticles',
      'officialSources',
      'informationReviews',
      'informationVersions',
      'informationAuditLogs',
      'contentCategories',
    ]) {
      expect(firestoreRules).toMatch(new RegExp(`match\\s+\\/${col}\\/\\{[^}]+\\}\\s*\\{`));
    }
    expect(envExample).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
    expect(envExample).not.toContain('BEGIN PRIVATE KEY');
    expect(envExample).toContain('GEMINI_API_KEY=');
    expect(envExample).toContain('ALLOWED_ORIGINS=');
    expect(envExample).toContain('FIREBASE_PROJECT_ID=');
  });
});
