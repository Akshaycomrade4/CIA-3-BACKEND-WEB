import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, firebaseInitError } from '../config/firebase';

function ensureFirestore() {
  if (!db) {
    throw new Error(firebaseInitError || 'Cloud Firestore is not configured.');
  }
  return db;
}

export async function createDocument(collectionPath, data, docId = null) {
  const firestore = ensureFirestore();
  const payload = {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (docId) {
    const docRef = doc(firestore, collectionPath, docId);
    await setDoc(docRef, payload);
    return { id: docId, ...data };
  }

  const colRef = collection(firestore, collectionPath);
  const createdRef = await addDoc(colRef, payload);
  return { id: createdRef.id, ...data };
}

export async function getDocument(collectionPath, docId) {
  const firestore = ensureFirestore();
  const docRef = doc(firestore, collectionPath, docId);
  const snap = await getDoc(docRef);
  if (!snap.exists()) {
    return null;
  }
  return { id: snap.id, ...snap.data() };
}

export async function updateDocument(collectionPath, docId, updates) {
  const firestore = ensureFirestore();
  const docRef = doc(firestore, collectionPath, docId);
  await updateDoc(docRef, {
    ...updates,
    updatedAt: serverTimestamp(),
  });
  return { id: docId, ...updates };
}

export async function deleteDocument(collectionPath, docId) {
  const firestore = ensureFirestore();
  const docRef = doc(firestore, collectionPath, docId);
  await deleteDoc(docRef);
  return true;
}

export async function queryDocuments(
  collectionPath,
  { filters = [], orderByField = null, orderDirection = 'desc', maxResults = 50 } = {}
) {
  const firestore = ensureFirestore();
  const constraints = [];

  for (const [field, op, value] of filters) {
    constraints.push(where(field, op, value));
  }
  if (orderByField) {
    constraints.push(orderBy(orderByField, orderDirection));
  }
  if (maxResults) {
    constraints.push(limit(maxResults));
  }

  const colRef = collection(firestore, collectionPath);
  const q = constraints.length > 0 ? query(colRef, ...constraints) : colRef;
  const snapshot = await getDocs(q);
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
}

// ─── App-Specific Firestore Helpers ────────────────────────────────

export async function ensureUserProfile(user) {
  if (!user || !db) return null;
  const existing = await getDocument('users', user.uid);
  if (existing) return existing;

  return createDocument(
    'users',
    {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || '',
      phone: '',
      preferredLanguage: 'en',
      role: 'patient',
    },
    user.uid
  );
}

export async function getUserProfile(uid) {
  return getDocument('users', uid);
}

export async function updateUserProfile(uid, updates) {
  const safeUpdates = {};
  for (const field of ['displayName', 'phone', 'preferredLanguage']) {
    if (field in updates && typeof updates[field] === 'string') {
      safeUpdates[field] = updates[field].trim();
    }
  }
  const existing = await getDocument('users', uid);
  if (!existing) {
    return createDocument('users', { uid, role: 'patient', ...safeUpdates }, uid);
  }
  return updateDocument('users', uid, safeUpdates);
}

export async function createPatientNote(uid, note) {
  return createDocument(`users/${uid}/notes`, {
    ownerUid: uid,
    title: String(note.title || '').trim(),
    content: String(note.content || '').trim(),
    encounterId: note.encounterId ?? null,
  });
}

export async function getPatientNotes(uid) {
  return queryDocuments(`users/${uid}/notes`, {
    orderByField: 'createdAt',
    orderDirection: 'desc',
    maxResults: 25,
  });
}

export async function deletePatientNote(uid, noteId) {
  return deleteDocument(`users/${uid}/notes`, noteId);
}

export async function saveAttachmentMetadata(uid, metadata) {
  return createDocument(`users/${uid}/attachments`, {
    ownerUid: uid,
    fileName: metadata.fileName,
    storagePath: metadata.storagePath,
    downloadUrl: metadata.downloadUrl,
    contentType: metadata.contentType,
    sizeBytes: metadata.sizeBytes,
    resourceType: metadata.resourceType || 'prescriptions',
    encounterId: metadata.encounterId ?? null,
  });
}

export async function getUserAttachments(uid) {
  return queryDocuments(`users/${uid}/attachments`, {
    orderByField: 'createdAt',
    orderDirection: 'desc',
    maxResults: 25,
  });
}

export async function deleteAttachmentMetadata(uid, attachmentId) {
  return deleteDocument(`users/${uid}/attachments`, attachmentId);
}
