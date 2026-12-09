import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/useAuth';
import { api } from '../services/api';
import {
  createPatientNote,
  deleteAttachmentMetadata,
  deletePatientNote,
  getPatientNotes,
  getUserAttachments,
  saveAttachmentMetadata,
  updateUserProfile,
} from '../services/firestoreService';
import { deleteStoredFile, uploadUserFile } from '../services/storageService';

export default function AccountPanel() {
  const { user, profile, backendUser, logout, refreshProfile } = useAuth();
  const [draft, setDraft] = useState({});
  const [profileStatus, setProfileStatus] = useState('');

  const [notes, setNotes] = useState([]);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [notesError, setNotesError] = useState('');

  const [attachments, setAttachments] = useState([]);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [storageError, setStorageError] = useState('');

  const [backendStatus, setBackendStatus] = useState(null);

  const displayName = draft.displayName ?? (profile?.displayName || user?.displayName || '');
  const phone = draft.phone ?? (profile?.phone || '');
  const preferredLanguage = draft.preferredLanguage ?? (profile?.preferredLanguage || 'en');

  useEffect(() => {
    if (!user?.uid) return undefined;
    let active = true;

    Promise.all([getPatientNotes(user.uid), getUserAttachments(user.uid)])
      .then(([userNotes, userFiles]) => {
        if (!active) return;
        setNotes(userNotes);
        setAttachments(userFiles);
        setNotesError('');
        setStorageError('');
      })
      .catch((err) => {
        if (!active) return;
        setNotesError(err.message);
      });

    api.getFirebaseStatus()
      .then((status) => {
        if (active) setBackendStatus(status);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [user?.uid]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!user) return;
    setProfileStatus('Saving...');
    try {
      await updateUserProfile(user.uid, { displayName, phone, preferredLanguage });
      await refreshProfile();
      setDraft({});
      setProfileStatus('Profile saved to Firestore.');
    } catch (err) {
      setProfileStatus(`Error: ${err.message}`);
    }
  };

  const handleCreateNote = async (e) => {
    e.preventDefault();
    if (!user || !noteTitle.trim() || !noteContent.trim()) return;
    setNotesError('');
    try {
      await createPatientNote(user.uid, { title: noteTitle, content: noteContent });
      setNoteTitle('');
      setNoteContent('');
      setNotes(await getPatientNotes(user.uid));
    } catch (err) {
      setNotesError(err.message);
    }
  };

  const handleDeleteNote = async (noteId) => {
    if (!user) return;
    try {
      await deletePatientNote(user.uid, noteId);
      setNotes((prev) => prev.filter((n) => n.id !== noteId));
    } catch (err) {
      setNotesError(err.message);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setStorageError('');
    setUploading(true);
    setUploadProgress(0);
    try {
      const uploaded = await uploadUserFile(user.uid, 'documents', file, {
        onProgress: setUploadProgress,
      });
      await saveAttachmentMetadata(user.uid, { ...uploaded, resourceType: 'documents' });
      setAttachments(await getUserAttachments(user.uid));
    } catch (err) {
      setStorageError(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteAttachment = async (item) => {
    if (!user) return;
    setStorageError('');
    try {
      await deleteStoredFile(item.storagePath, user.uid);
      await deleteAttachmentMetadata(user.uid, item.id);
      setAttachments((prev) => prev.filter((a) => a.id !== item.id));
    } catch (err) {
      setStorageError(err.message);
    }
  };

  if (!user) return null;

  return (
    <div className="container" style={{ padding: '2rem', maxWidth: '1100px' }}>
      <div className="glass-panel" style={{ padding: '2rem', marginBottom: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <span className="eyebrow" style={{ marginBottom: '0.4rem' }}>Authenticated Session</span>
          <h2 className="display-font" style={{ fontSize: '1.9rem', margin: 0 }}>{user.displayName || user.email}</h2>
          <p style={{ color: 'var(--text-dim)', marginTop: '0.35rem', fontSize: '0.92rem' }}>
            {user.email} · UID: <code>{user.uid}</code>
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <span className={`badge ${backendUser ? 'badge-verified' : 'badge-warning'}`}>
              {backendUser ? `Backend Verified (${backendUser.role})` : 'Backend Token Verification Pending Service Account'}
            </span>
            {backendStatus && (
              <span className={`badge ${backendStatus.initialized ? 'badge-info' : 'badge-warning'}`}>
                Admin SDK: {backendStatus.initialized ? 'Ready' : 'Not Configured'}
              </span>
            )}
          </div>
        </div>
        <button className="btn btn-crimson" onClick={logout}>Sign Out</button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1.5rem' }}>
        {/* Firestore User Profile */}
        <div className="glass-panel" style={{ padding: '1.75rem' }}>
          <h3 className="display-font" style={{ marginBottom: '1rem' }}>Firestore Profile</h3>
          <form onSubmit={handleSaveProfile} className="stack gap-3">
            <div>
              <label htmlFor="prof-name" style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.88rem' }}>Display Name</label>
              <input id="prof-name" className="input" value={displayName} onChange={(e) => setDraft((d) => ({ ...d, displayName: e.target.value }))} />
            </div>
            <div>
              <label htmlFor="prof-phone" style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.88rem' }}>Phone</label>
              <input id="prof-phone" className="input" value={phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} placeholder="10-digit number" />
            </div>
            <div>
              <label htmlFor="prof-lang" style={{ display: 'block', marginBottom: '0.35rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.88rem' }}>Preferred Language</label>
              <select id="prof-lang" className="input" value={preferredLanguage} onChange={(e) => setDraft((d) => ({ ...d, preferredLanguage: e.target.value }))}>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
                <option value="kn">ಕನ್ನಡ</option>
              </select>
            </div>
            <button type="submit" className="btn btn-blue">Save Profile</button>
            {profileStatus && <div style={{ fontSize: '0.88rem', color: 'var(--text-dim)' }}>{profileStatus}</div>}
          </form>
        </div>

        {/* Firestore Notes */}
        <div className="glass-panel" style={{ padding: '1.75rem' }}>
          <h3 className="display-font" style={{ marginBottom: '1rem' }}>Cloud Firestore Notes</h3>
          <form onSubmit={handleCreateNote} className="stack gap-2" style={{ marginBottom: '1rem' }}>
            <input className="input" placeholder="Note title" value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} required />
            <textarea className="input" rows="2" placeholder="Clinical or pre-visit note..." value={noteContent} onChange={(e) => setNoteContent(e.target.value)} required />
            <button type="submit" className="btn btn-emerald">Add Note</button>
          </form>
          {notesError && <p role="alert" style={{ color: 'var(--crimson)', fontSize: '0.88rem' }}>{notesError}</p>}
          <div className="stack gap-2">
            {notes.map((n) => (
              <div key={n.id} className="glass" style={{ padding: '0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem' }}>
                <div>
                  <strong>{n.title}</strong>
                  <p style={{ margin: '0.25rem 0 0', color: 'var(--text-dim)', fontSize: '0.88rem' }}>{n.content}</p>
                </div>
                <button className="btn btn-ghost" style={{ padding: '0.35rem 0.6rem', minHeight: 'auto' }} onClick={() => handleDeleteNote(n.id)}>Delete</button>
              </div>
            ))}
          </div>
        </div>

        {/* Firebase Storage Uploads */}
        <div className="glass-panel" style={{ padding: '1.75rem', gridColumn: '1 / -1' }}>
          <h3 className="display-font" style={{ marginBottom: '0.5rem' }}>Firebase Storage Documents</h3>
          <p style={{ color: 'var(--text-dim)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Upload JPG, PNG, WebP, or PDF files up to 5 MB into your private folder (<code>users/{user.uid}/documents/</code>).
          </p>
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={handleFileUpload} disabled={uploading} />
          {uploading && (
            <div style={{ marginTop: '0.75rem' }}>
              <div className="confidence-bar" style={{ maxWidth: '320px', height: '10px' }}>
                <div className="confidence-fill conf-high" style={{ width: `${uploadProgress}%` }} />
              </div>
              <small style={{ color: 'var(--text-dim)' }}>Uploading: {uploadProgress}%</small>
            </div>
          )}
          {storageError && <p role="alert" style={{ color: 'var(--crimson)', marginTop: '0.75rem' }}>{storageError}</p>}

          <div className="stack gap-2" style={{ marginTop: '1rem' }}>
            {attachments.map((item) => (
              <div key={item.id} className="glass" style={{ padding: '0.85rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <strong>{item.fileName}</strong>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    {item.contentType} · {Math.round((item.sizeBytes || 0) / 1024)} KB
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <a href={item.downloadUrl} target="_blank" rel="noreferrer" className="btn btn-ghost">Download</a>
                  <button className="btn btn-crimson" onClick={() => handleDeleteAttachment(item)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
