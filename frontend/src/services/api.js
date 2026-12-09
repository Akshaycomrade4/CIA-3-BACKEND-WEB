import { getIdToken } from './firebaseAuth';

const BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

async function request(path, options = {}) {
  const token = await getIdToken().catch(() => null);
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...options.headers,
  };

  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  // Encounters
  createEncounter: (data) => request('/encounter', { method: 'POST', body: JSON.stringify(data) }),
  getEncounter: (id) => request(`/encounter/${id}`),
  getQueue: (status = 'PENDING') => request(`/encounters?status=${status}`),
  updateEncounter: (id, data) => request(`/encounter/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  approveEncounter: (id) => request(`/encounter/${id}/approve`, { method: 'PATCH' }),
  getAuditTrail: (id) => request(`/encounter/${id}/audit`),
  getFHIR: (id) => request(`/encounter/${id}/fhir`),

  // Patient
  getPatientHistory: (phone) => request(`/patient/${phone}/history`),

  // Consent
  recordConsent: (data) => request('/consent', { method: 'POST', body: JSON.stringify(data) }),

  // Analytics & Config
  getAnalytics: () => request('/analytics'),
  getConfig: () => request('/config'),

  // Demo
  getScenarios: () => request('/demo/scenarios'),
  loadScenario: (id) => request(`/demo/load/${id}`, { method: 'POST' }),
  resetDemo: () => request('/demo/reset', { method: 'POST' }),

  // Firebase Auth & Cloud Sync
  getFirebaseStatus: () => request('/firebase/status'),
  getAuthMe: () => request('/auth/me'),
  getBackendProfile: () => request('/auth/profile'),
  updateBackendProfile: (data) => request('/auth/profile', { method: 'PUT', body: JSON.stringify(data) }),
  syncEncounterToFirebase: (id) => request(`/firebase/sync-encounter/${id}`, { method: 'POST' }),
};
