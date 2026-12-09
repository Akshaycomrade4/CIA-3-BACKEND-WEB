import React from 'react';
import { useAuth } from '../context/useAuth';
import AuthPanel from './AuthPanel';

export default function ProtectedRoute({ children, title, subtitle }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="center" style={{ minHeight: '60vh' }}>
        <div className="spin" style={{ width: '40px', height: '40px', border: '3px solid var(--border)', borderTop: '3px solid var(--blue)', borderRadius: '50%' }} />
      </div>
    );
  }

  if (!user) {
    return <AuthPanel title={title} subtitle={subtitle} />;
  }

  return children;
}
