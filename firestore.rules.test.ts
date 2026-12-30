import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Security Rules Reference Test Suite (Dirty Dozen Invariants)
 * Run with Firebase Emulator Suite:
 *   firebase emulators:exec "npx vitest run firestore.rules.test.ts"
 */
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Shadow field on registration request', path: 'registrationRequests/req_1', expect: 'PERMISSION_DENIED' },
  { id: 2, name: 'Unverified admin email spoof', path: 'admins/spoof_uid', expect: 'PERMISSION_DENIED' },
  { id: 3, name: 'Non-owner read of PII private info', path: 'users/alice/private/info', expect: 'PERMISSION_DENIED' },
  { id: 4, name: 'Non-admin list of verification codes', path: 'verificationCodes', expect: 'PERMISSION_DENIED' },
  { id: 5, name: 'Oversized document ID poisoning', path: `users/${'a'.repeat(200)}`, expect: 'PERMISSION_DENIED' },
  { id: 6, name: 'Self-elevating user status from banned to active', path: 'users/banned_uid', expect: 'PERMISSION_DENIED' },
  { id: 7, name: 'Non-member reading private conversation messages', path: 'conversations/conv_1/messages/m_1', expect: 'PERMISSION_DENIED' },
  { id: 8, name: 'User creating message with spoofed senderId', path: 'conversations/conv_1/messages/m_2', expect: 'PERMISSION_DENIED' },
  { id: 9, name: 'Normal user modifying appConfig/main', path: 'appConfig/main', expect: 'PERMISSION_DENIED' },
  { id: 10, name: 'Blanket list of registrationRequests by non-admin', path: 'registrationRequests', expect: 'PERMISSION_DENIED' },
  { id: 11, name: 'Report created with pre-resolved status', path: 'reports/rep_1', expect: 'PERMISSION_DENIED' },
  { id: 12, name: 'Deleting another user status item', path: 'statuses/st_1', expect: 'PERMISSION_DENIED' },
] as const;

export function verifyRulesFileContainsGuards(): boolean {
  const rules = readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const required = [
    "rules_version = '2';",
    'allow read, write: if false;',
    'request.auth.token.email_verified == true',
    'isValidId(',
    'affectedKeys().hasOnly(',
    'request.time',
    'match /verificationCodes/{requestId}',
    'match /private/info',
  ];
  return required.every((needle) => rules.includes(needle));
}
