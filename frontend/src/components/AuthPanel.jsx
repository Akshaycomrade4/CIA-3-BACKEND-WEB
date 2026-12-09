import React, { useState } from 'react';
import { useAuth } from '../context/useAuth';
import { isFirebaseConfigured } from '../config/firebase';

export default function AuthPanel({ title = 'Sign in to CodeScribe AI', subtitle = 'Authenticate with Firebase to access clinical workspaces and cloud sync.' }) {
  const { login, register, signInWithGoogle, resetPassword, authError, clearError } = useAuth();
  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'reset'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setLocalError('');
    setSuccessMsg('');
    clearError();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLocalError('');
    setSuccessMsg('');
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email, password);
      } else if (mode === 'register') {
        if (password.length < 6) {
          setLocalError('Password must be at least 6 characters.');
          return;
        }
        await register(email, password, displayName);
      } else if (mode === 'reset') {
        await resetPassword(email);
        setSuccessMsg('Password reset email sent. Check your inbox.');
      }
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogle = async () => {
    setLocalError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setLocalError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const errorMessage = localError || authError;

  return (
    <div className="center slide-up" style={{ minHeight: '65vh', padding: '2rem 1rem' }}>
      <div className="glass-panel" style={{ maxWidth: '460px', width: '100%', padding: '2.5rem' }}>
        <div className="eyebrow">Firebase Authentication</div>
        <h2 className="display-font" style={{ fontSize: '1.85rem', marginBottom: '0.5rem' }}>{title}</h2>
        <p style={{ color: 'var(--text-dim)', marginBottom: '1.5rem', lineHeight: 1.5 }}>{subtitle}</p>

        {!isFirebaseConfigured && (
          <div role="alert" className="badge badge-danger" style={{ width: '100%', padding: '0.75rem', marginBottom: '1rem', textTransform: 'none', letterSpacing: 0 }}>
            Firebase environment variables are missing in frontend/.env.
          </div>
        )}

        {errorMessage && (
          <div role="alert" className="glass" style={{ padding: '0.85rem 1rem', marginBottom: '1rem', borderColor: 'rgba(159, 47, 61, 0.35)', background: '#feebed', color: '#9f2f3d', fontSize: '0.9rem', fontWeight: 600 }}>
            {errorMessage}
          </div>
        )}

        {successMsg && (
          <div role="status" className="glass" style={{ padding: '0.85rem 1rem', marginBottom: '1rem', borderColor: 'rgba(12, 107, 93, 0.35)', background: '#e7f6f2', color: '#0c6b5d', fontSize: '0.9rem', fontWeight: 600 }}>
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack gap-3">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.9rem' }}>Full Name</label>
              <input id="auth-name" className="input" type="text" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Dr. Ananya Rao" disabled={submitting} />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.9rem' }}>Email Address</label>
            <input id="auth-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@hospital.org" disabled={submitting} />
          </div>

          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-password" style={{ display: 'block', marginBottom: '0.4rem', color: 'var(--text-dim)', fontWeight: 600, fontSize: '0.9rem' }}>Password</label>
              <input id="auth-password" className="input" type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Minimum 6 characters" disabled={submitting} />
            </div>
          )}

          <button type="submit" className="btn btn-blue btn-lg" style={{ width: '100%', marginTop: '0.25rem' }} disabled={submitting || !isFirebaseConfigured}>
            {submitting
              ? 'Please wait…'
              : mode === 'login'
                ? 'Sign In'
                : mode === 'register'
                  ? 'Create Account'
                  : 'Send Reset Email'}
          </button>
        </form>

        {mode !== 'reset' && (
          <div style={{ marginTop: '1rem' }}>
            <button type="button" className="btn btn-ghost" style={{ width: '100%' }} onClick={handleGoogle} disabled={submitting || !isFirebaseConfigured}>
              Continue with Google
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--border)', fontSize: '0.88rem' }}>
          {mode === 'login' && (
            <>
              <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 0.75rem', minHeight: 'auto' }} onClick={() => switchMode('register')}>Create account</button>
              <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 0.75rem', minHeight: 'auto' }} onClick={() => switchMode('reset')}>Forgot password?</button>
            </>
          )}
          {mode !== 'login' && (
            <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 0.75rem', minHeight: 'auto' }} onClick={() => switchMode('login')}>← Back to sign in</button>
          )}
        </div>
      </div>
    </div>
  );
}
