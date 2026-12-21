import { deleteApp, getApp, getApps, initializeApp } from 'firebase/app';
import {
  ConfirmationResult,
  GoogleAuthProvider,
  RecaptchaVerifier,
  User,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  inMemoryPersistence,
  initializeAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  CATEGORIES,
  DEFAULT_BANNERS,
  DEFAULT_PROMO_CODES,
  DEFAULT_SITE_SETTINGS,
  PRODUCTS,
} from '../data/catalog';
import { calculateGiftCardDiscount } from './giftCard';
import { calculateCartBulkDiscount, getZoneDeliveryQuote } from './makerTools';
import {
  isSafeHttpUrl,
  resolveCanonicalCartItemPrice,
  sanitizeSafeImageUrl,
  sanitizeSafeRelativeOrHttpHref,
} from './security';
import {
  AdminInvite,
  AdminUser,
  BannerItem,
  CartItem,
  CategoryItem,
  CustomerRewardBalance,
  FabQuoteRequest,
  FabQuoteStatus,
  FabQuoteType,
  GiftCardReward,
  OrderLineItem,
  OrderTrackingInfo,
  PriceAlert,
  Product,
  ProductReview,
  PromoCode,
  RestockAlert,
  RewardTransaction,
  SiteImagesConfig,
  SpinOutcome,
  SpinState,
  SpinVoucher,
  StoredOrder,
  UserProfile,
  VisitorLog,
} from '../types/store';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
function createFirestoreClient() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}
export const db = createFirestoreClient();
export const auth = getAuth(app);
auth.useDeviceLanguage();
setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.warn('Auth local persistence setup fallback:', err);
});
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'alfahmidrafi03@gmail.com';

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

export class OrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderValidationError';
  }
}

export function extractReadableOrderError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
      return parsed.error.trim();
    }
  } catch {
    // plain string error
  }
  return raw.trim();
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (error instanceof OrderValidationError) {
    throw error;
  }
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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function isPrimaryAdminUser(user: User | null): boolean {
  if (!user) return false;
  return Boolean(user.emailVerified && user.email?.toLowerCase() === ADMIN_EMAIL);
}

export function isVerifiedAdminUser(user: User | null): boolean {
  return isPrimaryAdminUser(user);
}

export async function getAdminInviteId(email: string): Promise<string> {
  return sha256HexLower(email.trim().toLowerCase());
}

export async function claimDelegatedAdminInvite(user: User | null): Promise<boolean> {
  if (!user?.uid || !user.email || !user.emailVerified || isPrimaryAdminUser(user)) return false;
  if (auth.currentUser?.uid !== user.uid) return false;

  const cleanEmail = user.email.trim().toLowerCase();
  const safeUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!cleanEmail || !safeUid) return false;

  try {
    const adminRef = doc(db, 'admins', safeUid);
    const adminSnap = await getDoc(adminRef);
    if (adminSnap.exists()) {
      return (adminSnap.data() as AdminUser).active === true;
    }

    const inviteId = await getAdminInviteId(cleanEmail);
    const inviteRef = doc(db, 'admin_invites', inviteId);
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) return false;

    const invite = inviteSnap.data() as AdminInvite;
    if (!invite.active || invite.email.toLowerCase() !== cleanEmail) return false;

    await setDoc(
      adminRef,
      stripUndefined({
        uid: safeUid,
        email: cleanEmail,
        displayName:
          truncateStr(invite.displayName, 120) ||
          truncateStr(user.displayName || undefined, 120),
        role: 'admin',
        active: true,
        addedBy: invite.addedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    await updateDoc(inviteRef, {
      claimedUid: safeUid,
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    return true;
  } catch (error) {
    console.warn('Admin invite claim check warning:', error);
    return false;
  }
}

export function subscribeMyAdminRecord(
  user: User | null,
  onData: (record: AdminUser | null) => void
): () => void {
  if (!user?.uid || !user.email || !user.emailVerified) {
    onData(null);
    return () => {};
  }
  if (isPrimaryAdminUser(user)) {
    onData(null);
    return () => {};
  }
  const safeUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  claimDelegatedAdminInvite(user).catch(() => {});
  return onSnapshot(
    doc(db, 'admins', safeUid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as AdminUser);
    },
    (error) => {
      console.warn('Delegated admin check warning:', error);
      onData(null);
    }
  );
}

export function subscribeAdmins(
  onData: (admins: AdminUser[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'admins';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as AdminUser);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAdminInvites(
  onData: (invites: AdminInvite[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'admin_invites';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as AdminInvite);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createDelegatedAdminAccess(params: {
  email: string;
  password: string;
  displayName?: string;
}): Promise<{
  uid?: string;
  inviteId: string;
  email: string;
  existingAccountReused: boolean;
  passwordReady: boolean;
  resetEmailSent: boolean;
}> {
  const currentOwner = auth.currentUser;
  if (!isPrimaryAdminUser(currentOwner) || !currentOwner?.email) {
    throw new Error('Only the verified primary store owner can grant admin access.');
  }

  const cleanEmail = params.email.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (cleanEmail === ADMIN_EMAIL) {
    throw new Error('The primary owner email already holds full admin access.');
  }
  if (!params.password || params.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const cleanName = truncateStr(params.displayName?.trim(), 120);
  const ownerEmail = currentOwner.email.toLowerCase();
  const inviteId = await getAdminInviteId(cleanEmail);
  let targetUid = '';
  let existingAccountReused = false;
  let passwordReady = false;
  let resetEmailSent = false;

  const secondaryAppName = `admin-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secondaryApp = initializeApp(firebaseConfig, secondaryAppName);
  const secondaryAuth = initializeAuth(secondaryApp, {
    persistence: inMemoryPersistence,
  });

  try {
    try {
      const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
      targetUid = cred.user.uid;
      passwordReady = true;
      if (cleanName) {
        await updateProfile(cred.user, { displayName: cleanName }).catch(() => {});
      }
      await sendEmailVerification(cred.user).catch(() => {});
    } catch (authErr) {
      const errCode =
        typeof authErr === 'object' && authErr !== null && 'code' in authErr
          ? String((authErr as { code?: unknown }).code || '')
          : '';
      if (errCode !== 'auth/email-already-in-use') {
        throw authErr;
      }

      existingAccountReused = true;
      try {
        const existingCred = await signInWithEmailAndPassword(
          secondaryAuth,
          cleanEmail,
          params.password
        );
        targetUid = existingCred.user.uid;
        passwordReady = true;
      } catch {
        passwordReady = false;
        // Account already exists (e.g. Google login or older different password):
        // resolve UID from /admins or /users if present; otherwise admin_invites auto-claims on sign-in.
        const existingAdminsSnap = await getDocs(
          query(collection(db, 'admins'), where('email', '==', cleanEmail))
        ).catch(() => null);
        if (existingAdminsSnap && !existingAdminsSnap.empty) {
          targetUid = existingAdminsSnap.docs[0].id;
        } else {
          const directSnap = await getDocs(
            query(collection(db, 'users'), where('email', '==', cleanEmail))
          ).catch(() => null);
          if (directSnap && !directSnap.empty) {
            targetUid = directSnap.docs[0].id;
          } else {
            const allUsersSnap = await getDocs(collection(db, 'users')).catch(() => null);
            const matchedDoc = allUsersSnap?.docs.find((d) => {
              const data = d.data() as UserProfile;
              return data.email?.trim().toLowerCase() === cleanEmail;
            });
            if (matchedDoc) {
              targetUid = matchedDoc.id;
            }
          }
        }
      }
    }
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }

  const safeUid = targetUid
    ? targetUid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128)
    : undefined;

  if (existingAccountReused && !passwordReady) {
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      resetEmailSent = true;
    } catch (resetErr) {
      console.warn('Automatic set-password email warning:', resetErr);
    }
  }

  try {
    const inviteRef = doc(db, 'admin_invites', inviteId);
    const existingInviteSnap = await getDoc(inviteRef);
    if (existingInviteSnap.exists()) {
      await updateDoc(
        inviteRef,
        stripUndefined({
          displayName: cleanName || (existingInviteSnap.data() as AdminInvite).displayName,
          active: true,
          claimedUid: safeUid || (existingInviteSnap.data() as AdminInvite).claimedUid,
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(
        inviteRef,
        stripUndefined({
          id: inviteId,
          email: cleanEmail,
          displayName: cleanName,
          active: true,
          addedBy: ownerEmail,
          claimedUid: safeUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    if (safeUid) {
      const ref = doc(db, 'admins', safeUid);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        await updateDoc(
          ref,
          stripUndefined({
            displayName: cleanName || (existingSnap.data() as AdminUser).displayName,
            active: true,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        await setDoc(
          ref,
          stripUndefined({
            uid: safeUid,
            email: cleanEmail,
            displayName: cleanName,
            role: 'admin',
            active: true,
            addedBy: ownerEmail,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    return {
      uid: safeUid,
      inviteId,
      email: cleanEmail,
      existingAccountReused,
      passwordReady,
      resetEmailSent,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, safeUid ? `admins/${safeUid}` : `admin_invites/${inviteId}`);
  }
}

export async function setDelegatedAdminActive(
  uid: string,
  active: boolean,
  email?: string
): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await updateDoc(doc(db, 'admins', uid), {
      active,
      updatedAt: serverTimestamp(),
    });
    if (email) {
      const inviteId = await getAdminInviteId(email);
      const inviteRef = doc(db, 'admin_invites', inviteId);
      const inviteSnap = await getDoc(inviteRef);
      if (inviteSnap.exists()) {
        await updateDoc(inviteRef, {
          active,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setAdminInviteActive(inviteId: string, active: boolean): Promise<void> {
  const path = `admin_invites/${inviteId}`;
  try {
    await updateDoc(doc(db, 'admin_invites', inviteId), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeDelegatedAdmin(uid: string, email?: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
    if (email) {
      const inviteId = await getAdminInviteId(email);
      await deleteDoc(doc(db, 'admin_invites', inviteId)).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeAdminInvite(inviteId: string): Promise<void> {
  const path = `admin_invites/${inviteId}`;
  try {
    await deleteDoc(doc(db, 'admin_invites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function normalizeBdPhoneToE164(rawPhone: string): string {
  const cleaned = rawPhone.replace(/[\s\-()]/g, '').trim();
  const extraZeroBd = cleaned.match(/^\+?8800(1\d{9})$/);
  if (extraZeroBd) {
    return `+880${extraZeroBd[1]}`;
  }
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^01\d{9}$/.test(cleaned)) {
    return `+88${cleaned}`;
  }
  if (/^8801\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^1\d{9}$/.test(cleaned)) {
    return `+880${cleaned}`;
  }
  throw new Error(
    'Enter a valid Bangladesh mobile number (e.g. 017XXXXXXXX or +88017XXXXXXXX).'
  );
}

export function formatPhoneForCheckoutInput(phone?: string | null): string {
  if (!phone) return '';
  const cleaned = phone.replace(/[\s\-()]/g, '').trim();
  if (/^\+8801\d{9}$/.test(cleaned)) {
    return cleaned.slice(3);
  }
  if (/^8801\d{9}$/.test(cleaned)) {
    return cleaned.slice(2);
  }
  return cleaned;
}

export async function syncUserProfile(
  user: User,
  displayNameOverride?: string
): Promise<void> {
  const safeUid = user.uid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!safeUid || auth.currentUser?.uid !== user.uid) return;
  const path = `users/${safeUid}`;
  try {
    const ref = doc(db, 'users', safeUid);
    const snap = await getDoc(ref);
    const resolvedName = truncateStr(
      displayNameOverride?.trim() || user.displayName || undefined,
      120
    );
    const resolvedEmail = truncateStr(user.email || undefined, 120);
    const resolvedPhone = truncateStr(user.phoneNumber || undefined, 32);
    const providerId = truncateStr(user.providerData?.[0]?.providerId || 'firebase', 40);

    if (snap.exists()) {
      await updateDoc(
        ref,
        stripUndefined({
          displayName: resolvedName,
          email: resolvedEmail,
          phoneNumber: resolvedPhone,
          providerId,
          emailVerified: Boolean(user.emailVerified || user.phoneNumber),
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    } else {
      await setDoc(
        ref,
        stripUndefined({
          uid: safeUid,
          displayName: resolvedName,
          email: resolvedEmail,
          phoneNumber: resolvedPhone,
          providerId,
          emailVerified: Boolean(user.emailVerified || user.phoneNumber),
          createdAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
    await claimDelegatedAdminInvite(user).catch(() => {});
  } catch (error) {
    console.warn(`User profile sync warning (${path}):`, error);
  }
}

export async function signInAdminWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  await syncUserProfile(result.user);
  return result.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  await syncUserProfile(result.user);
  return result.user;
}

export async function signUpWithEmail(
  fullName: string,
  email: string,
  password: string
): Promise<User> {
  const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (fullName.trim()) {
    await updateProfile(result.user, { displayName: fullName.trim() });
  }
  await syncUserProfile(result.user, fullName.trim() || undefined);
  try {
    await sendEmailVerification(result.user);
  } catch (err) {
    console.warn('Email verification could not be sent immediately:', err);
  }
  return result.user;
}

export function createPhoneRecaptchaVerifier(
  containerId: string,
  onExpired?: () => void
): RecaptchaVerifier {
  const host = document.getElementById(containerId);
  if (!host) {
    throw new Error('reCAPTCHA container is not ready. Please close and reopen Sign In.');
  }
  host.replaceChildren();
  const slot = document.createElement('div');
  slot.id = `${containerId}-slot-${Date.now()}`;
  host.appendChild(slot);

  return new RecaptchaVerifier(auth, slot, {
    size: 'invisible',
    'expired-callback': () => {
      onExpired?.();
    },
  });
}

export async function sendPhoneOtpCode(
  rawPhone: string,
  verifier: RecaptchaVerifier
): Promise<{ confirmationResult: ConfirmationResult; formattedPhone: string }> {
  const e164Phone = normalizeBdPhoneToE164(rawPhone);
  await verifier.render();
  const confirmationResult = await signInWithPhoneNumber(auth, e164Phone, verifier);
  return { confirmationResult, formattedPhone: e164Phone };
}

export async function confirmPhoneOtpCode(
  confirmationResult: ConfirmationResult,
  otpCode: string,
  fullName?: string
): Promise<User> {
  const cleanCode = otpCode.replace(/\D/g, '').trim();
  if (cleanCode.length < 6) {
    throw new Error('Enter the 6-digit OTP verification code sent to your mobile.');
  }
  const result = await confirmationResult.confirm(cleanCode);
  const trimmedName = fullName?.trim();
  if (trimmedName && !result.user.displayName) {
    await updateProfile(result.user, { displayName: trimmedName });
  }
  await syncUserProfile(result.user, trimmedName || undefined);
  return result.user;
}

export async function updateUserDisplayName(fullName: string): Promise<void> {
  if (!auth.currentUser) return;
  const trimmed = fullName.trim();
  if (!trimmed) return;
  await updateProfile(auth.currentUser, { displayName: trimmed });
  await syncUserProfile(auth.currentUser, trimmed);
}

export async function resendVerificationEmail(): Promise<void> {
  if (auth.currentUser && !auth.currentUser.emailVerified) {
    await sendEmailVerification(auth.currentUser);
  }
}

export async function resetUserPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function isPermanentFirestoreError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  return (
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    code === 'failed-precondition' ||
    code === 'invalid-argument'
  );
}

export function subscribeResilient(
  start: (onError: (err: unknown) => void, onHealthy: () => void) => () => void,
  onFatalError?: (err: unknown) => void
): () => void {
  let disposed = false;
  let activeUnsub: (() => void) | null = null;
  let retryTimer: number | null = null;
  let attempt = 0;
  let needsResubscribe = false;

  const clearRetryTimer = () => {
    if (retryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const cleanupCurrent = () => {
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {
        // Ignore teardown errors
      }
      activeUnsub = null;
    }
  };

  const attach = () => {
    if (disposed) return;
    clearRetryTimer();
    cleanupCurrent();
    needsResubscribe = false;

    activeUnsub = start(
      (err) => {
        if (disposed) return;
        if (isPermanentFirestoreError(err)) {
          onFatalError?.(err);
          return;
        }
        needsResubscribe = true;
        cleanupCurrent();
        if (typeof window === 'undefined') return;
        const delayMs = Math.min(30_000, 2_000 * Math.pow(2, attempt));
        attempt = Math.min(attempt + 1, 4);
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          attach();
        }, delayMs);
      },
      () => {
        attempt = 0;
        needsResubscribe = false;
      }
    );
  };

  const handleWake = () => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (needsResubscribe) {
      attempt = 0;
      attach();
    }
  };

  attach();

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleWake);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleWake);
  }

  return () => {
    disposed = true;
    clearRetryTimer();
    cleanupCurrent();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleWake);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleWake);
    }
  };
}

export function subscribeProducts(
  onData: (products: Product[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'products';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      if (snapshot.empty) {
        onData([]);
        return;
      }
      const list = snapshot.docs.map((d) => d.data() as Product);
      list.sort((a, b) => {
        const ao = typeof a.displayOrder === 'number' ? a.displayOrder : Number.MAX_SAFE_INTEGER;
        const bo = typeof b.displayOrder === 'number' ? b.displayOrder : Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
        return 0;
      });
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeBanners(
  onData: (banners: BannerItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'banners';
  const q = query(collection(db, path), orderBy('order', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData([]);
        return;
      }
      const list = snapshot.docs.map((d) => d.data() as BannerItem);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeCategories(
  onData: (categories: CategoryItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'categories';
  const q = query(collection(db, path), orderBy('order', 'asc'));
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData([]);
        return;
      }
      const list = snapshot.docs.map((d) => d.data() as CategoryItem);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeSiteSettings(
  onData: (settings: SiteImagesConfig | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'site_settings/branding';
  return onSnapshot(
    doc(db, 'site_settings', 'branding'),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as SiteImagesConfig);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeOrders(
  onData: (orders: StoredOrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'orders';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as StoredOrder);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function getTimestampMillis(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  if ('toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if ('seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export function subscribeUserOrders(
  userId: string,
  onData: (orders: StoredOrder[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'orders';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as StoredOrder);
      list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function normalizePromoCodeString(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

export function canonicalizeEmailForPromo(rawEmail: string): string {
  const trimmed = rawEmail.trim().toLowerCase();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return trimmed;
  let local = trimmed.slice(0, atIdx);
  let domain = trimmed.slice(atIdx + 1);
  if (domain === 'googlemail.com') {
    domain = 'gmail.com';
  }
  if (domain === 'gmail.com') {
    const plusIdx = local.indexOf('+');
    if (plusIdx !== -1) {
      local = local.slice(0, plusIdx);
    }
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

async function sha256HexLower(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getEmailRedemptionDocId(code: string, rawEmail: string): Promise<string> {
  const cleanCode = normalizePromoCodeString(code);
  const canonical = canonicalizeEmailForPromo(rawEmail);
  const digest = await sha256HexLower(canonical);
  return `${cleanCode}__e__${digest}`;
}

export function subscribePromoCodes(
  onData: (promos: PromoCode[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'promo_codes';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      if (snapshot.empty) {
        onData([]);
        return;
      }
      const list = snapshot.docs.map((d) => d.data() as PromoCode);
      list.sort((a, b) => Number(b.active) - Number(a.active) || a.code.localeCompare(b.code));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

async function ensureCollectionSeededIfEmpty(
  target: 'categories' | 'products' | 'banners' | 'promo_codes'
): Promise<void> {
  const existing = await getDocs(query(collection(db, target), limit(1)));
  if (!existing.empty) return;

  const batch = writeBatch(db);
  if (target === 'categories') {
    for (const category of CATEGORIES) {
      batch.set(
        doc(db, 'categories', category.id),
        stripUndefined({
          ...category,
          order: category.order ?? 1,
          active: category.active ?? true,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } else if (target === 'products') {
    for (const product of PRODUCTS) {
      batch.set(
        doc(db, 'products', product.id),
        stripUndefined({
          ...product,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } else if (target === 'banners') {
    for (const banner of DEFAULT_BANNERS) {
      batch.set(
        doc(db, 'banners', banner.id),
        stripUndefined({
          ...banner,
          updatedAt: serverTimestamp(),
        })
      );
    }
  } else if (target === 'promo_codes') {
    for (const promo of DEFAULT_PROMO_CODES) {
      batch.set(
        doc(db, 'promo_codes', promo.id),
        stripUndefined({
          ...promo,
          updatedAt: serverTimestamp(),
        })
      );
    }
  }
  await batch.commit();
}

export async function savePromoCode(promo: PromoCode): Promise<void> {
  const cleanCode = normalizePromoCodeString(promo.code || promo.id);
  if (cleanCode.length < 3) {
    throw new Error('Promo code must be at least 3 characters (letters, numbers, - or _).');
  }
  const path = `promo_codes/${cleanCode}`;
  try {
    await ensureCollectionSeededIfEmpty('promo_codes');
    const discountType = promo.discountType === 'flat' ? 'flat' : 'percent';
    const discountValue =
      discountType === 'percent'
        ? clampNum(Math.round(Number(promo.discountValue) || 10), 1, 90)
        : clampNum(Math.round(Number(promo.discountValue) || 100), 1, 500000);

    const payload = stripUndefined({
      id: cleanCode,
      code: cleanCode,
      discountType,
      discountValue,
      minOrderAmount:
        promo.minOrderAmount !== undefined && Number(promo.minOrderAmount) > 0
          ? clampNum(Math.round(Number(promo.minOrderAmount)), 0, 5000000)
          : undefined,
      maxDiscountAmount:
        discountType === 'percent' &&
        promo.maxDiscountAmount !== undefined &&
        Number(promo.maxDiscountAmount) > 0
          ? clampNum(Math.round(Number(promo.maxDiscountAmount)), 1, 5000000)
          : undefined,
      firstOrderOnly: Boolean(promo.firstOrderOnly),
      description:
        truncateStr(promo.description, 160) ||
        (discountType === 'percent'
          ? `${discountValue}% off hardware order (1 use per account & Gmail)`
          : `৳${discountValue} off hardware order (1 use per account & Gmail)`),
      active: promo.active ?? true,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'promo_codes', cleanCode), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removePromoCode(code: string): Promise<void> {
  const cleanCode = normalizePromoCodeString(code);
  const path = `promo_codes/${cleanCode}`;
  try {
    await deleteDoc(doc(db, 'promo_codes', cleanCode));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function checkUserPromoRedemption(
  code: string,
  userId: string,
  userEmail?: string | null
): Promise<boolean> {
  const cleanCode = normalizePromoCodeString(code);
  if (!cleanCode || !userId) return false;

  try {
    const uidSnap = await getDoc(doc(db, 'promo_redemptions', `${cleanCode}__u__${userId}`));
    if (uidSnap.exists()) return true;

    if (userEmail && userEmail.includes('@')) {
      const emailDocId = await getEmailRedemptionDocId(cleanCode, userEmail);
      const emailSnap = await getDoc(doc(db, 'promo_redemptions', emailDocId));
      if (emailSnap.exists()) return true;
    }

    return false;
  } catch (error) {
    console.warn('Promo redemption pre-check warning:', error);
    return false;
  }
}

export async function seedCatalogIfEmpty(): Promise<{
  productsSeeded: number;
  bannersSeeded: number;
  categoriesSeeded: number;
}> {
  let productsSeeded = 0;
  let bannersSeeded = 0;
  let categoriesSeeded = 0;

  try {
    const catSnap = await getDocs(collection(db, 'categories'));
    if (catSnap.empty) {
      const batch = writeBatch(db);
      for (const category of CATEGORIES) {
        const payload = stripUndefined({
          ...category,
          order: category.order ?? 1,
          active: category.active ?? true,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'categories', category.id), payload);
      }
      await batch.commit();
      categoriesSeeded = CATEGORIES.length;
    }

    const prodSnap = await getDocs(collection(db, 'products'));
    if (prodSnap.empty) {
      const batch = writeBatch(db);
      for (const product of PRODUCTS) {
        const payload = stripUndefined({
          ...product,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'products', product.id), payload);
      }
      await batch.commit();
      productsSeeded = PRODUCTS.length;
    }

    const bannerSnap = await getDocs(collection(db, 'banners'));
    if (bannerSnap.empty) {
      const batch = writeBatch(db);
      for (const banner of DEFAULT_BANNERS) {
        const payload = stripUndefined({
          ...banner,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'banners', banner.id), payload);
      }
      await batch.commit();
      bannersSeeded = DEFAULT_BANNERS.length;
    }

    const promoSnap = await getDocs(collection(db, 'promo_codes'));
    if (promoSnap.empty) {
      const batch = writeBatch(db);
      for (const promo of DEFAULT_PROMO_CODES) {
        const payload = stripUndefined({
          ...promo,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'promo_codes', promo.id), payload);
      }
      await batch.commit();
    }

    const siteSnap = await getDoc(doc(db, 'site_settings', 'branding'));
    if (!siteSnap.exists()) {
      await saveSiteSettings(DEFAULT_SITE_SETTINGS);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }

  return { productsSeeded, bannersSeeded, categoriesSeeded };
}

function truncateStr(val: string | undefined, max: number): string | undefined {
  if (val === undefined) return undefined;
  const trimmed = val.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

function clampNum(val: number, min: number, max: number): number {
  const num = Number.isFinite(val) ? val : min;
  return Math.min(max, Math.max(min, num));
}

export async function saveCategory(category: CategoryItem): Promise<void> {
  const safeId = category.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || `cat-${Date.now()}`;
  const path = `categories/${safeId}`;
  try {
    await ensureCollectionSeededIfEmpty('categories');
    const allowedBannerSizes = new Set(['compact', 'medium', 'tall', 'natural']);
    const allowedBannerFits = new Set(['auto', 'contain', 'cover']);
    const payload = stripUndefined({
      ...category,
      id: safeId,
      name: truncateStr(category.name, 80) || 'Hardware',
      countLabel: truncateStr(category.countLabel, 40) || '0 Items',
      artwork: category.artwork,
      imageUrl: sanitizeSafeImageUrl(category.imageUrl),
      bannerImageUrl: sanitizeSafeImageUrl(category.bannerImageUrl),
      mobileBannerImageUrl: sanitizeSafeImageUrl(category.mobileBannerImageUrl),
      bannerSize:
        category.bannerSize && allowedBannerSizes.has(category.bannerSize)
          ? category.bannerSize
          : undefined,
      bannerFit:
        category.bannerFit && allowedBannerFits.has(category.bannerFit)
          ? category.bannerFit
          : undefined,
      order: clampNum(Number(category.order) || 1, 0, 1000),
      active: category.active ?? true,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'categories', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeCategory(categoryId: string): Promise<void> {
  const path = `categories/${categoryId}`;
  try {
    await deleteDoc(doc(db, 'categories', categoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveSiteSettings(settings: SiteImagesConfig): Promise<void> {
  const path = 'site_settings/branding';
  try {
    const cleanedBlogImages = settings.blogImages
      ? stripUndefined({
          'ros2-lidar-esp32-rover': sanitizeSafeImageUrl(settings.blogImages['ros2-lidar-esp32-rover']),
          'motor-driver-comparison': sanitizeSafeImageUrl(settings.blogImages['motor-driver-comparison']),
          'lipo-bms-safety-bd': sanitizeSafeImageUrl(settings.blogImages['lipo-bms-safety-bd']),
        })
      : undefined;

    const cleanedTickerItems = Array.isArray(settings.newsTickerItems)
      ? settings.newsTickerItems
          .map((item) => (typeof item === 'string' ? item.trim().slice(0, 260) : ''))
          .filter(Boolean)
          .slice(0, 15)
      : undefined;

    const resolvedHeroImage =
      sanitizeSafeImageUrl(settings.heroImageUrl) || DEFAULT_SITE_SETTINGS.heroImageUrl;

    const payload = stripUndefined({
      id: 'branding',
      heroImageUrl: resolvedHeroImage,
      heroKicker: truncateStr(settings.heroKicker, 80),
      heroTitle: truncateStr(settings.heroTitle, 160),
      heroSubtitle: truncateStr(settings.heroSubtitle, 320),
      heroTagline: truncateStr(settings.heroTagline, 120),
      heroDispatchText: truncateStr(settings.heroDispatchText, 120),
      newsTickerEnabled:
        typeof settings.newsTickerEnabled === 'boolean' ? settings.newsTickerEnabled : true,
      newsTickerItems: cleanedTickerItems,
      promoLeftImageUrl: sanitizeSafeImageUrl(settings.promoLeftImageUrl),
      promoTopRightImageUrl: sanitizeSafeImageUrl(settings.promoTopRightImageUrl),
      promoBottomRightImageUrl: sanitizeSafeImageUrl(settings.promoBottomRightImageUrl),
      discountBannerImageUrl: sanitizeSafeImageUrl(settings.discountBannerImageUrl),
      discountBannerMobileImageUrl: sanitizeSafeImageUrl(settings.discountBannerMobileImageUrl),
      blogImages: cleanedBlogImages && Object.keys(cleanedBlogImages).length > 0 ? cleanedBlogImages : undefined,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'site_settings', 'branding'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveProduct(product: Product): Promise<void> {
  const safeId = product.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || `rbd-${Date.now()}`;
  const path = `products/${safeId}`;
  try {
    await ensureCollectionSeededIfEmpty('products');
    const parsedDisplayOrder =
      product.displayOrder !== undefined &&
      product.displayOrder !== null &&
      String(product.displayOrder).trim() !== '' &&
      Number.isFinite(Number(product.displayOrder))
        ? clampNum(Math.round(Number(product.displayOrder)), 0, 100000)
        : undefined;

    const cleanedGallery = Array.isArray(product.galleryImages)
      ? product.galleryImages
          .map((item, idx) => {
            const url = sanitizeSafeImageUrl(item?.imageUrl);
            if (!url) return null;
            const rawPrice =
              item.price !== undefined && item.price !== null && String(item.price).trim() !== ''
                ? Number(item.price)
                : undefined;
            const rawOrig =
              item.originalPrice !== undefined &&
              item.originalPrice !== null &&
              String(item.originalPrice).trim() !== ''
                ? Number(item.originalPrice)
                : undefined;
            return stripUndefined({
              id: truncateStr(item.id || `opt-${idx + 1}`, 40) || `opt-${idx + 1}`,
              imageUrl: url,
              label: truncateStr(item.label, 80) || undefined,
              price:
                rawPrice !== undefined && Number.isFinite(rawPrice) && rawPrice >= 0
                  ? clampNum(rawPrice, 0, 5000000)
                  : undefined,
              originalPrice:
                rawOrig !== undefined && Number.isFinite(rawOrig) && rawOrig > 0
                  ? clampNum(rawOrig, 0, 5000000)
                  : undefined,
            });
          })
          .filter((entry): entry is Record<string, unknown> => entry !== null)
          .slice(0, 8)
      : [];

    const resolvedPrimaryImage =
      sanitizeSafeImageUrl(product.imageUrl) ||
      (cleanedGallery[0]?.imageUrl as string | undefined) ||
      undefined;

    const payload = stripUndefined({
      ...product,
      id: safeId,
      sku: truncateStr(product.sku, 40) || `RBD-${Date.now().toString().slice(-4)}`,
      name: truncateStr(product.name, 160) || 'Robotics Component',
      category: product.category.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || 'microcontrollers',
      categoryLabel: truncateStr(product.categoryLabel, 80) || 'Hardware',
      price: clampNum(Number(product.price) || 0, 0, 5000000),
      originalPrice:
        product.originalPrice !== undefined && Number(product.originalPrice) > 0
          ? clampNum(Number(product.originalPrice), 0, 5000000)
          : undefined,
      rating: clampNum(Number(product.rating) || 4.8, 0, 5),
      reviews: clampNum(Math.round(Number(product.reviews) || 0), 0, 1000000),
      stock: clampNum(Math.round(Number(product.stock) || 0), 0, 100000),
      displayOrder: parsedDisplayOrder,
      tag: truncateStr(product.tag, 40) || undefined,
      imageUrl: resolvedPrimaryImage,
      galleryImages: cleanedGallery.length > 0 ? cleanedGallery : undefined,
      imageSelectionEnabled: Boolean(product.imageSelectionEnabled && cleanedGallery.length > 1),
      videoUrl:
        product.videoUrl?.trim() && isSafeHttpUrl(product.videoUrl.trim())
          ? product.videoUrl.trim().slice(0, 500)
          : undefined,
      shortDesc: truncateStr(product.shortDesc, 600) || 'Bench-tested robotics hardware component.',
      specs: (product.specs || []).slice(0, 12),
      variants: product.variants && product.variants.length > 0 ? product.variants.slice(0, 10) : undefined,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'products', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeProduct(productId: string): Promise<void> {
  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeBannerLinkUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  let candidate = raw.trim();
  if (!candidate) return undefined;
  if (
    !/^(https?:\/\/|\/|#)/i.test(candidate) &&
    /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(candidate)
  ) {
    candidate = `https://${candidate}`;
  }
  const safe = sanitizeSafeRelativeOrHttpHref(candidate);
  return safe ? safe.slice(0, 500) : undefined;
}

export async function saveBanner(banner: BannerItem): Promise<void> {
  const safeId = banner.id.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64) || `banner-${Date.now()}`;
  const path = `banners/${safeId}`;
  try {
    await ensureCollectionSeededIfEmpty('banners');
    const cleanLinkUrl = sanitizeBannerLinkUrl(banner.linkUrl);
    const payload = stripUndefined({
      ...banner,
      id: safeId,
      kicker: truncateStr(banner.kicker, 60) || 'Featured',
      title: truncateStr(banner.title, 140) || 'Special Offer',
      subtitle: truncateStr(banner.subtitle, 240) || 'Explore stocked robotics components.',
      ctaLabel: truncateStr(banner.ctaLabel, 40) || 'Shop Now',
      targetCategory: (banner.targetCategory || 'all').slice(0, 64),
      linkUrl: cleanLinkUrl,
      imageUrl: sanitizeSafeImageUrl(banner.imageUrl),
      mobileImageUrl: sanitizeSafeImageUrl(banner.mobileImageUrl),
      order: clampNum(Number(banner.order) || 1, 0, 1000),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'banners', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeBanner(bannerId: string): Promise<void> {
  const path = `banners/${bannerId}`;
  try {
    await deleteDoc(doc(db, 'banners', bannerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface CreateOrderExtras {
  earnedGiftCard?: GiftCardReward | null;
  redeemedGiftCardCode?: string;
}

export async function createOrderInFirestore(
  order: Omit<StoredOrder, 'createdAt' | 'updatedAt'>,
  extras?: CreateOrderExtras
): Promise<void> {
  const safeOrderId = order.orderId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40);
  const path = `orders/${safeOrderId}`;
  try {
    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      throw new OrderValidationError('Authentication required to place an order.');
    }

    const batch = writeBatch(db);
    const rawItems = Array.isArray(order.items) ? order.items.slice(0, 50) : [];
    if (rawItems.length === 0) {
      throw new OrderValidationError('Your cart is empty.');
    }

    // Load unique Firestore product docs once and aggregate total requested qty per productId
    const uniqueProductIds = Array.from(
      new Set(
        rawItems
          .map((rawItem) =>
            String(rawItem.productId || '')
              .replace(/[^a-zA-Z0-9_-]/g, '-')
              .slice(0, 64)
          )
          .filter(Boolean)
      )
    );
    if (uniqueProductIds.length === 0) {
      throw new OrderValidationError('Invalid product reference in cart.');
    }

    const productRecordMap = new Map<
      string,
      { snapExists: boolean; product: Product; availableStock: number }
    >();

    await Promise.all(
      uniqueProductIds.map(async (safeProductId) => {
        const prodSnap = await getDoc(doc(db, 'products', safeProductId));
        const liveProduct = prodSnap.exists()
          ? (prodSnap.data() as Product)
          : PRODUCTS.find((p) => p.id === safeProductId) ?? null;
        if (!liveProduct) {
          throw new OrderValidationError(`Product "${safeProductId}" is no longer available.`);
        }
        const availableStock = Math.max(0, Math.floor(Number(liveProduct.stock) || 0));
        if (availableStock <= 0) {
          throw new OrderValidationError(
            `"${liveProduct.name}" is Out of Stock and cannot be ordered.`
          );
        }
        productRecordMap.set(safeProductId, {
          snapExists: prodSnap.exists(),
          product: liveProduct,
          availableStock,
        });
      })
    );

    const requestedQtyByProductId = new Map<string, number>();
    const liveProductEntries = rawItems.map((rawItem) => {
      const safeProductId = String(rawItem.productId || '')
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .slice(0, 64);
      const record = safeProductId ? productRecordMap.get(safeProductId) : undefined;
      if (!safeProductId || !record) {
        throw new OrderValidationError(
          `Product "${rawItem.name || safeProductId}" is no longer available.`
        );
      }
      const safeQty = clampNum(Math.round(Number(rawItem.quantity) || 1), 1, 500);
      const accumulated = (requestedQtyByProductId.get(safeProductId) ?? 0) + safeQty;
      requestedQtyByProductId.set(safeProductId, accumulated);
      if (accumulated > record.availableStock) {
        throw new OrderValidationError(
          `Only ${record.availableStock} unit(s) of "${record.product.name}" available in stock.`
        );
      }
      const canonical = resolveCanonicalCartItemPrice(
        record.product,
        Number(rawItem.price),
        rawItem.variant
      );
      return {
        rawItem,
        liveProduct: record.product,
        safeQty,
        canonicalPrice: clampNum(canonical.price, 0, 5000000),
      };
    });

    // Atomically deduct ordered quantities from Firestore product inventory
    for (const [safeProductId, totalOrderedQty] of requestedQtyByProductId.entries()) {
      const record = productRecordMap.get(safeProductId);
      if (record && record.snapExists && totalOrderedQty > 0) {
        const nextStock = clampNum(Math.round(record.availableStock - totalOrderedQty), 0, 100000);
        batch.update(doc(db, 'products', safeProductId), {
          stock: nextStock,
          lastStockOrderId: safeOrderId,
          updatedAt: serverTimestamp(),
        });
      }
    }

    const safeItems = liveProductEntries.map(({ rawItem, liveProduct, safeQty, canonicalPrice }) =>
      stripUndefined({
        productId: liveProduct.id,
        sku: truncateStr(liveProduct.sku, 40) || rawItem.sku,
        name: truncateStr(liveProduct.name, 160) || rawItem.name,
        quantity: safeQty,
        price: canonicalPrice,
        variant: rawItem.variant ? truncateStr(rawItem.variant, 120) : undefined,
      })
    );

    const verifiedCartItems: CartItem[] = liveProductEntries.map(
      ({ liveProduct, safeQty, canonicalPrice, rawItem }) => ({
        product: { ...liveProduct, price: canonicalPrice },
        quantity: safeQty,
        variant: rawItem.variant,
      })
    );

    const safeDistrict = truncateStr(order.district, 80) || 'Dhaka Metro';
    const safePayment = truncateStr(order.paymentMethod, 60) || 'Cash on Delivery';
    const safeNotes = truncateStr(order.notes, 300);
    const safeSubtotal = clampNum(
      verifiedCartItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
      0,
      50000000
    );

    const bulkDiscount = calculateCartBulkDiscount(verifiedCartItems);
    const hasCompleteKitBundle =
      verifiedCartItems.some((i) => i.product.category === 'microcontrollers') &&
      verifiedCartItems.some((i) => i.product.category === 'sensors') &&
      verifiedCartItems.some(
        (i) => i.product.category === 'motors' || i.product.category === 'robotics-kits'
      ) &&
      verifiedCartItems.some(
        (i) =>
          i.product.category === 'power' ||
          i.product.category === 'tools' ||
          i.product.category === 'components'
      );
    const kitBundleDiscount = hasCompleteKitBundle
      ? Math.max(0, Math.round((safeSubtotal - bulkDiscount) * 0.08))
      : 0;
    const subtotalAfterKitAndBulk = Math.max(0, safeSubtotal - bulkDiscount - kitBundleDiscount);

    const normalizedCoupon = order.couponCode
      ? normalizePromoCodeString(order.couponCode)
      : '';

    let verifiedPromoOrGiftDiscount = 0;
    let matchedPublicPromoCode = false;
    let matchedSpinVoucherRef: ReturnType<typeof doc> | null = null;

    if (normalizedCoupon.length >= 3) {
      let matchedPromo: PromoCode | null = null;
      if (!normalizedCoupon.startsWith('SPN-')) {
        const promoSnap = await getDoc(doc(db, 'promo_codes', normalizedCoupon));
        matchedPromo = promoSnap.exists()
          ? (promoSnap.data() as PromoCode)
          : DEFAULT_PROMO_CODES.find((p) => p.code.toUpperCase() === normalizedCoupon) ?? null;
      }

      if (matchedPromo) {
        if (!matchedPromo.active) {
          throw new Error(`Promo code ${normalizedCoupon} is invalid or inactive.`);
        }
        if (matchedPromo.firstOrderOnly) {
          const priorOrdersSnap = await getDocs(
            query(collection(db, 'orders'), where('userId', '==', currentUid), limit(10))
          );
          const hasPriorNonCancelled = priorOrdersSnap.docs.some(
            (d) => (d.data() as StoredOrder).status !== 'Cancelled'
          );
          if (hasPriorNonCancelled) {
            throw new Error(`Promo code ${normalizedCoupon} is valid only on your 1st order.`);
          }
        }
        if (matchedPromo.minOrderAmount && safeSubtotal < matchedPromo.minOrderAmount) {
          throw new Error(
            `Promo code ${normalizedCoupon} requires a minimum order of ৳${matchedPromo.minOrderAmount}.`
          );
        }

        if (matchedPromo.discountType === 'percent') {
          const rawPromoDiscount = Math.round((safeSubtotal * matchedPromo.discountValue) / 100);
          verifiedPromoOrGiftDiscount =
            matchedPromo.maxDiscountAmount && matchedPromo.maxDiscountAmount > 0
              ? Math.min(rawPromoDiscount, matchedPromo.maxDiscountAmount)
              : rawPromoDiscount;
        } else {
          verifiedPromoOrGiftDiscount = Math.round(matchedPromo.discountValue);
        }
        verifiedPromoOrGiftDiscount = Math.min(
          subtotalAfterKitAndBulk,
          Math.max(0, verifiedPromoOrGiftDiscount)
        );
        matchedPublicPromoCode = true;
      } else {
        const spinVoucherRef = doc(db, 'spin_vouchers', normalizedCoupon);
        let voucherSnap;
        try {
          voucherSnap = await getDoc(spinVoucherRef);
        } catch {
          throw new Error(
            `Promo code ${normalizedCoupon} is locked to the winning account and cannot be used on another account.`
          );
        }
        if (!voucherSnap.exists()) {
          throw new Error(`Promo code ${normalizedCoupon} is invalid or inactive.`);
        }
        const voucher = voucherSnap.data() as SpinVoucher;
        if (voucher.userId !== currentUid) {
          throw new Error(
            `Promo code ${normalizedCoupon} is locked to the winning account and cannot be used on another account.`
          );
        }
        if (voucher.redeemed) {
          throw new Error(`Spin promo code ${normalizedCoupon} has already been used.`);
        }
        if (voucher.minOrderAmount && safeSubtotal < voucher.minOrderAmount) {
          throw new Error(
            `Promo code ${normalizedCoupon} requires a minimum order of ৳${voucher.minOrderAmount}.`
          );
        }

        if (voucher.discountType === 'percent') {
          const rawVoucherDiscount = Math.round((safeSubtotal * voucher.discountValue) / 100);
          verifiedPromoOrGiftDiscount =
            voucher.maxDiscountAmount && voucher.maxDiscountAmount > 0
              ? Math.min(rawVoucherDiscount, voucher.maxDiscountAmount)
              : rawVoucherDiscount;
        } else {
          verifiedPromoOrGiftDiscount = Math.round(voucher.discountValue);
        }
        verifiedPromoOrGiftDiscount = Math.min(
          subtotalAfterKitAndBulk,
          Math.max(0, verifiedPromoOrGiftDiscount)
        );
        matchedSpinVoucherRef = spinVoucherRef;
      }
    }

    let validRedeemedGiftRef: ReturnType<typeof doc> | null = null;
    if (!normalizedCoupon && extras?.redeemedGiftCardCode) {
      const cleanGiftCode = extras.redeemedGiftCardCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (cleanGiftCode) {
        const giftRef = doc(db, 'gift_cards', cleanGiftCode);
        const giftSnap = await getDoc(giftRef);
        if (!giftSnap.exists()) {
          throw new Error('Selected gift card was not found.');
        }
        const giftData = giftSnap.data() as GiftCardReward;
        if (giftData.userId !== currentUid || giftData.redeemed) {
          throw new Error('Selected gift card is not eligible for redemption.');
        }
        verifiedPromoOrGiftDiscount = Math.min(
          subtotalAfterKitAndBulk,
          Math.max(0, Math.round(Number(giftData.value) || 0))
        );
        validRedeemedGiftRef = giftRef;
      }
    }

    const rawRedeemPts = Math.max(0, Math.round(Number(order.rewardPointsRedeemed) || 0));
    const rewardPtsToRedeem =
      rawRedeemPts >= MIN_REWARD_REDEEM_POINTS && rawRedeemPts % 100 === 0
        ? rawRedeemPts
        : 0;
    const rewardDiscountValue =
      rewardPtsToRedeem > 0
        ? Math.round((rewardPtsToRedeem / 100) * REWARD_BDT_PER_100_POINTS)
        : 0;

    if (rewardPtsToRedeem > 0) {
      const remainingAfterPromo = Math.max(0, safeSubtotal - verifiedPromoOrGiftDiscount);
      if (rewardDiscountValue > remainingAfterPromo || rewardDiscountValue > safeSubtotal) {
        throw new Error('Reward discount cannot exceed product subtotal.');
      }
      const balRef = doc(db, 'customer_reward_balances', currentUid);
      const balSnap = await getDoc(balRef);
      if (!balSnap.exists()) {
        throw new Error('No reward balance wallet found for your account.');
      }
      const balData = balSnap.data() as CustomerRewardBalance;
      const currentAvail = Math.max(0, Number(balData.availablePoints) || 0);
      const currentRedeemed = Math.max(0, Number(balData.lifetimeRedeemed) || 0);
      if (currentAvail < rewardPtsToRedeem) {
        throw new Error(
          `Insufficient reward points. Available: ${currentAvail}, requested: ${rewardPtsToRedeem}.`
        );
      }
      batch.update(balRef, {
        availablePoints: currentAvail - rewardPtsToRedeem,
        lifetimeRedeemed: currentRedeemed + rewardPtsToRedeem,
        updatedAt: serverTimestamp(),
      });

      const redeemTxId = `redeem_${safeOrderId}`;
      batch.set(doc(db, 'reward_transactions', redeemTxId), {
        id: redeemTxId,
        userId: truncateStr(currentUid, 128),
        orderId: safeOrderId,
        transactionType: 'redeemed',
        points: rewardPtsToRedeem,
        status: 'Redeemed',
        description: `Redeemed ${rewardPtsToRedeem} Reward Points for ৳${rewardDiscountValue} discount on Order #${safeOrderId}`,
        createdAt: serverTimestamp(),
      });
    }

    const safeDiscount = clampNum(
      Math.min(
        safeSubtotal,
        bulkDiscount + kitBundleDiscount + verifiedPromoOrGiftDiscount + rewardDiscountValue
      ),
      0,
      safeSubtotal
    );
    const canonicalDelivery = getZoneDeliveryQuote(safeDistrict).fee;
    const safeDelivery = clampNum(canonicalDelivery, 0, 50000);
    const safeTotal = clampNum(Math.max(0, safeSubtotal - safeDiscount) + safeDelivery, 0, 50000000);

    const orderPayload = stripUndefined({
      orderId: safeOrderId,
      userId: truncateStr(currentUid, 128),
      customerName: truncateStr(order.customerName, 120) || 'Customer',
      phone: truncateStr(order.phone, 30) || '',
      address: truncateStr(order.address, 300) || '',
      district: safeDistrict,
      paymentMethod: safePayment,
      status: 'Pending',
      items: safeItems,
      subtotal: safeSubtotal,
      discount: safeDiscount,
      deliveryFee: safeDelivery,
      total: safeTotal,
      couponCode: normalizedCoupon || undefined,
      rewardPointsRedeemed: rewardPtsToRedeem > 0 ? rewardPtsToRedeem : undefined,
      rewardDiscount: rewardDiscountValue > 0 ? rewardDiscountValue : undefined,
      notes: safeNotes || undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const itemCount = safeItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const trackingPayload = stripUndefined({
      orderId: safeOrderId,
      status: 'Pending',
      district: safeDistrict,
      paymentMethod: safePayment,
      itemCount: clampNum(itemCount, 1, 500),
      total: safeTotal,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'orders', safeOrderId), orderPayload);
    batch.set(doc(db, 'order_tracking', safeOrderId), trackingPayload);

    if (normalizedCoupon.length >= 3 && matchedPublicPromoCode) {
      const uidRedemptionId = `${normalizedCoupon}__u__${currentUid}`;
      const rawEmailLower = auth.currentUser?.email?.trim().toLowerCase() || undefined;
      const canonicalEmail = rawEmailLower
        ? canonicalizeEmailForPromo(rawEmailLower)
        : undefined;

      batch.set(
        doc(db, 'promo_redemptions', uidRedemptionId),
        stripUndefined({
          id: uidRedemptionId,
          code: normalizedCoupon,
          redemptionType: 'uid',
          userId: truncateStr(currentUid, 128),
          emailLower: rawEmailLower ? truncateStr(rawEmailLower, 120) : undefined,
          canonicalEmail: canonicalEmail ? truncateStr(canonicalEmail, 120) : undefined,
          orderId: safeOrderId,
          createdAt: serverTimestamp(),
        })
      );

      if (rawEmailLower && canonicalEmail) {
        const emailRedemptionId = await getEmailRedemptionDocId(normalizedCoupon, rawEmailLower);
        batch.set(doc(db, 'promo_redemptions', emailRedemptionId), {
          id: emailRedemptionId,
          code: normalizedCoupon,
          redemptionType: 'email',
          userId: truncateStr(currentUid, 128),
          emailLower: truncateStr(rawEmailLower, 120),
          canonicalEmail: truncateStr(canonicalEmail, 120),
          orderId: safeOrderId,
          createdAt: serverTimestamp(),
        });
      }
    }

    if (matchedSpinVoucherRef) {
      batch.update(matchedSpinVoucherRef, {
        redeemed: true,
        redeemedOrderId: safeOrderId,
        redeemedAt: new Date().toLocaleString('en-BD', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      });
    }

    if (validRedeemedGiftRef) {
      batch.update(validRedeemedGiftRef, {
        redeemed: true,
        redeemedOrderId: safeOrderId,
        redeemedAt: new Date().toLocaleString('en-BD', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
      });
    }

    const eligibleSpend = Math.max(0, safeSubtotal - safeDiscount);
    const authoritativeGiftCalc = calculateGiftCardDiscount(eligibleSpend);
    if (extras?.earnedGiftCard && authoritativeGiftCalc.eligible && authoritativeGiftCalc.value > 0) {
      const cardCode = extras.earnedGiftCard.code
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '')
        .slice(0, 32);
      if (cardCode.length >= 4) {
        const safeGiftValue = clampNum(authoritativeGiftCalc.value, 1, 150000);
        batch.set(doc(db, 'gift_card_issuances', safeOrderId), {
          orderId: safeOrderId,
          code: cardCode,
          userId: truncateStr(currentUid, 128),
          value: safeGiftValue,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'gift_cards', cardCode), {
          code: cardCode,
          userId: truncateStr(currentUid, 128),
          value: safeGiftValue,
          orderId: safeOrderId,
          recipientName: truncateStr(extras.earnedGiftCard.recipientName, 120) || 'Customer',
          issuedAt: truncateStr(extras.earnedGiftCard.issuedAt, 60) || 'Today',
          tierLabel: truncateStr(authoritativeGiftCalc.tierLabel, 80) || 'Hardware Gift Credit',
          redeemed: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export const MIN_ORDER_FOR_REWARD_BDT = 1000;
export const REWARD_POINTS_PER_1000_BDT = 100;
export const REWARD_BDT_PER_100_POINTS = 8;
export const MIN_REWARD_REDEEM_POINTS = 100;
export const CONVERSION_POINTS_PER_BDT = 12.5; // 100 pts = ৳8

export function calculateRewardValueBdt(points: number): number {
  const safePts = Math.max(0, Number(points) || 0);
  return Number(((safePts * REWARD_BDT_PER_100_POINTS) / 100).toFixed(2));
}

export function getRewardTierName(lifetimeEarned: number): string {
  if (lifetimeEarned >= 10000) return 'Autonomous Pioneer';
  if (lifetimeEarned >= 5000) return 'Robotics Pro';
  if (lifetimeEarned >= 1000) return 'Lab Builder';
  return 'Circuit Starter';
}

export function calculateOrderRewardPoints(
  order: Pick<StoredOrder, 'items' | 'subtotal' | 'discount'>
): number {
  const subtotal = Math.max(0, Number(order.subtotal) || 0);
  if (subtotal <= 0 || !Array.isArray(order.items) || order.items.length === 0) return 0;
  const eligibleSubtotal = Math.max(0, subtotal - Math.max(0, Number(order.discount) || 0));
  if (eligibleSubtotal < MIN_ORDER_FOR_REWARD_BDT) return 0;

  return Math.max(0, Math.floor((eligibleSubtotal * REWARD_POINTS_PER_1000_BDT) / 1000));
}

function sumOrderQtyByProductId(items: OrderLineItem[] | undefined): Map<string, number> {
  const qtyMap = new Map<string, number>();
  if (!Array.isArray(items)) return qtyMap;
  for (const item of items) {
    const safeProductId = String(item?.productId || '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 64);
    if (!safeProductId) continue;
    const qty = Math.max(0, Math.round(Number(item.quantity) || 0));
    if (qty <= 0) continue;
    qtyMap.set(safeProductId, (qtyMap.get(safeProductId) ?? 0) + qty);
  }
  return qtyMap;
}

export async function updateOrderInFirestore(order: StoredOrder): Promise<void> {
  const path = `orders/${order.orderId}`;
  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, 'orders', order.orderId);
    const trackingRef = doc(db, 'order_tracking', order.orderId);

    const safeDistrict = truncateStr(order.district, 80) || order.district;
    const safePayment = truncateStr(order.paymentMethod, 60) || order.paymentMethod;
    const safeNotes = truncateStr(order.notes, 300);

    const [prevOrderSnap, trackingSnap] = await Promise.all([
      getDoc(orderRef),
      getDoc(trackingRef),
    ]);
    const prevOrder = prevOrderSnap.exists() ? (prevOrderSnap.data() as StoredOrder) : null;
    const prevStatus = prevOrder?.status;
    const nextStatus = order.status;

    // Calculate net inventory delta (positive = deduct from stock, negative = restore to stock)
    const stockDeltaByProductId = new Map<string, number>();
    if (prevOrder) {
      const prevQtyMap = sumOrderQtyByProductId(prevOrder.items);
      const nextQtyMap = sumOrderQtyByProductId(order.items);
      if (prevStatus !== 'Cancelled' && nextStatus === 'Cancelled') {
        for (const [pid, prevQty] of prevQtyMap.entries()) {
          stockDeltaByProductId.set(pid, -prevQty);
        }
      } else if (prevStatus === 'Cancelled' && nextStatus !== 'Cancelled') {
        for (const [pid, nextQty] of nextQtyMap.entries()) {
          stockDeltaByProductId.set(pid, nextQty);
        }
      } else if (prevStatus !== 'Cancelled' && nextStatus !== 'Cancelled') {
        const allIds = new Set([...prevQtyMap.keys(), ...nextQtyMap.keys()]);
        for (const pid of allIds) {
          const delta = (nextQtyMap.get(pid) ?? 0) - (prevQtyMap.get(pid) ?? 0);
          if (delta !== 0) stockDeltaByProductId.set(pid, delta);
        }
      }
    }

    if (stockDeltaByProductId.size > 0) {
      await Promise.all(
        Array.from(stockDeltaByProductId.entries()).map(async ([pid, delta]) => {
          const prodRef = doc(db, 'products', pid);
          const prodSnap = await getDoc(prodRef);
          if (!prodSnap.exists()) return;
          const liveProd = prodSnap.data() as Product;
          const currentStock = Math.max(0, Math.round(Number(liveProd.stock) || 0));
          if (delta > 0 && delta > currentStock) {
            throw new OrderValidationError(
              `Insufficient stock for "${liveProd.name}": ${currentStock} available, need ${delta}.`
            );
          }
          const nextStock = clampNum(currentStock - delta, 0, 100000);
          batch.update(prodRef, {
            stock: nextStock,
            lastStockOrderId: order.orderId,
            updatedAt: serverTimestamp(),
          });
        })
      );
    }

    const orderPayload = stripUndefined({
      customerName: truncateStr(order.customerName, 120) || order.customerName,
      phone: truncateStr(order.phone, 30) || order.phone,
      address: truncateStr(order.address, 300) || order.address,
      district: safeDistrict,
      paymentMethod: safePayment,
      status: order.status,
      items: order.items.slice(0, 50).map((item) => stripUndefined({ ...item })),
      subtotal: clampNum(order.subtotal, 0, 50000000),
      discount: clampNum(order.discount, 0, 50000000),
      deliveryFee: clampNum(order.deliveryFee, 0, 50000),
      total: clampNum(order.total, 0, 50000000),
      couponCode: truncateStr(order.couponCode, 40) || undefined,
      notes: safeNotes || undefined,
      updatedAt: serverTimestamp(),
    });

    const itemCount = order.items.reduce((sum, item) => sum + item.quantity, 0);

    batch.update(orderRef, orderPayload);
    if (trackingSnap.exists()) {
      batch.update(
        trackingRef,
        stripUndefined({
          status: order.status,
          district: safeDistrict,
          paymentMethod: safePayment,
          itemCount: clampNum(itemCount, 1, 500),
          total: clampNum(order.total, 0, 50000000),
          courierNote: safeNotes || undefined,
          updatedAt: serverTimestamp(),
        })
      );
    }

    // Sync customer reward points & ledger transaction atomically on Admin status updates
    if (order.userId && /^[a-zA-Z0-9_-]{1,128}$/.test(order.userId)) {
      const safeUid = order.userId;
      const safeEarnTxId = `earn_${order.orderId}`.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
      const safeRestoreTxId = `restore_${order.orderId}`
        .replace(/[^a-zA-Z0-9_-]/g, '-')
        .slice(0, 120);
      const balRef = doc(db, 'customer_reward_balances', safeUid);
      const earnTxRef = doc(db, 'reward_transactions', safeEarnTxId);
      const restoreTxRef = doc(db, 'reward_transactions', safeRestoreTxId);

      const [balSnap, earnTxSnap, restoreTxSnap] = await Promise.all([
        getDoc(balRef),
        getDoc(earnTxRef),
        getDoc(restoreTxRef),
      ]);
      const existingBal = balSnap.exists()
        ? (balSnap.data() as CustomerRewardBalance)
        : null;
      const existingEarnTx = earnTxSnap.exists()
        ? (earnTxSnap.data() as RewardTransaction)
        : null;
      const existingRestoreTx = restoreTxSnap.exists()
        ? (restoreTxSnap.data() as RewardTransaction)
        : null;

      const computedPts = calculateOrderRewardPoints(order);
      let nextAvail = Math.max(0, existingBal?.availablePoints ?? 0);
      let nextPending = Math.max(0, existingBal?.pendingPoints ?? 0);
      let nextEarned = Math.max(0, existingBal?.lifetimeEarned ?? 0);
      let nextRedeemed = Math.max(0, existingBal?.lifetimeRedeemed ?? 0);
      let shouldUpdateBalance = false;

      if ((order.status === 'Confirmed' || order.status === 'Shipped') && computedPts > 0) {
        if (!existingEarnTx) {
          nextPending += computedPts;
          shouldUpdateBalance = true;
          batch.set(earnTxRef, {
            id: safeEarnTxId,
            userId: safeUid,
            orderId: order.orderId,
            transactionType: 'earned',
            points: computedPts,
            status: 'Pending',
            description: `Pending reward points for Order #${order.orderId} (${order.status})`,
            createdAt: serverTimestamp(),
          });
        }
      } else if (order.status === 'Delivered') {
        if (!existingEarnTx && computedPts > 0) {
          nextAvail += computedPts;
          nextEarned += computedPts;
          shouldUpdateBalance = true;
          batch.set(earnTxRef, {
            id: safeEarnTxId,
            userId: safeUid,
            orderId: order.orderId,
            transactionType: 'earned',
            points: computedPts,
            status: 'Earned',
            description: `Earned ${computedPts} Reward Points from delivered Order #${order.orderId}`,
            createdAt: serverTimestamp(),
          });
        } else if (existingEarnTx && existingEarnTx.status === 'Pending') {
          const creditPts = Math.max(0, existingEarnTx.points);
          nextPending = Math.max(0, nextPending - creditPts);
          nextAvail += creditPts;
          nextEarned += creditPts;
          shouldUpdateBalance = true;
          batch.update(earnTxRef, {
            status: 'Earned',
            description: `Credited ${creditPts} Reward Points after delivery of Order #${order.orderId}`,
          });
        }
      } else if (order.status === 'Cancelled') {
        if (existingEarnTx) {
          const txPts = Math.max(0, existingEarnTx.points);
          if (existingEarnTx.status === 'Pending') {
            nextPending = Math.max(0, nextPending - txPts);
            shouldUpdateBalance = true;
            batch.update(earnTxRef, {
              transactionType: 'reversed',
              status: 'Reversed',
              description: `Pending reward points cancelled for Order #${order.orderId}`,
            });
          } else if (existingEarnTx.status === 'Earned') {
            nextAvail = Math.max(0, nextAvail - txPts);
            nextEarned = Math.max(0, nextEarned - txPts);
            shouldUpdateBalance = true;
            batch.update(earnTxRef, {
              transactionType: 'reversed',
              status: 'Reversed',
              description: `Reversed ${txPts} Reward Points due to cancellation of Order #${order.orderId}`,
            });
          }
        }

        const redeemedToRestore = Math.max(0, Math.round(Number(order.rewardPointsRedeemed) || 0));
        if (redeemedToRestore > 0 && !existingRestoreTx) {
          nextAvail += redeemedToRestore;
          nextRedeemed = Math.max(0, nextRedeemed - redeemedToRestore);
          shouldUpdateBalance = true;
          batch.set(restoreTxRef, {
            id: safeRestoreTxId,
            userId: safeUid,
            orderId: order.orderId,
            transactionType: 'reversed',
            points: redeemedToRestore,
            status: 'Reversed',
            description: `Restored ${redeemedToRestore} redeemed Reward Points after cancellation of Order #${order.orderId}`,
            createdAt: serverTimestamp(),
          });
        }
      }

      if (shouldUpdateBalance) {
        if (balSnap.exists()) {
          batch.update(balRef, {
            availablePoints: nextAvail,
            pendingPoints: nextPending,
            lifetimeEarned: nextEarned,
            lifetimeRedeemed: nextRedeemed,
            conversionPointsPerBdt: CONVERSION_POINTS_PER_BDT,
            tierName: getRewardTierName(nextEarned),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(balRef, {
            userId: safeUid,
            availablePoints: nextAvail,
            pendingPoints: nextPending,
            lifetimeEarned: nextEarned,
            lifetimeRedeemed: nextRedeemed,
            conversionPointsPerBdt: CONVERSION_POINTS_PER_BDT,
            tierName: getRewardTierName(nextEarned),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelCustomerOrderInFirestore(orderId: string): Promise<void> {
  const safeOrderId = orderId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40);
  const path = `orders/${safeOrderId}`;
  try {
    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      throw new OrderValidationError('Sign in required to cancel this order.');
    }

    const orderRef = doc(db, 'orders', safeOrderId);
    const trackingRef = doc(db, 'order_tracking', safeOrderId);
    const [orderSnap, trackingSnap] = await Promise.all([
      getDoc(orderRef),
      getDoc(trackingRef),
    ]);

    if (!orderSnap.exists()) {
      throw new OrderValidationError('Order was not found.');
    }
    const existingOrder = orderSnap.data() as StoredOrder;
    if (existingOrder.userId !== currentUid) {
      throw new OrderValidationError('You can only cancel your own orders.');
    }
    if (existingOrder.status === 'Cancelled') {
      throw new OrderValidationError('This order is already cancelled.');
    }
    if (existingOrder.status !== 'Pending') {
      throw new OrderValidationError(
        `Order is already ${existingOrder.status} and cannot be cancelled online.`
      );
    }

    const batch = writeBatch(db);
    batch.update(orderRef, {
      status: 'Cancelled',
      updatedAt: serverTimestamp(),
    });
    if (trackingSnap.exists()) {
      batch.update(trackingRef, {
        status: 'Cancelled',
        updatedAt: serverTimestamp(),
      });
    }

    const restoreQtyMap = sumOrderQtyByProductId(existingOrder.items);
    if (restoreQtyMap.size > 0) {
      await Promise.all(
        Array.from(restoreQtyMap.entries()).map(async ([pid, restoreQty]) => {
          const prodRef = doc(db, 'products', pid);
          const prodSnap = await getDoc(prodRef);
          if (!prodSnap.exists()) return;
          const curStock = Math.max(0, Math.round(Number((prodSnap.data() as Product).stock) || 0));
          const nextStock = clampNum(curStock + restoreQty, 0, 100000);
          batch.update(prodRef, {
            stock: nextStock,
            lastStockOrderId: safeOrderId,
            updatedAt: serverTimestamp(),
          });
        })
      );
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOrderInFirestore(orderId: string): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    const orderRef = doc(db, 'orders', orderId);
    const orderSnap = await getDoc(orderRef);
    const batch = writeBatch(db);

    if (orderSnap.exists()) {
      const prevOrder = orderSnap.data() as StoredOrder;
      if (prevOrder.status === 'Pending' || prevOrder.status === 'Confirmed') {
        const restoreQtyMap = sumOrderQtyByProductId(prevOrder.items);
        await Promise.all(
          Array.from(restoreQtyMap.entries()).map(async ([pid, restoreQty]) => {
            const prodRef = doc(db, 'products', pid);
            const prodSnap = await getDoc(prodRef);
            if (!prodSnap.exists()) return;
            const curStock = Math.max(
              0,
              Math.round(Number((prodSnap.data() as Product).stock) || 0)
            );
            batch.update(prodRef, {
              stock: clampNum(curStock + restoreQty, 0, 100000),
              lastStockOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
          })
        );
      }
    }

    batch.delete(orderRef);
    batch.delete(doc(db, 'order_tracking', orderId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchOrderTracking(orderId: string): Promise<OrderTrackingInfo | null> {
  const cleanId = orderId.trim().replace(/^#/, '');
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(cleanId)) {
    return null;
  }
  const path = `order_tracking/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'order_tracking', cleanId));
    if (snap.exists()) {
      return snap.data() as OrderTrackingInfo;
    }
    const upperId = cleanId.toUpperCase();
    if (upperId !== cleanId) {
      const upperSnap = await getDoc(doc(db, 'order_tracking', upperId));
      if (upperSnap.exists()) {
        return upperSnap.data() as OrderTrackingInfo;
      }
    }
    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeOrderTracking(
  orderId: string,
  onData: (tracking: OrderTrackingInfo | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const cleanId = orderId.trim().replace(/^#/, '');
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(cleanId)) {
    onData(null);
    return () => {};
  }

  const upperId = cleanId.toUpperCase();
  let unsubFallback: (() => void) | null = null;
  let active = true;

  const primaryPath = `order_tracking/${cleanId}`;
  const unsubPrimary = onSnapshot(
    doc(db, 'order_tracking', cleanId),
    (snapshot) => {
      if (!active) return;
      if (snapshot.exists()) {
        if (unsubFallback) {
          unsubFallback();
          unsubFallback = null;
        }
        onData(snapshot.data() as OrderTrackingInfo);
        return;
      }

      if (upperId !== cleanId && !unsubFallback) {
        const fallbackPath = `order_tracking/${upperId}`;
        unsubFallback = onSnapshot(
          doc(db, 'order_tracking', upperId),
          (fallbackSnap) => {
            if (!active) return;
            onData(fallbackSnap.exists() ? (fallbackSnap.data() as OrderTrackingInfo) : null);
          },
          (error) => {
            if (!active) return;
            if (onError) onError(error);
            else handleFirestoreError(error, OperationType.GET, fallbackPath);
          }
        );
      } else if (upperId === cleanId) {
        onData(null);
      }
    },
    (error) => {
      if (!active) return;
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, primaryPath);
    }
  );

  return () => {
    active = false;
    unsubPrimary();
    if (unsubFallback) unsubFallback();
  };
}

export async function createPriceAlert(params: {
  productId: string;
  productName: string;
  email: string;
  baselinePrice: number;
}): Promise<string> {
  const safeId = `pa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
  const safeProductId = params.productId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const path = `price_alerts/${safeId}`;
  try {
    const currentUid = auth.currentUser?.uid;
    const payload = stripUndefined({
      id: safeId,
      productId: safeProductId,
      productName: truncateStr(params.productName, 160) || 'Robotics Component',
      email: truncateStr(params.email.toLowerCase(), 120) || '',
      userId: currentUid ? truncateStr(currentUid, 128) : undefined,
      baselinePrice: clampNum(Number(params.baselinePrice) || 0, 0, 5000000),
      status: 'Active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'price_alerts', safeId), payload);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribePriceAlerts(
  onData: (alerts: PriceAlert[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'price_alerts';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as PriceAlert);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markPriceAlertNotified(alertId: string, newPrice: number): Promise<void> {
  const path = `price_alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'price_alerts', alertId), {
      status: 'Notified',
      notifiedPrice: clampNum(Number(newPrice) || 0, 0, 5000000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePriceAlert(alertId: string): Promise<void> {
  const path = `price_alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'price_alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createRestockAlert(params: {
  productId: string;
  productName: string;
  email: string;
}): Promise<string> {
  const safeId = `ra-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`.slice(0, 64);
  const safeProductId = params.productId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const path = `restock_alerts/${safeId}`;
  try {
    const currentUid = auth.currentUser?.uid;
    const payload = stripUndefined({
      id: safeId,
      productId: safeProductId,
      productName: truncateStr(params.productName, 160) || 'Robotics Component',
      email: truncateStr(params.email.trim().toLowerCase(), 120) || '',
      userId: currentUid ? truncateStr(currentUid, 128) : undefined,
      status: 'Active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'restock_alerts', safeId), payload);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeRestockAlerts(
  onData: (alerts: RestockAlert[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'restock_alerts';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as RestockAlert);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function markRestockAlertNotified(alertId: string): Promise<void> {
  const path = `restock_alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'restock_alerts', alertId), {
      status: 'Notified',
      notifiedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteRestockAlert(alertId: string): Promise<void> {
  const path = `restock_alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'restock_alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function recordVisitorLog(
  entry: Omit<VisitorLog, 'id' | 'createdAt'> & { id?: string }
): Promise<string> {
  const rawId =
    entry.id ||
    `vis-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const safeSessionId =
    (entry.sessionId || `sid-${Date.now().toString(36)}`)
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 64) || `sid-${Date.now().toString(36)}`;
  const path = `visitor_logs/${safeId}`;

  try {
    const currentUid = auth.currentUser?.uid;
    const validLat =
      typeof entry.latitude === 'number' &&
      Number.isFinite(entry.latitude) &&
      entry.latitude >= -90 &&
      entry.latitude <= 90
        ? Number(entry.latitude.toFixed(6))
        : undefined;
    const validLon =
      typeof entry.longitude === 'number' &&
      Number.isFinite(entry.longitude) &&
      entry.longitude >= -180 &&
      entry.longitude <= 180
        ? Number(entry.longitude.toFixed(6))
        : undefined;
    const validOpLat =
      typeof entry.operatorLatitude === 'number' &&
      Number.isFinite(entry.operatorLatitude) &&
      entry.operatorLatitude >= -90 &&
      entry.operatorLatitude <= 90
        ? Number(entry.operatorLatitude.toFixed(6))
        : undefined;
    const validOpLon =
      typeof entry.operatorLongitude === 'number' &&
      Number.isFinite(entry.operatorLongitude) &&
      entry.operatorLongitude >= -180 &&
      entry.operatorLongitude <= 180
        ? Number(entry.operatorLongitude.toFixed(6))
        : undefined;
    const validGpsAccuracy =
      typeof entry.gpsAccuracyMeters === 'number' &&
      Number.isFinite(entry.gpsAccuracyMeters) &&
      entry.gpsAccuracyMeters >= 0 &&
      entry.gpsAccuracyMeters <= 100000
        ? Math.round(entry.gpsAccuracyMeters)
        : undefined;

    const payload = stripUndefined({
      id: safeId,
      sessionId: safeSessionId,
      ip: truncateStr(entry.ip, 64) || 'Unavailable',
      ipType: truncateStr(entry.ipType, 16) || undefined,
      area: truncateStr(entry.area, 160) || 'Location Pending',
      city: truncateStr(entry.city, 100) || undefined,
      region: truncateStr(entry.region, 100) || undefined,
      country: truncateStr(entry.country, 100) || 'Unknown',
      countryCode: truncateStr(entry.countryCode, 8) || undefined,
      postal: truncateStr(entry.postal, 24) || undefined,
      isp: truncateStr(entry.isp, 140) || undefined,
      operatorArea: truncateStr(entry.operatorArea, 160) || undefined,
      operatorLatitude: validOpLat,
      operatorLongitude: validOpLon,
      latitude: validLat,
      longitude: validLon,
      gpsAccuracyMeters: validGpsAccuracy,
      locationAccuracy: entry.locationAccuracy === 'GPS' ? 'GPS' : 'IP',
      timezone: truncateStr(entry.timezone, 80) || undefined,
      localTime: truncateStr(entry.localTime, 80) || undefined,
      platform: entry.platform === 'PWA App' ? 'PWA App' : 'Web',
      deviceType:
        entry.deviceType === 'Mobile' || entry.deviceType === 'Tablet'
          ? entry.deviceType
          : 'Desktop',
      browser: truncateStr(entry.browser, 60) || undefined,
      os: truncateStr(entry.os, 60) || undefined,
      screenSize: truncateStr(entry.screenSize, 32) || undefined,
      pagePath: truncateStr(entry.pagePath, 200) || '/',
      referrer: truncateStr(entry.referrer, 240) || undefined,
      userId: currentUid ? truncateStr(currentUid, 128) : undefined,
      userEmail: currentUid && entry.userEmail ? truncateStr(entry.userEmail, 120) : undefined,
      userPhone: currentUid && entry.userPhone ? truncateStr(entry.userPhone, 40) : undefined,
      userName: currentUid && entry.userName ? truncateStr(entry.userName, 120) : undefined,
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'visitor_logs', safeId), payload);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeVisitorLogs(
  onData: (logs: VisitorLog[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'visitor_logs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as VisitorLog);
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function deleteVisitorLog(logId: string): Promise<void> {
  const path = `visitor_logs/${logId}`;
  try {
    await deleteDoc(doc(db, 'visitor_logs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearVisitorLogs(logIds: string[]): Promise<void> {
  if (logIds.length === 0) return;
  const path = 'visitor_logs';
  try {
    const chunkSize = 400;
    for (let i = 0; i < logIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      const chunk = logIds.slice(i, i + chunkSize);
      for (const id of chunk) {
        batch.delete(doc(db, 'visitor_logs', id));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeUserGiftCards(
  userId: string,
  onData: (cards: GiftCardReward[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  const path = 'gift_cards';
  const q = query(collection(db, path), where('userId', '==', safeUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as GiftCardReward);
      list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function ensureCustomerRewardBalance(userId: string): Promise<void> {
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (!safeUid || auth.currentUser?.uid !== safeUid) return;
  const path = `customer_reward_balances/${safeUid}`;
  try {
    const ref = doc(db, 'customer_reward_balances', safeUid);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        userId: safeUid,
        availablePoints: 0,
        pendingPoints: 0,
        lifetimeEarned: 0,
        lifetimeRedeemed: 0,
        conversionPointsPerBdt: CONVERSION_POINTS_PER_BDT,
        tierName: 'Circuit Starter',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    console.warn('Reward wallet bootstrap skipped:', error);
  }
}

export function subscribeCustomerRewardBalance(
  userId: string,
  onData: (balance: CustomerRewardBalance | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  const path = `customer_reward_balances/${safeUid}`;
  return onSnapshot(
    doc(db, 'customer_reward_balances', safeUid),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(snapshot.data() as CustomerRewardBalance);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeCustomerRewardTransactions(
  userId: string,
  onData: (txs: RewardTransaction[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeUid = userId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  const path = 'reward_transactions';
  const q = query(collection(db, path), where('userId', '==', safeUid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as RewardTransaction);
      list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

// =============================================================================
// PRODUCT REVIEWS & BUILD PHOTOS
// =============================================================================
export function subscribeProductReviews(
  productId: string,
  onData: (reviews: ProductReview[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const safeProductId = productId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
  const path = 'product_reviews';
  const q = query(collection(db, path), where('productId', '==', safeProductId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as ProductReview);
      list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAllProductReviews(
  onData: (reviews: ProductReview[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'product_reviews';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as ProductReview));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function submitProductReview(input: {
  productId: string;
  authorName: string;
  rating: number;
  title: string;
  comment: string;
  buildPhotoUrl?: string;
  verifiedPurchase: boolean;
}): Promise<string> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid) {
    throw new Error('Please sign in to submit a hardware review.');
  }
  const safeId = `rev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const path = `product_reviews/${safeId}`;
  try {
    const cleanPhoto = sanitizeSafeImageUrl(input.buildPhotoUrl, 280000);

    const payload = stripUndefined({
      id: safeId,
      productId: input.productId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64),
      userId: currentUid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128),
      authorName: truncateStr(input.authorName.trim() || 'Maker', 80),
      rating: Math.max(1, Math.min(5, Math.round(input.rating))),
      title: truncateStr(input.title.trim(), 120),
      comment: truncateStr(input.comment.trim(), 800),
      buildPhotoUrl: cleanPhoto,
      verifiedPurchase: Boolean(input.verifiedPurchase),
      createdAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'product_reviews', safeId), payload);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteProductReview(reviewId: string): Promise<void> {
  const path = `product_reviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'product_reviews', reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// =============================================================================
// 3D PRINTING & CUSTOM PCB FABRICATION QUOTES
// =============================================================================
export async function submitFabQuote(input: {
  quoteType: FabQuoteType;
  customerName: string;
  phone: string;
  email?: string;
  institution?: string;
  specSummary: string;
  estimatedBdt: number;
  materialOrLayers: string;
  fileLink?: string;
  notes?: string;
}): Promise<string> {
  const safeId = `fab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `fab_quotes/${safeId}`;
  try {
    const currentUid = auth.currentUser?.uid;
    const rawFileLink = input.fileLink?.trim();
    if (rawFileLink && !isSafeHttpUrl(rawFileLink)) {
      throw new Error('File link must start with https:// or http://.');
    }
    const safeFileLink = rawFileLink ? truncateStr(rawFileLink, 400) : undefined;
    const payload = stripUndefined({
      id: safeId,
      quoteType: input.quoteType,
      userId: currentUid ? currentUid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128) : undefined,
      customerName: truncateStr(input.customerName.trim(), 120),
      phone: truncateStr(input.phone.trim(), 30),
      email: input.email?.trim() ? truncateStr(input.email.trim(), 120) : undefined,
      institution: input.institution?.trim() ? truncateStr(input.institution.trim(), 120) : undefined,
      specSummary: truncateStr(input.specSummary.trim(), 300),
      estimatedBdt: Math.max(50, Math.min(1000000, Math.round(input.estimatedBdt))),
      materialOrLayers: truncateStr(input.materialOrLayers.trim(), 80),
      fileLink: safeFileLink,
      notes: input.notes?.trim() ? truncateStr(input.notes.trim(), 500) : undefined,
      status: 'Pending' as FabQuoteStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'fab_quotes', safeId), payload);
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeFabQuotes(
  onData: (quotes: FabQuoteRequest[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'fab_quotes';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(120));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => d.data() as FabQuoteRequest));
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function updateFabQuoteStatus(
  quoteId: string,
  updates: { status: FabQuoteStatus; estimatedBdt?: number; notes?: string }
): Promise<void> {
  const path = `fab_quotes/${quoteId}`;
  try {
    const payload = stripUndefined({
      status: updates.status,
      estimatedBdt: updates.estimatedBdt !== undefined ? Math.max(50, Math.round(updates.estimatedBdt)) : undefined,
      notes: updates.notes !== undefined ? truncateStr(updates.notes.trim(), 500) : undefined,
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'fab_quotes', quoteId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFabQuote(quoteId: string): Promise<void> {
  const path = `fab_quotes/${quoteId}`;
  try {
    await deleteDoc(doc(db, 'fab_quotes', quoteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export const SPIN_MAX_PER_MONTH = 2;
export const SPIN_COOLDOWN_DAYS = 15;
export const SPIN_COOLDOWN_MS = SPIN_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
export const SPIN_WIN_PROBABILITY = 0.01; // 1% win rate (very rare), 99% Nothing/None

export function getDhakaYearMonth(ms = Date.now()): { year: number; month: number } {
  const bdDate = new Date(ms + 6 * 60 * 60 * 1000);
  return {
    year: bdDate.getUTCFullYear(),
    month: bdDate.getUTCMonth() + 1,
  };
}

export function spinTimestampToMillis(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Date) return val.getTime();
  if (
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'object' && 'seconds' in val) {
    const sec = Number((val as { seconds: unknown }).seconds);
    if (Number.isFinite(sec)) return sec * 1000;
  }
  return 0;
}

export interface SpinQuotaStatus {
  spinsUsedThisMonth: number;
  remainingThisMonth: number;
  lastSpinAtMs: number;
  cooldownEndsAtMs: number;
  cooldownRemainingMs: number;
  canSpinNow: boolean;
  blockReason: 'cooldown' | 'monthly_limit' | null;
}

export function getSpinQuotaStatus(
  spinState: SpinState | null | undefined,
  nowMs = Date.now()
): SpinQuotaStatus {
  const { year, month } = getDhakaYearMonth(nowMs);
  if (!spinState) {
    return {
      spinsUsedThisMonth: 0,
      remainingThisMonth: SPIN_MAX_PER_MONTH,
      lastSpinAtMs: 0,
      cooldownEndsAtMs: 0,
      cooldownRemainingMs: 0,
      canSpinNow: true,
      blockReason: null,
    };
  }

  const sameMonth = spinState.year === year && spinState.month === month;
  const spinsUsedThisMonth = sameMonth ? Math.min(SPIN_MAX_PER_MONTH, Math.max(0, spinState.spinsThisMonth)) : 0;
  const remainingThisMonth = Math.max(0, SPIN_MAX_PER_MONTH - spinsUsedThisMonth);
  const lastSpinAtMs = spinTimestampToMillis(spinState.lastSpinAt);
  const cooldownEndsAtMs = lastSpinAtMs > 0 ? lastSpinAtMs + SPIN_COOLDOWN_MS : 0;
  const cooldownRemainingMs = Math.max(0, cooldownEndsAtMs - nowMs);

  let blockReason: SpinQuotaStatus['blockReason'] = null;
  if (spinsUsedThisMonth >= SPIN_MAX_PER_MONTH) {
    blockReason = 'monthly_limit';
  } else if (cooldownRemainingMs > 0) {
    blockReason = 'cooldown';
  }

  return {
    spinsUsedThisMonth,
    remainingThisMonth,
    lastSpinAtMs,
    cooldownEndsAtMs,
    cooldownRemainingMs,
    canSpinNow: blockReason === null,
    blockReason,
  };
}

export function getPromoComparisonValue(promo: PromoCode, referenceSubtotal = 1000): number {
  if (promo.discountType === 'flat') {
    return Math.max(0, Number(promo.discountValue) || 0);
  }
  const raw = (referenceSubtotal * Math.max(0, Number(promo.discountValue) || 0)) / 100;
  return promo.maxDiscountAmount && promo.maxDiscountAmount > 0
    ? Math.min(raw, promo.maxDiscountAmount)
    : raw;
}

export function pickLowestDiscountPromo(promos: PromoCode[]): PromoCode | null {
  const active = promos.filter((p) => p.active);
  if (active.length === 0) return null;
  const sorted = [...active].sort((a, b) => {
    const diff = getPromoComparisonValue(a) - getPromoComparisonValue(b);
    if (diff !== 0) return diff;
    if (a.discountValue !== b.discountValue) return a.discountValue - b.discountValue;
    return a.code.localeCompare(b.code);
  });
  return sorted[0];
}

export function pickRandomSpinPromo(promos: PromoCode[]): PromoCode | null {
  const active = promos.filter((p) => p.active);
  if (active.length === 0) return null;
  const idx = Math.floor(secureRandomFloat() * active.length);
  return active[Math.min(active.length - 1, Math.max(0, idx))];
}

export function pickWeightedSpinPromo(promos: PromoCode[]): PromoCode | null {
  return pickRandomSpinPromo(promos);
}

function secureRandomFloat(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  }
  return Math.random();
}

function generatePersonalSpinVoucherCode(sourcePromoCode: string): string {
  const cleanBase = normalizePromoCodeString(sourcePromoCode).slice(0, 10) || 'OFFER';
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i++) {
      suffix += alphabet[bytes[i] % alphabet.length];
    }
  } else {
    for (let i = 0; i < 6; i++) {
      suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
  }
  return `SPN-${cleanBase}-${suffix}`.slice(0, 32);
}

export function subscribeUserSpinState(
  userId: string,
  onData: (state: SpinState | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `spin_states/${userId}`;
  return onSnapshot(
    doc(db, 'spin_states', userId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as SpinState) : null);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeUserSpinVouchers(
  userId: string,
  onData: (vouchers: SpinVoucher[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = 'spin_vouchers';
  const q = query(collection(db, path), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => d.data() as SpinVoucher);
      list.sort(
        (a, b) =>
          Number(a.redeemed) - Number(b.redeemed) ||
          spinTimestampToMillis(b.createdAt) - spinTimestampToMillis(a.createdAt)
      );
      onData(list);
    },
    (error) => {
      if (onError) onError(error);
      else handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export interface ExecuteSpinResult {
  won: boolean;
  wonPromo?: PromoCode;
  voucher?: SpinVoucher;
  spinsThisMonth: number;
  year: number;
  month: number;
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid) return false;
  if (isPrimaryAdminUser(currentUser)) return true;
  if (!currentUser.email || !currentUser.emailVerified) return false;
  try {
    const safeUid = currentUser.uid.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
    const snap = await getDoc(doc(db, 'admins', safeUid));
    if (!snap.exists()) return false;
    const rec = snap.data() as AdminUser;
    return rec.active === true && rec.email.toLowerCase() === currentUser.email.toLowerCase();
  } catch {
    return false;
  }
}

export async function executeOfferSpin(
  userId: string,
  activePromos: PromoCode[]
): Promise<ExecuteSpinResult> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== userId) {
    throw new Error('Please sign in to your account to spin the offer wheel.');
  }

  const adminBypass = await isCurrentUserAdmin();
  const stateRef = doc(db, 'spin_states', currentUid);
  const existingSnap = await getDoc(stateRef);
  const existingState = existingSnap.exists() ? (existingSnap.data() as SpinState) : null;
  const nowMs = Date.now();
  const status = getSpinQuotaStatus(existingState, nowMs);

  if (!adminBypass && !status.canSpinNow) {
    if (status.blockReason === 'monthly_limit') {
      throw new Error('Monthly spin limit reached (2 spins per month for this account).');
    }
    const daysLeft = Math.max(1, Math.ceil(status.cooldownRemainingMs / (24 * 60 * 60 * 1000)));
    throw new Error(`Next spin unlocks after the 15-day cooldown (${daysLeft} day(s) remaining).`);
  }

  const { year, month } = getDhakaYearMonth(nowMs);
  const sameMonth = existingState ? existingState.year === year && existingState.month === month : false;
  const currentSpinsThisMonth = sameMonth ? Math.max(0, existingState?.spinsThisMonth ?? 0) : 0;
  const nextSpinsThisMonth = adminBypass
    ? currentSpinsThisMonth + 1
    : status.spinsUsedThisMonth + 1;
  const nextTotalSpins = (existingState?.totalSpins ?? 0) + 1;

  // Very low win chance (1%); if won, reward is picked randomly from active promos
  const roll = secureRandomFloat();
  const wonPromo = roll < SPIN_WIN_PROBABILITY ? pickRandomSpinPromo(activePromos) : null;
  const won = Boolean(wonPromo);

  const batch = writeBatch(db);
  let mintedVoucher: SpinVoucher | undefined;

  if (won && wonPromo) {
    const voucherCode = generatePersonalSpinVoucherCode(wonPromo.code);
    const voucherDocPayload = stripUndefined({
      code: voucherCode,
      userId: truncateStr(currentUid, 128),
      sourcePromoCode: normalizePromoCodeString(wonPromo.code),
      discountType: wonPromo.discountType,
      discountValue: wonPromo.discountValue,
      minOrderAmount:
        wonPromo.minOrderAmount !== undefined && wonPromo.minOrderAmount > 0
          ? wonPromo.minOrderAmount
          : undefined,
      maxDiscountAmount:
        wonPromo.discountType === 'percent' &&
        wonPromo.maxDiscountAmount !== undefined &&
        wonPromo.maxDiscountAmount > 0
          ? wonPromo.maxDiscountAmount
          : undefined,
      description:
        truncateStr(
          `Spin reward (${wonPromo.code}) — valid once for this account only`,
          160
        ) || 'Single-use spin reward locked to your account',
      redeemed: false,
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'spin_vouchers', voucherCode), voucherDocPayload);
    mintedVoucher = {
      code: voucherCode,
      userId: currentUid,
      sourcePromoCode: normalizePromoCodeString(wonPromo.code),
      discountType: wonPromo.discountType,
      discountValue: wonPromo.discountValue,
      minOrderAmount: wonPromo.minOrderAmount,
      maxDiscountAmount: wonPromo.maxDiscountAmount,
      description: String(voucherDocPayload.description),
      redeemed: false,
      createdAt: new Date(nowMs),
    };
  }

  const nextStatePayload = stripUndefined({
    userId: truncateStr(currentUid, 128),
    year,
    month,
    spinsThisMonth: nextSpinsThisMonth,
    lastSpinAt: serverTimestamp(),
    lastOutcome: (won ? 'won' : 'nothing') as SpinOutcome,
    lastWonVoucherCode: mintedVoucher ? mintedVoucher.code : undefined,
    totalSpins: nextTotalSpins,
    updatedAt: serverTimestamp(),
  });

  if (existingState) {
    batch.set(stateRef, nextStatePayload);
  } else {
    batch.set(stateRef, nextStatePayload);
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `spin_states/${currentUid}`);
  }

  return {
    won,
    wonPromo: won && wonPromo ? wonPromo : undefined,
    voucher: mintedVoucher,
    spinsThisMonth: nextSpinsThisMonth,
    year,
    month,
  };
}

export async function checkSpinVoucherOwnershipStatus(
  code: string,
  userId: string
): Promise<'owned-valid' | 'owned-redeemed' | 'locked-or-invalid'> {
  const cleanCode = normalizePromoCodeString(code);
  if (!cleanCode || !userId) return 'locked-or-invalid';
  try {
    const snap = await getDoc(doc(db, 'spin_vouchers', cleanCode));
    if (!snap.exists()) return 'locked-or-invalid';
    const data = snap.data() as SpinVoucher;
    if (data.userId !== userId) return 'locked-or-invalid';
    return data.redeemed ? 'owned-redeemed' : 'owned-valid';
  } catch {
    return 'locked-or-invalid';
  }
}

