import os
import sys
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
os.environ.setdefault(
    'DATABASE_URL',
    f"sqlite:///{os.path.join(tempfile.gettempdir(), 'codescribe_ci_test.db')}",
)

import app as backend_app  # noqa: E402
import firebase_admin as fb_module  # noqa: E402


class FirebaseIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.client = backend_app.app.test_client()
        self.client.post('/api/demo/reset')

    def test_firebase_status_endpoint_reports_non_secret_state(self):
        res = self.client.get('/api/firebase/status')
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertIn('initialized', body)
        self.assertIn('project_id', body)
        self.assertIn('credentials_file_present', body)
        self.assertNotIn('private_key', str(body))

    def test_auth_me_rejects_missing_and_malformed_headers(self):
        missing = self.client.get('/api/auth/me')
        self.assertEqual(missing.status_code, 401)
        self.assertIn('Missing Bearer token', missing.get_json()['error'])

        bad_scheme = self.client.get('/api/auth/me', headers={'Authorization': 'Basic abc123'})
        self.assertEqual(bad_scheme.status_code, 401)

        empty_bearer = self.client.get('/api/auth/me', headers={'Authorization': 'Bearer   '})
        self.assertEqual(empty_bearer.status_code, 401)

    def test_auth_me_returns_503_when_admin_sdk_unconfigured(self):
        with patch.object(fb_module, 'init_firebase_admin', return_value=None):
            res = self.client.get('/api/auth/me', headers={'Authorization': 'Bearer dummy.token'})
            self.assertEqual(res.status_code, 503)

    def test_auth_me_rejects_expired_and_invalid_tokens(self):
        fake_app = object()
        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app):
            expired_err = fb_module.fb_auth.ExpiredIdTokenError('expired', Exception('expired'))
            with patch.object(fb_module.fb_auth, 'verify_id_token', side_effect=expired_err):
                res = self.client.get('/api/auth/me', headers={'Authorization': 'Bearer expired.jwt'})
                self.assertEqual(res.status_code, 401)
                self.assertIn('expired', res.get_json()['error'].lower())

            invalid_err = fb_module.fb_auth.InvalidIdTokenError('bad token')
            with patch.object(fb_module.fb_auth, 'verify_id_token', side_effect=invalid_err):
                res = self.client.get('/api/auth/me', headers={'Authorization': 'Bearer invalid.jwt'})
                self.assertEqual(res.status_code, 401)
                self.assertIn('invalid', res.get_json()['error'].lower())

    def test_auth_me_returns_verified_claims_from_token(self):
        fake_app = object()
        decoded = {
            'uid': 'uid_verified_123',
            'email': 'doctor@hospital.org',
            'email_verified': True,
            'name': 'Dr. Verified',
            'role': 'doctor',
            'firebase': {'sign_in_provider': 'password'},
        }
        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app), \
             patch.object(fb_module.fb_auth, 'verify_id_token', return_value=decoded):
            res = self.client.get(
                '/api/auth/me?uid=spoofed_uid&role=admin',
                headers={'Authorization': 'Bearer valid.jwt'},
            )
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertEqual(data['uid'], 'uid_verified_123')
            self.assertEqual(data['email'], 'doctor@hospital.org')
            self.assertEqual(data['role'], 'doctor')

    def test_role_enforcement_on_sync_encounter(self):
        created = self.client.post('/api/demo/load/scenario_1').get_json()['encounter']
        enc_id = created['id']
        fake_app = object()

        # Patient role must be forbidden (403)
        patient_claims = {'uid': 'p1', 'email': 'p1@example.com', 'role': 'patient'}
        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app), \
             patch.object(fb_module.fb_auth, 'verify_id_token', return_value=patient_claims), \
             patch.object(fb_module, '_enrich_role_from_firestore', side_effect=lambda u: u):
            res = self.client.post(
                f'/api/firebase/sync-encounter/{enc_id}',
                headers={'Authorization': 'Bearer patient.jwt'},
            )
            self.assertEqual(res.status_code, 403)

        # Doctor role succeeds and writes via Admin SDK Firestore + RTDB
        doctor_claims = {'uid': 'd1', 'email': 'doc@hospital.org', 'role': 'doctor'}
        mock_fs_client = MagicMock()
        mock_rtdb_ref = MagicMock()
        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app), \
             patch.object(fb_module.fb_auth, 'verify_id_token', return_value=doctor_claims), \
             patch('app.get_firestore_client', return_value=mock_fs_client), \
             patch('app.get_realtime_db_ref', return_value=mock_rtdb_ref):
            res = self.client.post(
                f'/api/firebase/sync-encounter/{enc_id}',
                headers={'Authorization': 'Bearer doctor.jwt'},
            )
            self.assertEqual(res.status_code, 200)
            body = res.get_json()
            self.assertTrue(body['synced'])
            self.assertEqual(body['summary']['syncedByUid'], 'd1')
            mock_fs_client.collection.assert_called_with('encounterSummaries')
            mock_rtdb_ref.set.assert_called_once()

    def test_profile_update_prevents_role_escalation(self):
        fake_app = object()
        patient_claims = {'uid': 'u_safe_1', 'email': 'u@example.com', 'role': 'patient'}
        stored_doc = {'uid': 'u_safe_1', 'email': 'u@example.com', 'role': 'patient', 'displayName': 'Asha'}

        mock_doc_ref = MagicMock()
        mock_doc_ref.get.side_effect = [
            SimpleNamespace(exists=True, to_dict=lambda: stored_doc),
            SimpleNamespace(exists=True, to_dict=lambda: {**stored_doc, 'displayName': 'Asha K'}),
        ]
        mock_fs = MagicMock()
        mock_fs.collection.return_value.document.return_value = mock_doc_ref

        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app), \
             patch.object(fb_module.fb_auth, 'verify_id_token', return_value=patient_claims), \
             patch('app.get_firestore_client', return_value=mock_fs):
            res = self.client.put(
                '/api/auth/profile',
                json={'displayName': 'Asha K', 'role': 'admin', 'uid': 'other_uid'},
                headers={'Authorization': 'Bearer valid.jwt'},
            )
            self.assertEqual(res.status_code, 200)
            written_payload = mock_doc_ref.set.call_args[0][0]
            self.assertNotIn('role', written_payload)
            self.assertNotIn('uid', written_payload)
            self.assertEqual(written_payload['displayName'], 'Asha K')

    def test_verified_token_actor_used_in_encounter_audit(self):
        created = self.client.post('/api/demo/load/scenario_1').get_json()['encounter']
        enc_id = created['id']
        fake_app = object()
        doctor_claims = {'uid': 'doc_99', 'email': 'real.doctor@hospital.org', 'role': 'doctor'}

        with patch.object(fb_module, 'init_firebase_admin', return_value=fake_app), \
             patch.object(fb_module.fb_auth, 'verify_id_token', return_value=doctor_claims):
            res = self.client.patch(
                f'/api/encounter/{enc_id}',
                json={'severity': 'Severe — 9/10', 'actor': 'Spoofed Actor'},
                headers={'Authorization': 'Bearer doctor.jwt'},
            )
            self.assertEqual(res.status_code, 200)

        audit = self.client.get(f'/api/encounter/{enc_id}/audit').get_json()
        self.assertEqual(audit[0]['actor'], 'real.doctor@hospital.org')

    def test_cors_allows_authorization_header(self):
        res = self.client.options(
            '/api/auth/me',
            headers={
                'Origin': 'http://localhost:5173',
                'Access-Control-Request-Method': 'GET',
                'Access-Control-Request-Headers': 'Authorization, Content-Type',
            },
        )
        self.assertIn(res.status_code, (200, 204))
        allow_headers = res.headers.get('Access-Control-Allow-Headers', '')
        self.assertIn('Authorization', allow_headers)


if __name__ == '__main__':
    unittest.main()
