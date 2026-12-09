import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, firebaseInitError } from '../config/firebase';

const AUTH_ERROR_MESSAGES = {
  'auth/email-already-in-use': 'An account with this email already exists.',
  'auth/invalid-email': 'Please enter a valid email address.',
  'auth/invalid-credential': 'Invalid email or password.',
  'auth/user-not-found': 'No account was found with that email.',
  'auth/wrong-password': 'Incorrect password. Please try again.',
  'auth/weak-password': 'Password must be at least 6 characters long.',
  'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
  'auth/popup-closed-by-user': 'Google sign-in popup was closed before completion.',
  'auth/operation-not-allowed': 'This sign-in provider is not enabled in Firebase Console.',
  'auth/network-request-failed': 'Network error. Please check your internet connection.',
};

function ensureAuth() {
  if (!auth) {
    throw new Error(firebaseInitError || 'Firebase Authentication is not configured.');
  }
  return auth;
}

export function formatAuthError(error) {
  if (!error) return 'Authentication failed.';
  if (error.code && AUTH_ERROR_MESSAGES[error.code]) {
    return AUTH_ERROR_MESSAGES[error.code];
  }
  return error.message || 'Authentication failed.';
}

export async function registerWithEmail(email, password, displayName = '') {
  const firebaseAuth = ensureAuth();
  await setPersistence(firebaseAuth, browserLocalPersistence);
  const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
  const cleanName = displayName.trim();
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName });
  }
  return credential.user;
}

export async function loginWithEmail(email, password) {
  const firebaseAuth = ensureAuth();
  await setPersistence(firebaseAuth, browserLocalPersistence);
  const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  return credential.user;
}

export async function loginWithGoogle() {
  const firebaseAuth = ensureAuth();
  await setPersistence(firebaseAuth, browserLocalPersistence);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const credential = await signInWithPopup(firebaseAuth, provider);
  return credential.user;
}

export async function logout() {
  const firebaseAuth = ensureAuth();
  await signOut(firebaseAuth);
}

export async function resetPassword(email) {
  const firebaseAuth = ensureAuth();
  await sendPasswordResetEmail(firebaseAuth, email.trim());
}

export function getCurrentUser() {
  return auth ? auth.currentUser : null;
}

export async function getIdToken(forceRefresh = false) {
  if (!auth || !auth.currentUser) {
    return null;
  }
  return auth.currentUser.getIdToken(forceRefresh);
}

export function subscribeToAuthState(callback) {
  if (!auth) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(auth, callback);
}
