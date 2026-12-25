import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { getUserInitials } from '../utils/truthlens';
import type { Investigation, UserProfile } from '../types';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing. Please try again.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled. Please click Continue with Google again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized for Google Sign-In in Firebase Authentication settings.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google Sign-In. Check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in the Firebase console for this project.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Google sign-in failed. Please try again.';
  }
}

export async function signInWithGooglePopup(): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const credential = await signInWithPopup(auth, googleProvider);
  const idToken = await credential.user.getIdToken();
  return { user: credential.user, idToken };
}

export async function getCurrentFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  const current = auth.currentUser;
  if (!current) return null;
  return current.getIdToken(forceRefresh);
}

export async function signOutFirebase(): Promise<void> {
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export function onFirebaseAuthChange(
  callback: (user: FirebaseUser | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const text = typeof value === 'string' ? value.trim() : fallback;
  return text.length > maxLen ? text.slice(0, maxLen) : text;
}

function sanitizeOptionalRemoteUrl(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.length <= maxLen ? trimmed : trimmed.slice(0, maxLen);
}

export async function loadUserProfileDoc(
  uid: string
): Promise<Partial<UserProfile> | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      fullName: typeof data.fullName === 'string' ? data.fullName : undefined,
      email: typeof data.email === 'string' ? data.email : undefined,
      initials: typeof data.initials === 'string' ? data.initials : undefined,
      plan:
        data.plan === 'Free Plan' ||
        data.plan === 'Pro Analyst' ||
        data.plan === 'Enterprise Team'
          ? data.plan
          : 'Free Plan',
      timezone: typeof data.timezone === 'string' ? data.timezone : undefined,
      language: typeof data.language === 'string' ? data.language : undefined,
      deepScanDefault:
        typeof data.deepScanDefault === 'boolean' ? data.deepScanDefault : undefined,
      notificationsEnabled:
        typeof data.notificationsEnabled === 'boolean'
          ? data.notificationsEnabled
          : undefined,
      photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function upsertUserProfileDoc(
  uid: string,
  profile: UserProfile
): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified || !current.email) {
    return;
  }

  const ref = doc(db, 'users', uid);
  const path = `users/${uid}`;
  const fullName = clampString(profile.fullName, 180, current.displayName || 'Yaali User');
  const initials = clampString(profile.initials || getUserInitials(fullName), 6, 'YD');
  const timezone = clampString(profile.timezone, 100, 'America/Los_Angeles (PST)');
  const language = clampString(profile.language, 60, 'English (US)');
  const safePhoto = sanitizeOptionalRemoteUrl(profile.photoUrl || current.photoURL, 1024);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      const payload: Record<string, unknown> = {
        ownerId: uid,
        email: clampString(current.email, 255),
        fullName,
        initials,
        plan: 'Free Plan',
        timezone,
        language,
        deepScanDefault: Boolean(profile.deepScanDefault),
        notificationsEnabled: Boolean(profile.notificationsEnabled),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (safePhoto) {
        payload.photoUrl = safePhoto;
      }
      await setDoc(ref, payload);
    } else {
      const patch: Record<string, unknown> = {
        fullName,
        initials,
        timezone,
        language,
        deepScanDefault: Boolean(profile.deepScanDefault),
        notificationsEnabled: Boolean(profile.notificationsEnabled),
        updatedAt: serverTimestamp(),
      };
      if (safePhoto) {
        patch.photoUrl = safePhoto;
      }
      await updateDoc(ref, patch);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveReportSummaryToFirestore(
  uid: string,
  report: Investigation
): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified) return;
  if (!report.id || !/^[a-zA-Z0-9_-]{1,128}$/.test(report.id)) return;

  const path = `users/${uid}/reports/${report.id}`;
  const findings = Array.isArray(report.findings)
    ? report.findings
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .slice(0, 20)
        .map((item) => clampString(item, 500))
    : [];

  const payload: Record<string, unknown> = {
    ownerId: uid,
    title: clampString(report.title, 255, 'Verification Report'),
    subtitle: clampString(report.subtitle, 400, ''),
    mediaType:
      report.mediaType === 'Video' ||
      report.mediaType === 'Image' ||
      report.mediaType === 'Text' ||
      report.mediaType === 'Audio'
        ? report.mediaType
        : 'Video',
    result: report.result,
    confidence: Math.max(0, Math.min(100, Math.round(Number(report.confidence) || 0))),
    saved: Boolean(report.saved),
    summary: clampString(report.summary, 2000, ''),
    findings,
    dateLabel: clampString(report.dateLabel, 40, ''),
    timeLabel: clampString(report.timeLabel, 40, ''),
    createdAtMs: Number(report.createdAt) > 0 ? Number(report.createdAt) : Date.now(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const sourceUrl = sanitizeOptionalRemoteUrl(report.sourceUrl, 2048);
  if (sourceUrl) payload.sourceUrl = sourceUrl;

  const fileName = clampString(report.fileName, 255);
  if (fileName) payload.fileName = fileName;

  const thumbnailUrl = sanitizeOptionalRemoteUrl(report.thumbnailUrl, 2048);
  if (thumbnailUrl) payload.thumbnailUrl = thumbnailUrl;

  const uncertaintyNotes = clampString(report.uncertaintyNotes, 1000);
  if (uncertaintyNotes) payload.uncertaintyNotes = uncertaintyNotes;

  try {
    await setDoc(doc(db, 'users', uid, 'reports', report.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listReportSummariesFromFirestore(
  uid: string
): Promise<Investigation[]> {
  const path = `users/${uid}/reports`;
  try {
    const q = query(
      collection(db, 'users', uid, 'reports'),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs
      .map((docSnap) => {
        const data = docSnap.data();
        return {
          id: docSnap.id,
          title: typeof data.title === 'string' ? data.title : 'Verification Report',
          subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
          mediaType: data.mediaType || 'Video',
          result: data.result || 'UNCERTAIN',
          confidence: typeof data.confidence === 'number' ? data.confidence : 0,
          saved: Boolean(data.saved),
          summary: typeof data.summary === 'string' ? data.summary : '',
          findings: Array.isArray(data.findings) ? data.findings : [],
          signals: [],
          sources: [],
          sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : undefined,
          fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
          thumbnailUrl:
            typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
          uncertaintyNotes:
            typeof data.uncertaintyNotes === 'string' ? data.uncertaintyNotes : undefined,
          dateLabel: typeof data.dateLabel === 'string' ? data.dateLabel : '',
          timeLabel: typeof data.timeLabel === 'string' ? data.timeLabel : '',
          createdAt: typeof data.createdAtMs === 'number' ? data.createdAtMs : Date.now(),
        } as Investigation;
      })
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleSavedReportInFirestore(
  uid: string,
  reportId: string,
  saved: boolean
): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified) return;
  if (!reportId || !/^[a-zA-Z0-9_-]{1,128}$/.test(reportId)) return;

  const path = `users/${uid}/reports/${reportId}`;
  try {
    const ref = doc(db, 'users', uid, 'reports', reportId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await updateDoc(ref, {
      saved: Boolean(saved),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReportFromFirestore(
  uid: string,
  reportId: string
): Promise<void> {
  const current = auth.currentUser;
  if (!current || current.uid !== uid || !current.emailVerified) return;
  if (!reportId || !/^[a-zA-Z0-9_-]{1,128}$/.test(reportId)) return;

  const path = `users/${uid}/reports/${reportId}`;
  try {
    const ref = doc(db, 'users', uid, 'reports', reportId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
