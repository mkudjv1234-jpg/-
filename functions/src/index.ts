import crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';

/**
 * ALSHUKRI PLUS — Firebase Cloud Functions v2 Blueprint
 *
 * NOTE: Deploying Cloud Functions requires upgrading the Firebase project to the Blaze plan
 * and configuring real SMS/WhatsApp provider secrets (e.g., Twilio or Meta WhatsApp Cloud API).
 * This file does NOT send real SMS/WhatsApp messages until those secrets are set.
 */
if (!admin.apps.length) {
  admin.initializeApp();
}

const SUPER_ADMIN_EMAILS = ['mndhrmhmd696@gmail.com'];

function assertSuperAdmin(request: { auth?: { token?: { email?: string; email_verified?: boolean } } }) {
  const email = request.auth?.token?.email?.toLowerCase();
  if (!request.auth || !request.auth.token?.email_verified || !email || !SUPER_ADMIN_EMAILS.includes(email)) {
    throw new HttpsError('permission-denied', 'Super Admin access required.');
  }
}

export const generateVerificationCode = onCall(async (request) => {
  assertSuperAdmin(request);
  const requestId = String(request.data?.requestId || '');
  const phone = String(request.data?.phone || '');
  if (!requestId || !/^\+[1-9][0-9]{6,15}$/.test(phone)) {
    throw new HttpsError('invalid-argument', 'Valid requestId and E.164 phone number required.');
  }

  const code = String(crypto.randomInt(100000, 999999));
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(code, salt, 32).toString('hex');
  const expiresAtMs = Date.now() + 15 * 60 * 1000;

  await admin.firestore().doc(`verificationCodes/${requestId}`).set({
    requestId,
    phone,
    codeHash: `${salt}:${hash}`,
    expiresAtMs,
    used: false,
    attempts: 0,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Returned once so the Super Admin can send it manually via WhatsApp or SMS.
  return { code, expiresAtMs, channelMode: 'manual' };
});

export const verifyRegistrationCode = onCall(async (request) => {
  const phone = String(request.data?.phone || '');
  const code = String(request.data?.code || '').trim();
  const requestId = String(request.data?.requestId || '');

  if (!requestId || !/^\d{6}$/.test(code) || !/^\+[1-9][0-9]{6,15}$/.test(phone)) {
    throw new HttpsError('invalid-argument', 'Invalid phone, requestId, or 6-digit code.');
  }

  const ref = admin.firestore().doc(`verificationCodes/${requestId}`);
  const snap = await ref.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Verification code not found.');
  }

  const data = snap.data()!;
  if (data.used || data.phone !== phone) {
    throw new HttpsError('failed-precondition', 'Verification code is invalid or already used.');
  }
  if (Number(data.attempts || 0) >= 5) {
    throw new HttpsError('resource-exhausted', 'Too many failed attempts.');
  }
  if (Date.now() > Number(data.expiresAtMs)) {
    throw new HttpsError('deadline-exceeded', 'Verification code expired.');
  }

  const [salt, expectedHex] = String(data.codeHash).split(':');
  const actualBuf = crypto.scryptSync(code, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const valid = actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);

  if (!valid) {
    await ref.update({ attempts: admin.firestore.FieldValue.increment(1) });
    throw new HttpsError('permission-denied', 'Incorrect verification code.');
  }

  await ref.update({ used: true });
  return { verified: true };
});

export const cleanupExpiredStatuses = onSchedule('every 60 minutes', async () => {
  const now = Date.now();
  const expired = await admin
    .firestore()
    .collection('statuses')
    .where('expiresAtMs', '<=', now)
    .limit(100)
    .get();

  const batch = admin.firestore().batch();
  expired.docs.forEach((doc) => batch.delete(doc.ref));
  await batch.commit();
});
