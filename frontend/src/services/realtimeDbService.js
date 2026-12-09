import { get, onValue, ref, remove, set, update } from 'firebase/database';
import { firebaseInitError, realtimeDb } from '../config/firebase';

function ensureRealtimeDb() {
  if (!realtimeDb) {
    throw new Error(firebaseInitError || 'Firebase Realtime Database is not configured.');
  }
  return realtimeDb;
}

export async function writeRealtimeData(path, data) {
  const rtdb = ensureRealtimeDb();
  await set(ref(rtdb, path), data);
  return data;
}

export async function updateRealtimeData(path, updates) {
  const rtdb = ensureRealtimeDb();
  await update(ref(rtdb, path), updates);
  return updates;
}

export async function readRealtimeData(path) {
  const rtdb = ensureRealtimeDb();
  const snapshot = await get(ref(rtdb, path));
  return snapshot.exists() ? snapshot.val() : null;
}

export function subscribeToRealtimeData(path, onUpdate, onError) {
  if (!realtimeDb) {
    return () => {};
  }
  const dbRef = ref(realtimeDb, path);
  const unsubscribe = onValue(
    dbRef,
    (snapshot) => {
      onUpdate(snapshot.exists() ? snapshot.val() : null);
    },
    (error) => {
      if (onError) {
        onError(error);
      }
    }
  );
  return unsubscribe;
}

export async function removeRealtimeData(path) {
  const rtdb = ensureRealtimeDb();
  await remove(ref(rtdb, path));
  return true;
}

// ─── Real-Time OPD Queue Synchronization ──────────────────────────

export async function publishLiveQueueEvent(encounter, updatedByUid = null) {
  if (!realtimeDb || !encounter?.id) return null;
  const payload = {
    encounterId: encounter.id,
    triageLevel: encounter.triage_level || 'LOW',
    status: encounter.status || 'PENDING',
    doctorApproved: Boolean(encounter.doctor_approved),
    updatedByUid,
    updatedAt: Date.now(),
  };
  await writeRealtimeData(`liveQueue/${encounter.id}`, payload);
  return payload;
}

export function subscribeToLiveQueue(onUpdate, onError) {
  return subscribeToRealtimeData(
    'liveQueue',
    (data) => {
      const items = data ? Object.values(data) : [];
      onUpdate(items);
    },
    onError
  );
}
