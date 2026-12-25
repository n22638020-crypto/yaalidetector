import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.resolve(__dirname, '../../firebase-applet-config.json');

function loadFirebaseProjectId() {
  const fromEnv = (process.env.FIREBASE_PROJECT_ID || '').trim();
  if (fromEnv) return fromEnv;

  try {
    if (!fs.existsSync(CONFIG_PATH)) return '';
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const projectId = typeof parsed?.projectId === 'string' ? parsed.projectId.trim() : '';
    if (!projectId || projectId === 'remixed-project-id') return '';
    return projectId;
  } catch {
    return '';
  }
}

let cachedAuth = null;

function getFirebaseAdminAuth() {
  if (cachedAuth) return cachedAuth;
  const projectId = loadFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing.');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  cachedAuth = getAuth(app);
  return cachedAuth;
}

/**
 * Verifies a Firebase ID token signature, issuer, audience, and expiration.
 * Uses verifyIdToken(token) only (no IAM permissions or revocation lookup required).
 */
export async function verifyFirebaseIdToken(idToken) {
  if (typeof idToken !== 'string' || idToken.trim().length < 20) {
    throw new Error('Missing or malformed Firebase ID token.');
  }
  const adminAuth = getFirebaseAdminAuth();
  return adminAuth.verifyIdToken(idToken.trim());
}
