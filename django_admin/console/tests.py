import os
import json
import hashlib
import io
from email.message import Message
from decimal import Decimal
from django.db import DatabaseError
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
from contextlib import nullcontext
from unittest.mock import patch

from django.conf import settings
from django.test import RequestFactory, SimpleTestCase, override_settings


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class AdminConsoleAccessTests(SimpleTestCase):
    def test_strict_content_security_policy_is_scoped_to_admin_routes(self):
        from console.security import ContentSecurityPolicyMiddleware
        from django.http import HttpResponse

        middleware = ContentSecurityPolicyMiddleware(lambda request: HttpResponse())

        admin_response = middleware(RequestFactory().get('/admin/login/'))
        public_response = middleware(RequestFactory().get('/'))

        self.assertIn("script-src 'self'", admin_response['Content-Security-Policy'])
        self.assertNotIn('Content-Security-Policy', public_response)

    def test_only_secure_document_preview_allows_same_origin_embedding(self):
        from console.security import ContentSecurityPolicyMiddleware
        from django.http import HttpResponse

        middleware = ContentSecurityPolicyMiddleware(lambda request: HttpResponse())

        preview = middleware(RequestFactory().get('/admin/identity-documents/42/'))
        dashboard = middleware(RequestFactory().get('/admin/'))

        self.assertIn("frame-ancestors 'self'", preview['Content-Security-Policy'])
        self.assertEqual(preview['X-Frame-Options'], 'SAMEORIGIN')
        self.assertIn("frame-ancestors 'none'", dashboard['Content-Security-Policy'])

    def authenticate_admin(self):
        with patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'}):
            with patch('console.views.load_founder_profile', return_value=None):
                with patch('console.views.bcrypt.checkpw', return_value=True):
                    return self.client.post('/admin/login/', {'username': 'founder', 'password': 'test-password'})

    @patch('console.views.execute')
    def test_audit_serializes_metadata_as_valid_json(self, execute):
        from console.views import audit

        audit('admin_setting_updated', 'app_setting', metadata={'key': 'contact_email'})

        serialized_metadata = execute.call_args.args[1][-1]
        self.assertEqual(json.loads(serialized_metadata), {'key': 'contact_email'})

    def test_dashboard_redirects_without_admin_session(self):
        response = self.client.get('/admin/')
        self.assertRedirects(response, '/admin/login/?next=/admin/', fetch_redirect_response=False)

    @patch('console.views.rows', return_value=[])
    @patch('console.views.scalar', return_value=0)
    def test_dashboard_is_not_cached_and_exposes_refresh_controls(self, scalar, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/')

        self.assertEqual(response.status_code, 200)
        self.assertIn('no-store', response['Cache-Control'])
        self.assertContains(response, 'id="refreshDashboard"')
        self.assertNotContains(response, 'marketplace/glass.css')
        self.assertContains(response, 'Agent approvals')
        policy = dict(
            directive.strip().split(' ', 1)
            for directive in response['Content-Security-Policy'].split(';')
            if directive.strip()
        )
        self.assertEqual(policy['script-src'], "'self'")
        self.assertEqual(policy['script-src-attr'], "'none'")
        self.assertIn('strict-origin-when-cross-origin', response['Referrer-Policy'])

    @patch('console.views.rows')
    @patch('console.views.scalar', return_value=1)
    def test_audit_dashboard_filters_and_displays_only_grouped_technical_alert_fields(self, scalar, rows):
        rows.side_effect = [
            [],
            [{
                'id': 12, 'alert_type': 'server_error', 'severity': 'high', 'source': 'api',
                'route_template': '/api/listings/:id', 'request_id': 'request-id-123',
                'summary': 'An API request failed with a server error.', 'status': 'acknowledged',
                'occurrence_count': 4, 'incident_count': 2, 'first_seen_at': '2026-10-12 10:00:00',
                'last_seen_at': '2026-10-12 10:15:00', 'acknowledged_at': '2026-10-12 10:16:00',
                'resolved_at': None,
            }],
        ]
        self.authenticate_admin()

        response = self.client.get(
            '/admin/?section=audit&alert_status=acknowledged&alert_severity=high&alert_source=api'
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Technical security alerts')
        self.assertContains(response, 'Administrative audit history')
        self.assertContains(response, 'An API request failed with a server error.')
        self.assertContains(response, 'Resolve')
        query, parameters = rows.call_args_list[1].args
        self.assertIn('FROM security_alerts WHERE status=%s AND severity=%s AND source=%s', query)
        self.assertEqual(parameters, ['acknowledged', 'high', 'api', 100, 0])

    def test_security_alert_acknowledgement_is_audited_and_uses_the_audit_permission(self):
        from console.views import action
        from django.contrib.messages.storage.fallback import FallbackStorage
        request = RequestFactory().post('/admin/action/security-alert-status/', {
            'section': 'audit', 'id': '12', 'status': 'acknowledged',
        })
        request.session = {'admin_authenticated': True, 'admin_is_founder': True}
        request._messages = FallbackStorage(request)

        with patch('console.views.rows', return_value=[{'id': 12, 'status': 'new'}]) as alert_rows, \
                patch('console.views.execute') as execute, \
                patch('console.views.audit') as audit, \
                patch('console.views.transaction.atomic', return_value=nullcontext()):
            response = action(request, 'security-alert-status')

        self.assertEqual(response.status_code, 302)
        alert_rows.assert_called_once()
        self.assertIsNotNone(execute.call_args)
        self.assertIn('SET status=\'acknowledged\'', execute.call_args.args[0])
        self.assertEqual(execute.call_args.args[1], [None, 12])
        audit.assert_called_once_with(
            'security_alert_acknowledged',
            'security_alert',
            12,
            actor_user_id=None,
        )

    def test_security_alert_actions_are_denied_without_delegated_audit_permission(self):
        from console.views import action
        request = RequestFactory().post('/admin/action/security-alert-status/', {
            'section': 'audit', 'id': '12', 'status': 'acknowledged',
        })
        request.session = {'admin_authenticated': True, 'admin_is_founder': False, 'admin_user_id': 42}

        with patch('console.views.scalar', return_value=1), \
                patch('console.views.rows', side_effect=[[{'user_id': 42}], []]), \
                patch('console.views.execute') as execute:
            response = action(request, 'security-alert-status')

        self.assertEqual(response.status_code, 403)
        execute.assert_not_called()

    @patch('console.views.rows', return_value=[{
        'id': 17, 'business_type': 'owner', 'legal_name': 'Asha Homes',
        'registration_number': 'REG-1', 'status': 'verified', 'owner_user_id': 42,
        'owner_name': 'Asha Mrema', 'email': 'owner@example.test',
    }])
    def test_organization_queue_includes_owners_and_filters_current_status(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=businesses&business_status=verified')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Asha Homes')
        self.assertContains(response, '/admin/organizations/17/')
        self.assertContains(response, 'name="business_status"')
        query, parameters = rows.call_args.args
        self.assertIn("b.business_type IN ('owner','agency','developer')", query)
        self.assertEqual(parameters, ['verified', 'verified'])
        self.assertContains(response, 'console/dashboard.js')
        self.assertNotContains(response, 'onclick=')

    @patch('console.views.rows', return_value=[{
        'id': 42,
        'name': 'Asha Mrema',
        'email': 'asha@example.test',
        'phone': '+255700000000',
        'roles': 'tenant',
        'status': 'active',
        'last_login_at': '2026-10-12',
    }])
    @patch('console.views.scalar', return_value=205)
    def test_people_access_lists_searchable_users_across_pages(self, scalar, rows):
        self.authenticate_admin()

        response = self.client.get(
            '/admin/?section=users&users_page=4&q=asha&status=active'
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Asha Mrema')
        self.assertContains(response, '205 accounts')
        self.assertContains(response, 'Page 3 of 3')
        self.assertContains(response, 'users_page=2')
        self.assertContains(response, 'name="q" value="asha"')
        self.assertEqual(scalar.call_args.args[1], ['%asha%'] * 4 + ['active'])
        self.assertEqual(rows.call_args.args[1], ['%asha%'] * 4 + ['active', 100, 200])
        self.assertIn('FROM users u LEFT JOIN user_profiles p', rows.call_args.args[0])
        self.assertIn('GROUP_CONCAT(DISTINCT r.name', rows.call_args.args[0])

    @patch('console.views.rows', return_value=[{
        'review_id': 9, 'review_type': 'agent', 'status': 'pending_review', 'rating': 5,
        'comment': 'A thoughtful and reliable agent.', 'created_at': '2026-10-12',
        'reviewer_name': 'Asha Mrema', 'target_name': 'Juma Kweka',
        'target_detail': 'Garden flat · Arusha',
    }])
    def test_reviews_queue_shows_verified_reviews_and_moderation_controls(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=reviews')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Verified-interaction reviews')
        self.assertContains(response, 'A thoughtful and reliable agent.')
        self.assertContains(response, 'Publish')
        self.assertContains(response, 'Hide review')
        self.assertIn('FROM agent_reviews ar', rows.call_args.args[0])

    @patch('console.views.transaction.atomic')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 9, 'listing_id': 22}])
    def test_publishing_property_review_updates_its_rating(self, rows, execute, atomic):
        atomic.return_value = nullcontext()
        self.authenticate_admin()

        response = self.client.post('/admin/action/review-status/', {
            'section': 'reviews', 'id': '9', 'review_type': 'property', 'status': 'published',
        })

        self.assertRedirects(response, '/admin/?section=reviews', fetch_redirect_response=False)
        statements = [call.args[0] for call in execute.call_args_list]
        self.assertTrue(any('UPDATE reviews SET status=%s' in statement for statement in statements))
        self.assertTrue(any(
            'UPDATE listings SET' in statement
            and 'average_rating=COALESCE(' in statement
            and 'review_count=' in statement
            for statement in statements
        ))

    @patch('console.views.rows')
    @patch('console.views.scalar', return_value=3)
    def test_tenant_detail_shows_account_actions_and_related_activity(self, scalar, rows):
        self.authenticate_admin()
        rows.side_effect = [
            [{'id': 42, 'email': 'tenant@example.test', 'phone': '+255700000000', 'status': 'active',
              'email_verified_at': None, 'phone_verified_at': None, 'mfa_enabled': False,
              'last_login_at': None, 'created_at': '2026-10-01', 'updated_at': '2026-10-02',
              'deleted_at': None, 'deletion_requested_at': '2026-10-16', 'deletion_reason': 'No longer using Makazi Go',
              'first_name': 'Asha', 'last_name': 'Mrema', 'name': 'Asha Mrema',
              'city': 'Dar es Salaam', 'country_code': 'TZ', 'bio': None, 'avatar_url': None}],
            [{'name': 'tenant'}],
                        [{'id': 8, 'booking_code': 'BOOK00000042', 'status': 'confirmed', 'check_in': '2026-11-01',
                            'check_out': '2026-11-04', 'total_amount': 300, 'currency': 'TZS', 'title': 'Garden flat',
                            'relation': 'Tenant'}],
            [],
            [],
        ]

        response = self.client.get('/admin/users/42/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Asha Mrema')
        self.assertContains(response, 'tenant@example.test')
        self.assertContains(response, 'Suspend')
        self.assertContains(response, 'Permanently delete')
        self.assertContains(response, 'No longer using Makazi Go')
        self.assertContains(response, 'Assign role')
        self.assertContains(response, 'value="property_owner">Property owner')
        self.assertContains(response, 'value="agent">Agent')
        self.assertContains(response, '3 saved homes')
        self.assertContains(response, 'Related bookings')
        self.assertContains(response, 'console/admin-actions.js')
        self.assertNotContains(response, 'onclick=')

    @patch('console.views.rows')
    def test_agent_profile_photo_uses_marketplace_host_in_admin_user_detail(self, rows):
        from console.views import _admin_profile_image_url

        with patch.dict(os.environ, {'MARKETPLACE_URL': 'https://marketplace.example'}):
            self.authenticate_admin()
            rows.side_effect = [
                [{'id': 42, 'email': 'agent@example.test', 'phone': None, 'status': 'active',
                  'email_verified_at': None, 'phone_verified_at': None, 'mfa_enabled': False,
                  'last_login_at': None, 'created_at': '2026-10-01', 'updated_at': '2026-10-02',
                  'deleted_at': None, 'deletion_requested_at': None, 'deletion_reason': None,
                  'first_name': 'Asha', 'last_name': 'Mrema', 'name': 'Asha Mrema',
                  'city': 'Dar es Salaam', 'country_code': 'TZ', 'bio': None,
                  'avatar_url': '/media/agents/42/profile-photo.webp'}],
                [{'name': 'agent'}],
                [], [], [], [], [], [], [],
            ]

            response = self.client.get('/admin/users/42/')

        query = rows.call_args_list[0].args[0]
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'src="https://marketplace.example/media/agents/42/profile-photo.webp"')
        self.assertIn('COALESCE(NULLIF(p.avatar_url', query)
        self.assertIn('LEFT JOIN agent_profiles ap ON ap.user_id=u.id', query)
        self.assertEqual(
            _admin_profile_image_url('/media/../private/photo.webp', 'https://marketplace.example'),
            '',
        )

    @patch('console.views.rows', side_effect=[[], []])
    def test_user_detail_returns_not_found_for_unknown_id(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/users/999999/')

        self.assertEqual(response.status_code, 404)

    @patch('console.views.rows')
    def test_owner_user_detail_links_their_organization_review_pages(self, rows):
        self.authenticate_admin()
        rows.side_effect = [
            [{'id': 42, 'email': 'owner@example.test', 'phone': None, 'status': 'active',
              'email_verified_at': None, 'phone_verified_at': None, 'mfa_enabled': False,
              'last_login_at': None, 'created_at': '2026-10-01', 'updated_at': '2026-10-02',
              'deleted_at': None, 'deletion_requested_at': None, 'deletion_reason': None,
              'first_name': 'Asha', 'last_name': 'Mrema', 'name': 'Asha Mrema',
              'city': 'Dar es Salaam', 'country_code': 'TZ', 'bio': None, 'avatar_url': None}],
            [{'name': 'property_owner'}],
            [{'id': 17, 'legal_name': 'Asha Homes', 'business_type': 'owner', 'status': 'pending',
              'direct_publish_enabled': 0, 'public_profile_enabled': 0, 'document_count': 2,
              'agent_count': 1, 'listing_count': 3}],
            [],
            [],
        ]

        response = self.client.get('/admin/users/42/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Owner organizations')
        self.assertContains(response, 'Asha Homes')
        self.assertContains(response, '/admin/organizations/17/')

    @patch('console.views.rows', side_effect=[
        [{'id': 17, 'business_type': 'owner', 'legal_name': 'Asha Homes',
          'registration_number': 'REG-1', 'license_number': 'LIC-1', 'tax_identifier': 'TAX-1',
          'country_code': 'TZ', 'status': 'pending', 'direct_publish_enabled': 0,
          'public_profile_enabled': 0, 'public_description': None, 'profile_image_url': None,
          'created_at': '2026-10-01', 'updated_at': '2026-10-02', 'owner_user_id': 42,
          'owner_email': 'owner@example.test', 'owner_status': 'active', 'owner_name': 'Asha Mrema',
          'owner_city': 'Dar es Salaam', 'owner_country': 'TZ', 'identity_status': 'approved',
          'identity_expires_at': None}],
        [{'id': 51, 'document_type': 'registration_certificate',
          'original_filename': 'registration.pdf', 'created_at': '2026-10-01'}],
        [{'agent_user_id': 8, 'status': 'accepted', 'organization_role': 'manager',
          'can_manage_organization': 1, 'can_manage_properties': 1, 'name': 'Agent A',
          'email': 'agent@example.test', 'city': 'Arusha', 'country_code': 'TZ',
          'avatar_url': None, 'profile_image_url': None}],
        [{'id': 77, 'title': 'Garden house', 'city': 'Dar es Salaam',
          'status': 'published', 'transaction_type': 'sale', 'updated_at': '2026-10-02'}],
    ])
    def test_owner_organization_detail_shows_documents_agents_and_properties(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/organizations/17/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Required organization documents')
        self.assertContains(response, 'registration.pdf')
        self.assertContains(response, 'Agent A')
        self.assertContains(response, 'Garden house')
        self.assertContains(response, '/admin/action/business-document/')
        self.assertContains(response, 'Verify organization')

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 51, 'business_id': 17}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_owner_document_review_uses_a_short_lived_hashed_token(
        self, atomic, rows, execute, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/business-document/', {
            'id': '51',
            'section': 'businesses',
            'return_to': '/admin/organizations/17/',
        })

        self.assertEqual(response.status_code, 302)
        location = urlparse(response['Location'])
        token = parse_qs(location.query)['token'][0]
        self.assertEqual(location.netloc, 'makazigo.example')
        self.assertEqual(location.path, '/api/admin/business-documents/51/document')
        self.assertEqual(len(token), 43)
        self.assertEqual(execute.call_args.args[1][0], hashlib.sha256(token.encode('ascii')).digest())
        audit.assert_called_once_with(
            'business_document_access_granted',
            'business_document',
            51,
            {'businessId': 17},
        )

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', side_effect=[
        [{'id': 17, 'business_type': 'owner', 'owner_user_id': 42}],
        [{'document_type': 'registration_certificate'},
         {'document_type': 'tax_certificate'},
         {'document_type': 'business_license'}],
    ])
    @patch('console.views._owner_identity_is_current', return_value=False)
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_owner_organization_cannot_be_approved_without_current_identity(
        self, atomic, identity_current, rows, execute, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/business-status/', {
            'id': '17',
            'status': 'verified',
            'section': 'businesses',
            'return_to': '/admin/organizations/17/',
        })

        self.assertEqual(response.status_code, 302)
        self.assertFalse(any('UPDATE businesses SET status' in call.args[0] for call in execute.call_args_list))
        audit.assert_not_called()

    @patch('console.views.rows', side_effect=[
        [],
        [{
            'id': 17, 'title': 'Garden flat', 'city': 'Arusha', 'status': 'pending_review',
            'currency': 'TZS', 'nightly_price': 70000, 'monthly_price': None, 'yearly_price': None,
            'updated_at': '2026-10-17', 'owner_user_id': 42, 'owner_name': 'Asha Mrema',
        }],
    ])
    def test_listing_moderation_exposes_clickable_listing_and_owner_ids(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=listings')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'adminListingLinksData')
        self.assertContains(response, '"id": "17", "row": 0, "cell": 0')
        self.assertContains(response, '"id": "42", "row": 0, "cell": 1')
        self.assertContains(response, 'href="/admin/listings/17/"')
        self.assertContains(response, 'console/dashboard.js')

    @patch('console.views.rows', return_value=[])
    def test_listing_review_tab_filters_status_search_and_sort(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=listings&listing_tab=review&listing_status=pending_review&listing_q=garden&listing_sort=price_low')

        query, params = rows.call_args.args
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['listing_tab'], 'review')
        self.assertEqual(response.context['listing_status'], 'pending_review')
        self.assertIn('l.status=%s', query)
        self.assertIn('l.title LIKE %s', query)
        self.assertIn('ORDER BY COALESCE(l.nightly_price,l.monthly_price,l.yearly_price,0) ASC', query)
        self.assertEqual(params, ['pending_review', '%garden%', '%garden%', '%garden%', '%garden%'])

    @patch('console.views.rows', side_effect=[
        [{'low_id': 3, 'high_id': 9, 'low_title': 'Garden flat', 'high_title': 'Garden flat',
          'low_city': 'Arusha', 'high_city': 'Arusha', 'low_status': 'published',
          'high_status': 'pending_review', 'match_reason': 'Same normalized street address and city'}],
        [],
        [],
    ])
    @patch('console.views.scalar', return_value=0)
    def test_listing_moderation_surfaces_duplicate_candidates_as_review_signals(self, scalar, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=listings')

        query = rows.call_args_list[0].args[0]
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Possible duplicate listings')
        self.assertContains(response, 'Same normalized street address and city')
        self.assertContains(response, 'Confirm duplicate')
        self.assertContains(response, 'do not prove misconduct')
        self.assertIn('LIMIT 500', query)
        self.assertIn('LOWER(TRIM(a.address_line1))', query)
        self.assertIn('listing_duplicate_reviews', rows.call_args_list[1].args[0])

    @patch('console.views.rows', side_effect=[
        [{'low_id': 3, 'high_id': 9, 'low_title': 'Garden flat', 'high_title': 'Garden flat',
          'low_city': 'Arusha', 'high_city': 'Arusha', 'low_status': 'published',
          'high_status': 'pending_review', 'match_reason': 'Same normalized street address and city'}],
        DatabaseError('table unavailable'),
        [],
    ])
    @patch('console.views.scalar', return_value=0)
    def test_duplicate_queue_database_error_does_not_hide_listing_moderation(self, scalar, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=listings')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Duplicate review history is unavailable')
        self.assertContains(response, 'Candidate pairs are shown read-only')
        self.assertContains(response, 'Garden flat')
        self.assertContains(response, 'disabled title="Duplicate review history is unavailable"')
        self.assertContains(response, 'Listings moderation')
        self.assertEqual(rows.call_count, 3)
        self.assertIn('FROM listings l', rows.call_args_list[2].args[0])

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 3}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_record_a_duplicate_review_without_automatic_penalties(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-duplicate-decision/', {
            'section': 'listings', 'listing_tab': 'review', 'low_id': '3', 'high_id': '9',
            'decision': 'confirmed_duplicate', 'resolution_note': 'Same address confirmed after checking the listing.',
        })

        self.assertRedirects(
            response,
            '/admin/?section=listings&listing_tab=review&listing_sort=updated&listing_q=&listing_status=all',
            fetch_redirect_response=False,
        )
        self.assertEqual(rows.call_args.args[1], [9, 3])
        self.assertIn('listing_duplicate_reviews', execute.call_args.args[0])
        self.assertEqual(execute.call_args.args[1], [
            3, 9, 'confirmed_duplicate', 'Same address confirmed after checking the listing.',
        ])
        audit.assert_called_once_with('listing_duplicate_reviewed', 'listing_pair', 3, {
            'otherListingId': 9,
            'decision': 'confirmed_duplicate',
            'resolutionNote': 'Same address confirmed after checking the listing.',
        })

    @patch('console.views.rows', return_value=[])
    def test_available_listings_tab_is_published_and_rejects_unsafe_sort(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=listings&listing_tab=available&listing_q=Arusha&listing_sort=title;DROP%20TABLE')

        query, params = rows.call_args.args
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['listing_tab'], 'available')
        self.assertEqual(response.context['listing_status'], 'published')
        self.assertEqual(response.context['listing_sort'], 'updated')
        self.assertIn('l.status=%s', query)
        self.assertIn('ORDER BY l.updated_at DESC', query)
        self.assertEqual(params, ['published', '%Arusha%', '%Arusha%', '%Arusha%', '%Arusha%'])
        self.assertEqual(rows.call_count, 2)
        self.assertNotIn('ON iv.id=(', query)
        self.assertIn('MAX(id) latest_id', query)

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_listing_action_returns_to_current_filtered_tab(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-status/', {
            'section': 'listings', 'listing_tab': 'available', 'listing_query': 'Arusha & coast',
            'listing_sort': 'price_high', 'id': '17', 'status': 'unpublished',
        })

        self.assertRedirects(
            response,
            '/admin/?section=listings&listing_tab=available&listing_sort=price_high&listing_q=Arusha+%26+coast',
            fetch_redirect_response=False,
        )
        execute.assert_called_once_with(
            "UPDATE listings SET status=%s,published_at=IF(%s='published',COALESCE(published_at,UTC_TIMESTAMP()),published_at) WHERE id=%s",
            ['unpublished', 'unpublished', 17],
        )
        audit.assert_called_once_with('listing_unpublished', 'listing', 17)

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{
        'verification_status': 'submitted',
        'identity_status': 'not_reviewed',
        'location_status': 'not_reviewed',
        'authority_status': 'not_reviewed',
        'documents_status': 'not_reviewed',
    }])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_property_check_records_founder_actor_and_event(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-verification/', {
            'section': 'listings', 'listing_tab': 'review', 'id': '17',
            'check': 'identity_status', 'status': 'checked',
        })

        self.assertRedirects(
            response,
            '/admin/?section=listings&listing_tab=review&listing_sort=updated&listing_q=&listing_status=all',
            fetch_redirect_response=False,
        )
        event_call = next(call for call in execute.call_args_list if 'INSERT INTO listing_verification_events' in call.args[0])
        self.assertEqual(
            event_call.args[1],
            [17, 'founder', 'identity_status', 'not_reviewed', 'checked', None],
        )
        update_call = next(call for call in execute.call_args_list if 'UPDATE listing_verifications SET' in call.args[0])
        self.assertNotIn('reviewed_by=NULL', update_call.args[0])
        audit.assert_called_once_with(
            'property_identity_checked',
            'listing',
            17,
            {
                'verification_status': 'under_review',
                'previous_status': 'submitted',
                'actor_label': 'founder',
            },
        )

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{
        'verification_status': 'under_review',
        'identity_status': 'checked',
        'location_status': 'not_reviewed',
        'authority_status': 'not_reviewed',
        'documents_status': 'not_reviewed',
    }])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_property_check_cannot_skip_an_earlier_wizard_step(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-verification/', {
            'section': 'listings', 'listing_tab': 'review', 'id': '17',
            'check': 'documents_status', 'status': 'checked',
        })

        self.assertRedirects(
            response,
            '/admin/?section=listings&listing_tab=review&listing_sort=updated&listing_q=&listing_status=all',
            fetch_redirect_response=False,
        )
        self.assertTrue(any(
            'complete the earlier property checks in order' in str(message).lower()
            for message in response.wsgi_request._messages
        ))
        execute.assert_not_called()
        audit.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_listing_location_edits_reopen_all_dependent_checks(
        self, atomic, rows, execute, audit
    ):
        self.authenticate_admin()
        rows.side_effect = [
            [{
                'id': 17,
                'status': 'published',
                'address_line1': 'Old address',
                'neighborhood': 'Kigamboni',
                'district': 'Temeke',
                'ward': 'Kibada',
                'city': 'Dar es Salaam',
                'region': 'Dar es Salaam',
                'country_code': 'TZ',
            }],
            [{
                'identity_status': 'checked',
                'location_status': 'checked',
                'authority_status': 'checked',
                'documents_status': 'checked',
            }],
        ]

        response = self.client.post('/admin/action/listing-details-save/', {
            'section': 'listings', 'id': '17', 'return_to': '/admin/listings/17/',
            'title': 'Serviced plot', 'description': 'A surveyed residential plot.',
            'address_line1': 'New address', 'neighborhood': 'Kigamboni',
            'district': 'Temeke', 'ward': 'Kibada', 'city': 'Dar es Salaam',
            'region': 'Dar es Salaam', 'country_code': 'TZ',
        })

        self.assertRedirects(response, '/admin/listings/17/', fetch_redirect_response=False)
        reset_call = next(
            call for call in execute.call_args_list
            if "location_status='not_reviewed'" in call.args[0]
        )
        self.assertIn("authority_status='not_reviewed'", reset_call.args[0])
        self.assertIn("documents_status='not_reviewed'", reset_call.args[0])
        reset_events = [
            call for call in execute.call_args_list
            if 'INSERT INTO listing_verification_events' in call.args[0]
        ]
        self.assertEqual(len(reset_events), 3)
        self.assertTrue(any(
            'UPDATE listings SET status=' in call.args[0]
            and call.args[1] == [17]
            for call in execute.call_args_list
        ))
        audit.assert_called_once_with('listing_details_updated', 'listing', 17, {
            'fields': ['title', 'description', 'address_line1', 'neighborhood', 'district',
                       'ward', 'city', 'region', 'country_code'],
            'locationReviewReset': True,
        })

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{
        'verification_status': 'verified',
        'is_current': 0,
    }])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_expired_property_checks_block_publication(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-status/', {
            'section': 'listings', 'listing_tab': 'review', 'id': '17', 'status': 'published',
        })

        self.assertRedirects(
            response,
            '/admin/?section=listings&listing_tab=review&listing_sort=updated&listing_q=&listing_status=all',
            fetch_redirect_response=False,
        )
        self.assertTrue(any(
            'checks before publishing' in str(message).lower()
            for message in response.wsgi_request._messages
        ))
        execute.assert_not_called()
        audit.assert_not_called()

    @patch('console.views.rows', side_effect=[
        [{'id': 17, 'title': 'Garden flat', 'description': 'A sunny home', 'status': 'published',
          'currency': 'TZS', 'nightly_price': 70000, 'monthly_price': None, 'yearly_price': None,
          'city': 'Arusha', 'region': None, 'country_code': 'TZ', 'bedrooms': 2, 'beds': 2,
          'bathrooms': 1, 'max_guests': 4, 'created_at': '2026-10-01', 'updated_at': '2026-10-17',
          'owner_user_id': 42, 'owner_name': 'Asha Mrema', 'owner_email': 'asha@example.test'}],
        [{'media_type': 'image', 'public_url': '/media/listings/17/cover.webp', 'caption': 'Living room', 'is_cover': True}],
        [],
    ])
    def test_admin_listing_detail_renders_listing_and_media(self, rows):
        self.authenticate_admin()

        with patch.dict(os.environ, {'MARKETPLACE_URL': 'https://marketplace.example'}):
            response = self.client.get('/admin/listings/17/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Garden flat')
        self.assertContains(response, '/admin/users/42/')
        self.assertContains(response, 'https://marketplace.example/media/listings/17/cover.webp')
        self.assertContains(response, 'Address and area')
        self.assertContains(response, 'Property type · journey')
        listing_query = rows.call_args_list[0].args[0]
        self.assertNotIn('ON iv.id=(', listing_query)
        self.assertIn('MAX(id) latest_id', listing_query)

    @patch('console.views.rows', side_effect=[
        [{
            'id': 17,
            'title': 'Serviced plot',
            'description': 'A surveyed residential plot.',
            'status': 'pending_review',
            'currency': 'TZS',
            'transaction_type': 'sale',
            'sale_price': 45000000,
            'address_line1': 'Mji Mpya Road',
            'neighborhood': 'Kigamboni',
            'district': 'Temeke',
            'ward': 'Kibada',
            'city': 'Dar es Salaam',
            'region': 'Dar es Salaam',
            'country_code': 'TZ',
            'plot_size': 600,
            'plot_size_unit': 'sqm',
            'land_use': 'Residential',
            'title_status': 'title_deed',
            'category_details': '{"access_road":"Yes","utilities":"Water and power"}',
            'advertising_authorization': 'owner',
            'owner_user_id': 42,
            'listing_agent_user_id': 23,
            'owner_document_id': 54,
            'owner_document_user_id': 23,
            'owner_document_type': 'national_id',
            'owner_document_status': 'pending',
            'owner_document_last4': '1234',
            'owner_document_created_at': '2026-11-08 09:00:00',
            'owner_name': 'Asha Mrema',
            'owner_email': 'asha@example.test',
            'property_type': 'land',
            'verification_status': 'submitted',
            'identity_status': 'not_reviewed',
            'location_status': 'not_reviewed',
            'authority_status': 'not_reviewed',
            'documents_status': 'not_reviewed',
        }],
        [{'media_type': 'image', 'public_url': '/media/listings/17/plot.webp', 'caption': 'Plot access road', 'is_cover': True}],
        [],
    ])
    def test_listing_review_shows_land_details_category_facts_and_photos(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/listings/17/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, '45000000')
        self.assertContains(response, '600 sqm')
        self.assertContains(response, 'Residential')
        self.assertContains(response, 'Access Road')
        self.assertContains(response, 'Water and power')
        self.assertContains(response, '/media/listings/17/plot.webp')
        self.assertContains(response, 'Agent identity document')
        self.assertContains(response, '/admin/action/listing-document/')
        self.assertContains(response, 'target="secureDocumentPreview"')
        self.assertContains(response, 'name="secureDocumentPreview"')
        self.assertContains(response, 'Step 1: Identity')

    @patch('console.views.rows', return_value=[{
        'id': 8, 'listing_id': 17, 'post_type': 'new_listing', 'caption': 'Now available',
        'amenity_tags': '[]', 'status': 'pending_review', 'created_at': '2026-10-17',
        'listing_title': 'Garden flat', 'owner_user_id': 42, 'owner_name': 'Asha Mrema',
        'owner_email': 'asha@example.test',
    }])
    def test_admin_post_detail_renders_post_and_related_links(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/posts/8/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Now available')
        self.assertContains(response, '/admin/users/42/')
        self.assertContains(response, '/admin/listings/17/')

    @patch('console.views.rows')
    @patch('console.views.scalar', return_value=0)
    def test_agent_detail_shows_agent_approval_and_profile_actions(self, scalar, rows):
        self.authenticate_admin()
        rows.side_effect = [
            [{'id': 21, 'email': 'agent@example.test', 'phone': '+255700000001', 'status': 'pending',
              'email_verified_at': None, 'phone_verified_at': None, 'mfa_enabled': False,
              'last_login_at': None, 'created_at': '2026-10-01', 'updated_at': '2026-10-02',
              'deleted_at': None, 'first_name': 'Neema', 'last_name': 'Amani', 'name': 'Neema Amani',
              'city': 'Arusha', 'country_code': 'TZ', 'bio': 'Local agent', 'avatar_url': None}],
            [{'name': 'agent'}],
            [{'phone': '+255700000001', 'agency_name': 'Amani Homes', 'bio': 'Local agent',
              'followers_count': 2, 'following_count': 1, 'created_at': '2026-10-01', 'updated_at': '2026-10-02'}],
            [{'id': 88, 'title': 'Garden house', 'city': 'Arusha', 'status': 'published',
              'updated_at': '2026-11-01'}],
            [],
            [],
            [],
            [],
            [],
        ]

        response = self.client.get('/admin/users/21/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Amani Homes')
        self.assertContains(response, '>Approve<')
        self.assertContains(response, '>Reject<')
        self.assertContains(response, 'return_to')
        self.assertContains(response, 'href="/admin/listings/88/"')
        self.assertNotContains(response, '/listings.html?listing=88')

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=True)
    def test_valid_admin_login_sets_console_session(self, checkpw):
        with patch('console.views.load_founder_profile', return_value=None):
            response = self.client.post('/admin/login/', {'username': 'founder', 'password': 'test-password'})
        self.assertRedirects(response, '/admin/', fetch_redirect_response=False)
        self.assertTrue(self.client.session['admin_authenticated'])
        self.assertEqual(self.client.session['admin_username'], 'founder')
        checkpw.assert_called_once_with(b'test-password', b'test-hash')

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.load_founder_profile', return_value=None)
    def test_created_admin_can_sign_in_with_username_and_password(
        self, founder_profile, rows, execute, scalar
    ):
        from console.views import bcrypt

        rows.side_effect = [
            [{
                'id': 42,
                'username': 'asha.admin',
                'email': 'asha@example.test',
                'password_hash': bcrypt.hashpw(
                    b'StrongPass123!',
                    bcrypt.gensalt(rounds=4),
                ).decode(),
                'email_verified_at': '2026-11-01',
                'mfa_enabled': False,
                'display_name': 'Asha Mrema',
            }],
            [{'user_id': 42}],
            [],
        ]

        response = self.client.post('/admin/login/', {
            'username': 'ASHA.ADMIN',
            'password': 'StrongPass123!',
        })

        self.assertRedirects(response, '/admin/', fetch_redirect_response=False)
        self.assertTrue(self.client.session['admin_authenticated'])
        self.assertFalse(self.client.session['admin_is_founder'])
        self.assertEqual(self.client.session['admin_user_id'], 42)
        self.assertEqual(self.client.session['admin_username'], 'asha.admin')
        execute.assert_called_once_with('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=%s', [42])

        dashboard = self.client.get('/admin/')

        self.assertEqual(dashboard.status_code, 200)
        self.assertContains(dashboard, 'Your administrator account is active')
        self.assertNotContains(dashboard, 'Founder profile')

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.load_founder_profile', return_value=None)
    def test_unverified_admin_can_sign_in_without_email_verification_setting(
        self, founder_profile, checkpw, rows, execute, scalar
    ):
        rows.side_effect = [
            [{
                'id': 42,
                'username': 'asha.admin',
                'email': 'asha@example.test',
                'password_hash': 'created-account-hash',
                'email_verified_at': None,
                'mfa_enabled': False,
                'display_name': 'Asha Mrema',
            }],
        ]

        response = self.client.post('/admin/login/', {
            'username': 'asha.admin',
            'password': 'StrongPass123!',
        })

        self.assertRedirects(response, '/admin/', fetch_redirect_response=False)
        self.assertTrue(self.client.session['admin_authenticated'])
        execute.assert_called_once_with('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=%s', [42])

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.load_founder_profile', return_value=None)
    def test_delegated_admin_cannot_assign_an_administrator_role(
        self, founder_profile, checkpw, rows, execute, scalar
    ):
        rows.side_effect = [
            [{
                'id': 42,
                'username': 'asha.admin',
                'email': 'asha@example.test',
                'password_hash': 'created-account-hash',
                'email_verified_at': '2026-11-01',
                'mfa_enabled': False,
                'display_name': 'Asha Mrema',
            }],
            [{'user_id': 42}],
            [{'permission_key': 'access'}],
        ]
        self.client.post('/admin/login/', {
            'username': 'asha.admin',
            'password': 'StrongPass123!',
        })

        response = self.client.post('/admin/action/user-role/', {
            'id': '77',
            'role': 'administrator',
            'operation': 'assign',
        })

        self.assertEqual(response.status_code, 403)

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.load_founder_profile', return_value=None)
    def test_delegated_admin_cannot_run_unassigned_feature_action(
        self, founder_profile, checkpw, rows, execute, scalar
    ):
        rows.side_effect = [
            [{
                'id': 42,
                'username': 'asha.admin',
                'email': 'asha@example.test',
                'password_hash': 'created-account-hash',
                'email_verified_at': '2026-11-01',
                'mfa_enabled': False,
                'display_name': 'Asha Mrema',
            }],
            [{'user_id': 42}],
            [],
        ]
        self.client.post('/admin/login/', {
            'username': 'asha.admin',
            'password': 'StrongPass123!',
        })

        response = self.client.post('/admin/action/listing-status/', {
            'id': '77',
            'status': 'published',
        })

        self.assertEqual(response.status_code, 403)
        execute.assert_called_once_with('UPDATE users SET last_login_at=UTC_TIMESTAMP() WHERE id=%s', [42])

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=True)
    def test_admin_login_rejects_external_return_urls(self, checkpw):
        with patch('console.views.load_founder_profile', return_value=None):
            response = self.client.post('/admin/login/?next=https://example.test/', {'username': 'founder', 'password': 'test-password'})
        self.assertRedirects(response, '/admin/', fetch_redirect_response=False)

    @patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'founder', 'ADMIN_GATE_PASSWORD_HASH': 'test-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=False)
    def test_invalid_admin_login_keeps_username_and_shows_error(self, checkpw):
        with patch('console.views.load_founder_profile', return_value=None):
            response = self.client.post('/admin/login/', {'username': 'founder', 'password': 'wrong-password'})

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'value="founder"')
        self.assertContains(response, 'Invalid administrator credentials.')
        self.assertNotContains(response, 'value="wrong-password"')

    def test_database_founder_profile_takes_precedence_over_environment_credentials(self):
        profile = {
            'username': 'kado-admin',
            'password_hash': 'database-hash',
            'display_name': 'Kado Founder',
            'email': 'kado@example.test',
            'phone': '+255700000000',
            'avatar_url': '/assets/founder.png',
        }
        with patch.dict(os.environ, {'ADMIN_GATE_USERNAME': 'old-founder', 'ADMIN_GATE_PASSWORD_HASH': 'old-hash'}):
            with patch('console.views.load_founder_profile', return_value=profile):
                with patch('console.views.bcrypt.checkpw', return_value=True) as checkpw:
                    response = self.client.post('/admin/login/', {
                        'username': 'kado-admin',
                        'password': 'new-password',
                    })

        self.assertRedirects(response, '/admin/', fetch_redirect_response=False)
        checkpw.assert_called_once_with(b'new-password', b'database-hash')
        self.assertEqual(self.client.session['admin_name'], 'Kado Founder')
        self.assertEqual(self.client.session['admin_username'], 'kado-admin')

    @patch('console.views.load_founder_profile', return_value={
        'username': 'kado-admin',
        'password_hash': 'database-hash',
        'display_name': 'Kado Founder',
        'email': 'kado@example.test',
        'phone': '+255700000000',
        'avatar_url': 'https://cdn.example.test/founder.png',
    })
    def test_founder_profile_page_shows_editable_identity_and_security(self, load_profile):
        self.authenticate_admin()

        response = self.client.get('/admin/profile/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Founder profile')
        self.assertContains(response, 'value="kado-admin"')
        self.assertContains(response, 'value="Kado Founder"')
        self.assertContains(response, 'name="current_password"')
        self.assertContains(response, 'name="new_password"')
        self.assertContains(response, 'name="avatar_url"')

    @patch('console.views.invalidate_founder_api_sessions')
    def test_founder_profile_updates_login_credentials_and_profile_fields(self, invalidate_sessions):
        self.authenticate_admin()

        with patch.dict(os.environ, {
            'ADMIN_GATE_USERNAME': 'founder',
            'ADMIN_GATE_PASSWORD_HASH': 'old-hash',
        }):
            with patch('console.views.load_founder_profile', return_value=None):
                with patch('console.views.bcrypt.checkpw', return_value=True) as checkpw:
                    with patch('console.views.bcrypt.gensalt', return_value=b'$2b$12$salt') as gensalt:
                        with patch('console.views.bcrypt.hashpw', return_value=b'$2b$12$new-hash') as hashpw:
                            with patch('console.views.execute') as execute:
                                with patch('console.views.audit') as audit:
                                    with patch('console.views.transaction.atomic', return_value=nullcontext()):
                                        response = self.client.post('/admin/profile/', {
                                            'display_name': 'Kado Founder',
                                            'username': 'kado-admin',
                                            'email': 'kado@example.test',
                                            'phone': '+255 700 000 000',
                                            'avatar_url': 'https://cdn.example.test/founder.png',
                                            'current_password': 'old-password',
                                            'new_password': 'NewStrongPass123!',
                                            'confirm_password': 'NewStrongPass123!',
                                        })

        self.assertRedirects(response, '/admin/profile/', fetch_redirect_response=False)
        checkpw.assert_called_once_with(b'old-password', b'old-hash')
        gensalt.assert_called_once_with(rounds=12)
        hashpw.assert_called_once_with(b'NewStrongPass123!', b'$2b$12$salt')
        query, parameters = execute.call_args.args
        self.assertIn('INSERT INTO admin_founder_profile', query)
        self.assertEqual(parameters, [
            'kado-admin',
            '$2b$12$new-hash',
            'Kado Founder',
            'kado@example.test',
            '+255 700 000 000',
            'https://cdn.example.test/founder.png',
        ])
        self.assertEqual(self.client.session['admin_username'], 'kado-admin')
        self.assertEqual(self.client.session['admin_name'], 'Kado Founder')
        invalidate_sessions.assert_called_once_with()
        audit.assert_called_once()

    def test_founder_profile_requires_current_password_before_changes(self):
        profile = {
            'username': 'kado-admin',
            'password_hash': 'database-hash',
            'display_name': 'Kado Founder',
            'email': '',
            'phone': '',
            'avatar_url': '',
        }
        self.authenticate_admin()

        with patch('console.views.load_founder_profile', return_value=profile):
            with patch('console.views.bcrypt.checkpw', return_value=False):
                with patch('console.views.execute') as execute:
                    response = self.client.post('/admin/profile/', {
                        'display_name': 'Changed Name',
                        'username': 'kado-admin',
                        'current_password': 'wrong-password',
                    })

        self.assertRedirects(response, '/admin/profile/', fetch_redirect_response=False)
        self.assertTrue(any('current founder password' in str(message).lower() for message in response.wsgi_request._messages))
        execute.assert_not_called()
        with patch('console.views.load_founder_profile', return_value=profile):
            preserved = self.client.get('/admin/profile/')
        self.assertContains(preserved, 'value="Changed Name"')
        self.assertContains(preserved, 'value="kado-admin"')
        self.assertContains(preserved, 'name="current_password"')
        self.assertNotContains(preserved, 'value="wrong-password"')

    def test_admin_action_redirects_without_admin_session(self):
        response = self.client.post('/admin/action/feature/', {'key': 'sample', 'enabled': '1'})
        self.assertRedirects(response, '/admin/login/?next=/admin/action/feature/', fetch_redirect_response=False)

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_authenticated_admin_can_submit_a_feature_action(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/feature/', {
            'key': 'booking_requests',
            'enabled': '1',
            'section': 'settings',
        })

        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_called_once_with(
            'UPDATE feature_flags SET enabled=%s WHERE feature_key=%s',
            [1, 'booking_requests'],
        )
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_update_email_template(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/email-template/', {
            'key': 'agent_approved',
            'subject': 'Your Makazi Go account is approved',
            'body': 'Welcome {{firstName}}',
            'section': 'settings',
        })

        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_called_once_with(
            'INSERT INTO email_templates (template_key,subject,body,updated_by) VALUES (%s,%s,%s,NULL) ON DUPLICATE KEY UPDATE subject=VALUES(subject),body=VALUES(body),updated_by=NULL',
            ['agent_approved', 'Your Makazi Go account is approved', 'Welcome {{firstName}}'],
        )
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_add_normalized_ip_rule(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/ip-rule/', {
            'rule_type': 'allow',
            'cidr': '192.0.2.19/24',
            'label': 'Office network',
            'section': 'settings',
        })

        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_called_once_with(
            'INSERT INTO admin_ip_rules (rule_type,cidr,label,enabled,created_by) VALUES (%s,%s,%s,TRUE,NULL)',
            ['allow', '192.0.2.0/24', 'Office network'],
        )
        audit.assert_called_once()

    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_rejects_invalid_ip_rule(self, atomic, execute):
        self.authenticate_admin()

        response = self.client.post('/admin/action/ip-rule/', {
            'rule_type': 'allow', 'cidr': 'not-an-ip', 'section': 'settings'
        })

        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_action_returns_to_requested_user_detail(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/feature/', {
            'key': 'booking_requests',
            'enabled': '1',
            'section': 'settings',
            'return_to': '/admin/users/42/',
        })

        self.assertRedirects(response, '/admin/users/42/', fetch_redirect_response=False)

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', side_effect=[
        [{'id': 42}],
        [],
        [{'child_table': 'user_profiles', 'child_column': 'user_id', 'parent_table': 'users',
          'parent_column': 'id', 'child_nullable': 'NO', 'delete_rule': 'NO ACTION'}],
        [{'column_name': 'user_id'}],
        [{'pk_0': 42}],
    ])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_permanently_delete_user_and_profile(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/user-hard-delete/', {'id': '42', 'section': 'users'})

        self.assertRedirects(response, '/admin/?section=users', fetch_redirect_response=False)
        execute.assert_any_call('DELETE FROM `user_profiles` WHERE `user_id`=%s AND `user_id`=%s', [42, 42])
        execute.assert_any_call('DELETE FROM users WHERE id=%s', [42])
        audit.assert_called_once_with('user_permanently_deleted', 'user', 42)

    @patch('console.views.audit')
    @patch('console.views.purge_user_account')
    @patch('console.views.invalidate_api_sessions')
    @patch('console.views.rows', return_value=[{'id': 1}])
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_permanently_delete_the_last_active_admin(self, atomic, scalar, rows, invalidate_sessions, purge_user, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/user-hard-delete/', {'id': '1', 'section': 'users'})

        self.assertRedirects(response, '/admin/?section=users', fetch_redirect_response=False)
        scalar.assert_not_called()
        invalidate_sessions.assert_called_once_with(1)
        purge_user.assert_called_once_with(1)
        audit.assert_called_once_with('user_permanently_deleted', 'user', 1)

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_edit_a_social_footer_link(self, atomic, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/setting/', {
            'key': 'social_instagram_url',
            'value': 'https://instagram.com/makazigo',
            'section': 'settings',
        })
        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_called_once_with(
            'INSERT INTO app_settings (setting_key, setting_value) VALUES (%s, %s) ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)',
            ['social_instagram_url', 'https://instagram.com/makazigo'],
        )
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_cannot_enable_email_verification_requirement(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/setting/', {
            'key': 'require_email_verification',
            'value': '1',
            'section': 'settings',
        })

        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_not_called()
        audit.assert_not_called()

    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_rejects_insecure_social_footer_links(self, atomic, execute):
        self.authenticate_admin()
        response = self.client.post('/admin/action/setting/', {
            'key': 'social_instagram_url', 'value': 'javascript:alert(1)', 'section': 'settings'
        })
        self.assertRedirects(response, '/admin/?section=settings', fetch_redirect_response=False)
        execute.assert_not_called()

    @patch('console.views.rows', side_effect=[
        [{'setting_key': 'social_instagram_url', 'setting_value': 'https://instagram.com/makazigo'}],
        [],
        [{'template_key': 'agent_approved', 'subject': 'Approved', 'body': 'Welcome {{firstName}}'}],
        [],
    ])
    def test_admin_settings_labels_footer_social_controls(self, rows):
        self.authenticate_admin()
        response = self.client.get('/admin/?section=settings')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Marketplace footer')
        self.assertContains(response, 'Instagram profile URL')
        self.assertContains(response, 'type="url"')
        self.assertContains(response, 'adminEmailTemplatesData')
        self.assertContains(response, 'Welcome')

    @patch('console.views.rows', side_effect=[
        [{'setting_key': 'require_email_verification', 'setting_value': '0'}],
        [],
        [],
        [],
    ])
    def test_admin_settings_keep_legacy_verification_setting_disabled(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=settings')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Email verification is not required for signup or sign-in.')
        self.assertNotContains(response, 'Require email verification after signup')
        self.assertNotContains(response, 'name="key" value="require_email_verification"')

    @patch('console.views.rows')
    def test_monetization_page_exposes_plans_subscribers_and_payment_history(self, rows):
        def result_for(query, _params=None):
            if 'FROM monetization_plans' in query:
                return [{
                    'id': 8, 'plan_key': 'agency-growth', 'name': 'Agency Growth', 'audience': 'agencies',
                    'description': 'A future agency tier', 'price_amount': '45000.00', 'currency': 'TZS',
                    'billing_interval': 'monthly', 'features_json': {'featured_credits': 3},
                    'is_enabled': 0, 'updated_at': '2026-11-08',
                }]
            if 'FROM professional_subscriptions' in query:
                return [{
                    'id': 9, 'user_id': 5, 'audience': 'tenants', 'plan_key': 'tenant-plus',
                    'plan_name': 'Tenant Plus', 'amount': '5000.00', 'currency': 'TZS',
                    'billing_interval': 'monthly', 'features_snapshot_json': {'saved_properties_limit': 100},
                    'status': 'active', 'starts_at': '2026-12-01', 'expires_at': '2027-01-01',
                    'created_at': '2026-12-01', 'email': 'tenant@example.test',
                    'first_name': 'Test', 'last_name': 'Tenant',
                }]
            if 'FROM payments' in query:
                return [{
                    'id': 22, 'subscription_id': 9, 'provider': 'selcom', 'payment_method': 'hosted',
                    'provider_payment_id': 'SNORDER22', 'provider_reference': 'SELREF22',
                    'amount': '5000.00', 'currency': 'TZS', 'status': 'succeeded',
                    'created_at': '2026-12-01', 'paid_at': '2026-12-01',
                }]
            return []
        rows.side_effect = result_for
        self.authenticate_admin()

        response = self.client.get('/admin/?section=monetization')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Agency Growth')
        self.assertContains(response, '45000.00')
        self.assertContains(response, 'featured_credits')
        self.assertContains(response, 'Paid subscriptions activate only after Selcom confirms payment')
        self.assertContains(response, 'Enable for plan selection and checkout')
        self.assertContains(response, 'tenant@example.test')
        self.assertContains(response, 'SNORDER22')
        self.assertNotContains(response, 'Subscribe now')
        self.assertTrue(any('FROM monetization_plans' in call.args[0] for call in rows.call_args_list))

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_save_configurable_plan_without_activating_checkout(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/monetization-plan/', {
            'section': 'monetization', 'plan_key': 'professional-agent', 'name': 'Professional Agent',
            'audience': 'agents', 'description': 'Future agent plan', 'price_amount': '12000.00',
            'currency': 'tzs', 'billing_interval': 'monthly',
            'features_json': '{"featured_credits":2,"analytics":true}', 'is_enabled': '1',
        })

        self.assertRedirects(response, '/admin/?section=monetization', fetch_redirect_response=False)
        self.assertEqual(
            ' '.join(execute.call_args.args[0].split()),
            ' '.join("""INSERT INTO monetization_plans
                        (plan_key,name,audience,description,price_amount,currency,billing_interval,
                         features_json,is_enabled,updated_by)
                        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""".split()),
        )
        self.assertEqual(execute.call_args.args[1], [
            'professional-agent', 'Professional Agent', 'agents', 'Future agent plan',
            Decimal('12000.00'), 'TZS', 'monthly', '{"featured_credits":2,"analytics":true}', True, None,
        ])
        audit.assert_called_once_with('monetization_plan_saved', 'monetization_plan', None, {
            'planKey': 'professional-agent', 'audience': 'agents', 'currency': 'TZS',
            'billingInterval': 'monthly', 'enabled': True,
        })

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 8}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_update_an_existing_monetization_plan(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/monetization-plan/', {
            'section': 'monetization', 'id': '8', 'plan_key': 'agency-growth',
            'name': 'Agency Growth', 'audience': 'agencies', 'description': 'Expanded reach',
            'price_amount': '45000', 'currency': 'TZS', 'billing_interval': 'yearly',
            'features_json': '{"featured_credits":5}',
        })

        self.assertRedirects(response, '/admin/?section=monetization', fetch_redirect_response=False)
        self.assertIn('UPDATE monetization_plans SET', execute.call_args.args[0])
        self.assertEqual(execute.call_args.args[1], [
            'agency-growth', 'Agency Growth', 'agencies', 'Expanded reach', Decimal('45000'),
            'TZS', 'yearly', '{"featured_credits":5}', False, None, 8,
        ])
        rows.assert_called_once_with('SELECT id FROM monetization_plans WHERE id=%s', [8])
        audit.assert_called_once_with('monetization_plan_saved', 'monetization_plan', 8, {
            'planKey': 'agency-growth', 'audience': 'agencies', 'currency': 'TZS',
            'billingInterval': 'yearly', 'enabled': False,
        })

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_rejects_non_object_plan_features(self, atomic, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/monetization-plan/', {
            'section': 'monetization', 'plan_key': 'basic', 'name': 'Basic',
            'audience': 'owners', 'description': 'Future owner plan', 'price_amount': '0',
            'currency': 'TZS', 'billing_interval': 'monthly', 'features_json': '[]',
        })

        self.assertRedirects(response, '/admin/?section=monetization', fetch_redirect_response=False)
        execute.assert_not_called()
        audit.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_rejects_negative_exponential_and_overprecision_plan_prices(self, atomic, execute, audit):
        self.authenticate_admin()
        plan = {
            'section': 'monetization', 'plan_key': 'basic', 'name': 'Basic',
            'audience': 'owners', 'description': 'Future owner plan',
            'currency': 'TZS', 'billing_interval': 'monthly', 'features_json': '{}',
        }

        for price in ('-1', '1e9', '1.234'):
            with self.subTest(price=price):
                response = self.client.post(
                    '/admin/action/monetization-plan/',
                    {**plan, 'price_amount': price},
                )
                self.assertRedirects(response, '/admin/?section=monetization', fetch_redirect_response=False)

        execute.assert_not_called()
        audit.assert_not_called()

    @patch('console.views.scalar', return_value=1)
    @patch('console.views.admin_has_feature_access', return_value=False)
    def test_delegated_admin_without_monetization_permission_cannot_save_plans(self, has_feature_access, scalar):
        self.authenticate_admin()
        session = self.client.session
        session['admin_authenticated'] = True
        session['admin_is_founder'] = False
        session['admin_user_id'] = 42
        session.save()

        response = self.client.post('/admin/action/monetization-plan/', {})

        self.assertEqual(response.status_code, 403)
        has_feature_access.assert_called_once_with(response.wsgi_request, 'monetization')

    @patch('console.views.audit')
    @patch('console.views.manual_subscription_change', return_value=(
        91,
        {'id': 90, 'planKey': 'owner-free-v2', 'planName': 'Owner Free', 'status': 'active', 'expiresAt': None},
        {'id': 91, 'planKey': 'owner-plus-monthly-v2', 'planName': 'Owner Plus', 'status': 'active', 'expiresAt': '2027-01-07'},
    ))
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_subscription_activation_requires_confirmation_and_audits_reason(self, atomic, change, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/manual-subscription/', {
            'section': 'monetization',
            'user_id': '5',
            'audience': 'owners',
            'operation': 'activate',
            'plan_key': 'owner-plus-monthly-v2',
            'duration_months': '1',
            'reason': 'Verified bank transfer with finance',
            'confirmed': '1',
        })

        self.assertRedirects(response, '/admin/?section=monetization', fetch_redirect_response=False)
        change.assert_called_once_with(5, 'owners', 'activate', 'owner-plus-monthly-v2', '1', '')
        metadata = audit.call_args.args[3]
        self.assertEqual(metadata['reason'], 'Verified bank transfer with finance')
        self.assertEqual(metadata['before']['planKey'], 'owner-free-v2')
        self.assertEqual(metadata['after']['planKey'], 'owner-plus-monthly-v2')
        self.assertEqual(audit.call_args.args[:3], (
            'subscription_admin_activate', 'professional_subscription', 91,
        ))

    @patch('console.views.manual_subscription_change')
    @patch('console.views.admin_has_feature_access', return_value=False)
    @patch('console.views.scalar', return_value=1)
    def test_delegated_admin_without_monetization_access_cannot_activate_a_subscription(
        self, scalar, has_feature_access, change,
    ):
        self.authenticate_admin()
        session = self.client.session
        session['admin_authenticated'] = True
        session['admin_is_founder'] = False
        session['admin_user_id'] = 42
        session.save()

        response = self.client.post('/admin/action/manual-subscription/', {
            'section': 'monetization',
            'user_id': '5',
            'audience': 'owners',
            'operation': 'activate',
            'plan_key': 'owner-plus-monthly-v2',
            'duration_months': '1',
            'reason': 'Test action',
            'confirmed': '1',
        })

        self.assertEqual(response.status_code, 403)
        has_feature_access.assert_called_once_with(response.wsgi_request, 'monetization')
        change.assert_not_called()

    @patch('console.views.rows', side_effect=[
        [{'id': 12, 'email': 'agent@example.test', 'status': 'active', 'mfa_enabled': True, 'name': 'Asha Mrema'}],
        [{'user_id': 12, 'name': 'agent'}],
        [],
    ])
    def test_access_page_shows_role_removal_and_mfa_reset_actions(self, rows):
        self.authenticate_admin()
        response = self.client.get('/admin/?section=access')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Administrator accounts')
        self.assertContains(response, '/admin/admins/create/')
        self.assertContains(response, 'Founder Console')
        self.assertContains(response, 'Founder profile')
        self.assertContains(response, 'Protected')
        self.assertContains(response, 'Create administrator')
        self.assertContains(response, "keeps that person's current email address and password")
        self.assertContains(response, 'Remove agent')
        self.assertContains(response, 'Reset MFA')

    def test_create_admin_route_renders_multistep_wizard(self):
        self.authenticate_admin()

        response = self.client.get('/admin/admins/create/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, '1. Profile')
        self.assertContains(response, '2. Credentials')
        self.assertContains(response, '3. Confirm')
        self.assertContains(response, 'name="username"')
        self.assertContains(response, 'username or their email address')
        self.assertContains(response, 'name="confirmationPassword"')
        self.assertContains(response, 'console/admin-wizard.js')
        self.assertNotContains(response, '<script>')

    @patch('console.views.rows', side_effect=[
        [{'id': 15, 'email': 'admin@example.test', 'phone': '+255700000015', 'status': 'active',
          'mfa_enabled': True, 'email_verified_at': '2026-10-01', 'last_login_at': '2026-10-18',
          'created_at': '2026-10-01', 'name': 'Admin User'}],
        [{'name': 'administrator'}],
        [{'user_id': 15}],
        [{'permission_key': 'users'}],
    ])
    def test_admin_detail_shows_status_and_restricted_feature_grants(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/admins/15/')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Admin User')
        self.assertContains(response, 'Administrator feature access')
        self.assertContains(response, 'Marketplace operations')
        self.assertContains(response, 'value="users" checked')
        self.assertContains(response, 'Permanently delete administrator')
        self.assertContains(response, 'Suspend account')
        self.assertContains(response, 'data-permission-selection="all"')
        self.assertContains(response, 'data-confirm="Permanently delete this administrator account')
        self.assertNotContains(response, 'onclick=')

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'user_id': 15}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_save_feature_grants_for_an_existing_admin(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-access-save/', {
            'id': '15',
            'section': 'access',
            'permissions': ['users', 'listings'],
            'return_to': '/admin/admins/15/',
        })

        self.assertRedirects(response, '/admin/admins/15/', fetch_redirect_response=False)
        execute.assert_any_call(
            'INSERT INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)',
            [15],
        )
        execute.assert_any_call('DELETE FROM admin_access_permissions WHERE user_id=%s', [15])
        execute.assert_any_call(
            'INSERT INTO admin_access_permissions (user_id,permission_key,assigned_by) VALUES (%s,%s,NULL)',
            [15, 'listings'],
        )
        execute.assert_any_call(
            'INSERT INTO admin_access_permissions (user_id,permission_key,assigned_by) VALUES (%s,%s,NULL)',
            [15, 'users'],
        )
        audit.assert_called_once_with('administrator_access_updated', 'user', 15, {'permissions': ['listings', 'users']})

    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'user_id': 15}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_access_save_rejects_unlisted_permissions(self, atomic, rows, execute):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-access-save/', {
            'id': '15',
            'section': 'access',
            'permissions': ['users', 'administrator.delete'],
        })

        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        self.assertTrue(any('only listed administrator features' in str(message) for message in response.wsgi_request._messages))
        execute.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.purge_user_account')
    @patch('console.views.invalidate_api_sessions')
    @patch('console.views.rows', return_value=[{'status': 'active'}])
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_delete_can_remove_last_assigned_admin_without_removing_founder_gate(
        self, atomic, scalar, rows, invalidate_sessions, purge_user, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-delete/', {'id': '15', 'section': 'access'})

        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        self.assertTrue(self.client.session['admin_authenticated'])
        scalar.assert_not_called()
        invalidate_sessions.assert_called_once_with(15)
        purge_user.assert_called_once_with(15)
        audit.assert_called_once_with('administrator_permanently_deleted', 'user', 15)

    @patch('console.views.audit')
    @patch('console.views.purge_user_account')
    @patch('console.views.invalidate_api_sessions')
    @patch('console.views.rows', return_value=[{'id': 15}])
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_user_hard_delete_can_remove_last_assigned_admin(
        self, atomic, scalar, rows, invalidate_sessions, purge_user, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/user-hard-delete/', {'id': '15', 'section': 'users'})

        self.assertRedirects(response, '/admin/?section=users', fetch_redirect_response=False)
        scalar.assert_not_called()
        invalidate_sessions.assert_called_once_with(15)
        purge_user.assert_called_once_with(15)
        audit.assert_called_once_with('user_permanently_deleted', 'user', 15)

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 42}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_document_review_issues_only_a_short_lived_hashed_access_token(
        self, atomic, rows, execute, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/verification-document/', {
            'id': '42',
            'section': 'verifications',
        })

        self.assertEqual(response.status_code, 302)
        location = urlparse(response['Location'])
        token = parse_qs(location.query)['token'][0]
        self.assertEqual(location.path, '/admin/identity-documents/42/')
        self.assertEqual(len(token), 43)
        self.assertEqual(execute.call_args.args[1][0], hashlib.sha256(token.encode('ascii')).digest())
        self.assertNotIn(token, execute.call_args.args[0])
        audit.assert_called_once_with(
            'identity_document_access_granted',
            'identity_verification',
            42,
            {'source': 'identity_queue', 'kind': 'front'},
        )

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.urlopen')
    def test_identity_document_preview_streams_inline_pdf_inside_admin(self, urlopen):
        response_body = b'%PDF-1.7 private document'
        headers = Message()
        headers['Content-Type'] = 'application/pdf'
        upstream = io.BytesIO(response_body)
        upstream.headers = headers
        urlopen.return_value.__enter__.return_value = upstream
        self.authenticate_admin()

        response = self.client.get('/admin/identity-documents/42/?token=' + ('a' * 43))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertIn('inline; filename="verification-42.pdf"', response['Content-Disposition'])
        self.assertIn('no-store', response['Cache-Control'])
        self.assertEqual(response['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(response.content, response_body)
        called_request = urlopen.call_args.args[0]
        self.assertEqual(called_request.full_url, 'https://makazigo.example/api/admin/verifications/42/document?token=' + ('a' * 43))

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.urlopen')
    def test_identity_document_preview_selects_nida_reverse(self, urlopen):
        headers = Message()
        headers['Content-Type'] = 'image/jpeg'
        upstream = io.BytesIO(b'\xff\xd8\xffprivate-image')
        upstream.headers = headers
        urlopen.return_value.__enter__.return_value = upstream
        self.authenticate_admin()

        response = self.client.get('/admin/identity-documents/42/?token=' + ('a' * 43) + '&kind=back')

        self.assertEqual(response.status_code, 200)
        self.assertIn('verification-42-back.jpg', response['Content-Disposition'])
        self.assertEqual(
            urlopen.call_args.args[0].full_url,
            'https://makazigo.example/api/admin/verifications/42/document?token=' + ('a' * 43) + '&kind=back',
        )

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.urlopen', side_effect=HTTPError('https://makazigo.example/document', 404, 'Not found', {}, io.BytesIO(b'{"error":"expired"}')))
    def test_expired_identity_document_link_has_clear_admin_error_not_json(self, urlopen):
        self.authenticate_admin()

        response = self.client.get('/admin/identity-documents/42/?token=' + ('a' * 43))

        self.assertEqual(response.status_code, 410)
        self.assertContains(response, 'Reopen it from the admin queue.', status_code=410)
        self.assertEqual(response['Content-Type'], 'text/html; charset=utf-8')

    @patch.dict(os.environ, {'MARKETPLACE_URL': 'https://makazigo.example'})
    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 42}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_listing_review_can_open_an_assigned_agents_identity_document(
        self, atomic, rows, execute, audit
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/listing-document/', {
            'id': '17',
            'section': 'listings',
        })

        self.assertEqual(response.status_code, 302)
        query = rows.call_args.args[0]
        self.assertIn('l.agent_user_id', query)
        self.assertEqual(rows.call_args.args[1], [17])
        self.assertIn('/admin/identity-documents/42/', response['Location'])
        audit.assert_called_once_with(
            'identity_document_access_granted',
            'identity_verification',
            42,
            {'source': 'listing_review', 'kind': 'front'},
        )

    @patch('console.views.rows', return_value=[{
        'id': 42,
        'user_id': 15,
        'status': 'pending',
        'document_type': 'national_id',
        'document_last4': '1234',
        'created_at': '2026-11-08 09:00:00',
        'has_document': 1,
        'has_back_document': 1,
        'has_selfie': 1,
        'applicant_role': 'Property owner',
        'email': 'asha@example.test',
        'applicant_name': 'Asha Mrema',
    }])
    def test_verification_queue_opens_private_documents_in_a_new_tab(self, rows):
        self.authenticate_admin()

        response = self.client.get('/admin/?section=verifications')

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Identity checks')
        self.assertContains(response, 'Property owner')
        self.assertContains(response, 'View ID photo')
        self.assertContains(response, 'View reverse')
        self.assertContains(response, 'View ID selfie')
        self.assertContains(response, 'Approve identity')
        self.assertContains(response, 'target="_blank"')
        self.assertContains(response, 'Ending 1234')
        self.assertContains(response, '2026-11-08 09:00:00')

    @patch('console.views.admin_has_feature_access', return_value=True)
    @patch('console.views.scalar', return_value=1)
    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_identity_approval_records_status_reviewer_and_time(
        self, atomic, execute, audit, scalar, has_feature_access
    ):
        self.authenticate_admin()
        session = self.client.session
        session['admin_is_founder'] = False
        session['admin_user_id'] = 7
        session.save()
        self.client.cookies[settings.SESSION_COOKIE_NAME] = session.session_key
        self.assertEqual(self.client.session.get('admin_user_id'), 7)

        response = self.client.post('/admin/action/verification-status/', {
            'id': '42',
            'status': 'approved',
            'section': 'verifications',
        })

        self.assertRedirects(response, '/admin/?section=verifications', fetch_redirect_response=False)
        execute.assert_called_once_with(
            'UPDATE identity_verifications SET status=%s,reviewed_by=%s,reviewed_at=UTC_TIMESTAMP(),rejection_reason=%s,resubmission_reason=%s WHERE id=%s',
            ['approved', 7, None, None, 42],
        )
        audit.assert_called_once_with(
            'verification_approved',
            'identity_verification',
            42,
            {'reason': None},
        )

    @patch('console.views.rows', return_value=[{'id': 21, 'email': 'agent@example.test', 'user_status': 'pending', 'subaccount_id': 33, 'label': 'Bookings', 'subaccount_status': 'pending', 'name': 'Asha', 'main_agent': 'Neema'}])
    def test_agent_approval_page_renders_approve_and_reject_actions(self, rows):
        self.authenticate_admin()
        response = self.client.get('/admin/?section=agents')
        self.assertContains(response, 'Approve')
        self.assertContains(response, 'Reject')
        self.assertContains(response, '/admin/users/21/')
        self.assertContains(response, 'Neema')

    @patch('console.views.rows', return_value=[{'id': 21, 'email': 'agent@example.test', 'name': 'Asha', 'badge_label': None, 'expires_at': None}])
    def test_badge_page_renders_duration_controls(self, rows):
        self.authenticate_admin()
        response = self.client.get('/admin/?section=badges')
        self.assertContains(response, '1 year')
        self.assertContains(response, 'Remove badge')

    @patch('console.views.rows', return_value=[{'id': 42, 'entity_type': 'listing', 'entity_id': 17, 'reason': 'Misleading details', 'details': 'Please review', 'status': 'open', 'created_at': '2026-10-17', 'reporter_email': 'tenant@example.test', 'reported_email': 'agent@example.test'}])
    def test_reports_page_renders_review_statuses(self, rows):
        self.authenticate_admin()
        response = self.client.get('/admin/?section=reports')
        self.assertContains(response, 'Misleading details')
        self.assertContains(response, 'Reviewing')

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_update_a_safety_report(self, atomic, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/report-status/', {
            'id': '42', 'status': 'resolved', 'section': 'reports',
            'resolution_note': 'Reviewed and addressed.',
        })
        self.assertRedirects(response, '/admin/?section=reports', fetch_redirect_response=False)
        execute.assert_called_once_with('UPDATE user_reports SET status=%s WHERE id=%s', ['resolved', 42])
        audit.assert_called_once_with('report_resolved', 'user_report', 42, {
            'resolutionNote': 'Reviewed and addressed.',
        })

    @patch('console.views.execute')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_cannot_close_a_safety_report_without_a_resolution_note(self, atomic, execute):
        self.authenticate_admin()

        response = self.client.post('/admin/action/report-status/', {
            'id': '42', 'status': 'dismissed', 'section': 'reports',
        })

        self.assertRedirects(response, '/admin/?section=reports', fetch_redirect_response=False)
        execute.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', side_effect=[[{'id': 3}], [], []])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_assign_an_agent_role(self, atomic, rows, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/user-role/', {'id': '8', 'role': 'agent', 'operation': 'assign', 'section': 'access'})
        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        execute.assert_any_call(
            'INSERT INTO roles (name) VALUES (%s) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
            ['agent'],
        )
        execute.assert_any_call(
            'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
            [8, 'agent'],
        )
        execute.assert_any_call('INSERT IGNORE INTO agent_profiles (user_id) VALUES (%s)', [8])
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', side_effect=[[{'id': 1}], [{'id': 2}], []])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_repairs_missing_owner_role_catalog_entry(self, atomic, rows, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/user-role/', {
            'id': '8',
            'role': 'property_owner',
            'operation': 'assign',
            'section': 'access',
        })
        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        execute.assert_any_call(
            'INSERT INTO roles (name) VALUES (%s) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
            ['property_owner'],
        )
        execute.assert_any_call(
            'INSERT INTO roles (name) VALUES (%s) ON DUPLICATE KEY UPDATE id=LAST_INSERT_ID(id)',
            ['tenant'],
        )
        execute.assert_any_call(
            'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
            [8, 'tenant'],
        )
        execute.assert_any_call(
            'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
            [8, 'property_owner'],
        )
        audit.assert_called_once()

    @patch('console.views.load_founder_profile', return_value=None)
    @patch.dict(os.environ, {'ADMIN_GATE_PASSWORD_HASH': 'gate-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.bcrypt.hashpw', return_value=b'$2b$12$hashed-password')
    @patch('console.views.bcrypt.gensalt', return_value=b'$2b$12$salt')
    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.scalar', return_value=42)
    @patch('console.views.rows', side_effect=[[], [{'id': 3}]])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_create_another_admin_with_signup_credentials(
        self, atomic, rows, scalar, execute, audit, gensalt, hashpw, checkpw, founder_profile
    ):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-create/', {
            'section': 'access',
            'firstName': 'Asha',
            'lastName': 'Mrema',
            'username': ' Asha.Admin ',
            'email': ' ASHA@example.test ',
            'phone': '+255 700 000 000',
            'city': 'Dar es Salaam',
            'password': 'StrongPass123!',
            'confirmPassword': 'StrongPass123!',
            'confirmationPassword': 'founder-password',
        })

        self.assertRedirects(response, '/admin/admins/42/', fetch_redirect_response=False)
        checkpw.assert_called_once_with(b'founder-password', b'gate-hash')
        gensalt.assert_called_once_with(rounds=12)
        hashpw.assert_called_once_with(b'StrongPass123!', b'$2b$12$salt')
        execute.assert_any_call(
            'INSERT INTO users (username,email,phone,password_hash,status,email_verified_at) VALUES (%s,%s,%s,%s,\'active\',UTC_TIMESTAMP())',
            ['asha.admin', 'asha@example.test', '+255 700 000 000', '$2b$12$hashed-password'],
        )
        rows.assert_any_call(
            'SELECT id FROM users WHERE email=%s OR phone=%s OR username=%s FOR UPDATE',
            ['asha@example.test', '+255 700 000 000', 'asha.admin'],
        )
        execute.assert_any_call(
            'INSERT INTO user_profiles (user_id,first_name,last_name,avatar_url,city) VALUES (%s,%s,%s,%s,%s)',
            [42, 'Asha', 'Mrema', '/assets/default-avatar.svg', 'Dar es Salaam'],
        )
        execute.assert_any_call(
            'INSERT INTO user_roles (user_id,role_id,assigned_by) VALUES (%s,%s,NULL)',
            [42, 3],
        )
        execute.assert_any_call(
            'INSERT INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL)',
            [42],
        )
        audit.assert_called_once_with('administrator_created', 'user', 42, {'email': 'asha@example.test', 'username': 'asha.admin'})

    @patch('console.views.load_founder_profile', return_value=None)
    @patch.dict(os.environ, {'ADMIN_GATE_PASSWORD_HASH': 'gate-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_creation_rejects_weak_signup_password(self, atomic, rows, execute, checkpw, founder_profile):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-create/', {
            'firstName': 'Asha',
            'lastName': 'Mrema',
            'username': 'asha-admin',
            'email': 'asha@example.test',
            'phone': '+255 700 000 000',
            'city': 'Dar es Salaam',
            'password': 'password',
            'confirmPassword': 'password',
            'confirmationPassword': 'founder-password',
        })

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'at least 12 characters')
        self.assertContains(response, 'value="asha@example.test"')
        self.assertContains(response, 'value="asha-admin"')
        self.assertContains(response, 'value="Asha"')
        self.assertNotContains(response, 'value="password"')
        rows.assert_not_called()
        execute.assert_not_called()

    @patch('console.views.load_founder_profile', return_value=None)
    @patch.dict(os.environ, {'ADMIN_GATE_PASSWORD_HASH': 'gate-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=False)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_creation_requires_console_password_confirmation(self, atomic, rows, execute, checkpw, founder_profile):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-create/', {
            'firstName': 'Asha',
            'lastName': 'Mrema',
            'username': 'asha-admin',
            'email': 'asha@example.test',
            'phone': '+255 700 000 000',
            'city': 'Dar es Salaam',
            'password': 'StrongPass123!',
            'confirmPassword': 'StrongPass123!',
            'confirmationPassword': 'wrong-password',
        })

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'administrator password')
        self.assertContains(response, 'value="asha@example.test"')
        self.assertContains(response, 'name="formStep" value="2"')
        self.assertNotContains(response, 'value="wrong-password"')
        rows.assert_not_called()
        execute.assert_not_called()

    @patch('console.views.load_founder_profile', return_value=None)
    @patch.dict(os.environ, {'ADMIN_GATE_PASSWORD_HASH': 'gate-hash'})
    @patch('console.views.bcrypt.checkpw', return_value=True)
    @patch('console.views.execute')
    @patch('console.views.rows')
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_creation_rejects_invalid_username_and_retains_it(self, atomic, rows, execute, checkpw, founder_profile):
        self.authenticate_admin()

        response = self.client.post('/admin/action/admin-create/', {
            'firstName': 'Asha',
            'lastName': 'Mrema',
            'username': 'asha admin',
            'email': 'asha@example.test',
            'phone': '+255 700 000 000',
            'city': 'Dar es Salaam',
            'password': 'StrongPass123!',
            'confirmPassword': 'StrongPass123!',
            'confirmationPassword': 'founder-password',
        })

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Use a username of 3 to 120')
        self.assertContains(response, 'value="asha admin"')
        rows.assert_not_called()
        execute.assert_not_called()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', side_effect=[[{'id': 3}], [], []])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_assigning_admin_role_preserves_existing_account_credentials(self, atomic, rows, execute, audit):
        self.authenticate_admin()

        response = self.client.post('/admin/action/user-role/', {
            'id': '8',
            'role': 'administrator',
            'operation': 'assign',
            'section': 'access',
        })

        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        execute.assert_any_call(
            'INSERT IGNORE INTO user_roles (user_id,role_id,assigned_by) SELECT %s,id,NULL FROM roles WHERE name=%s',
            [8, 'administrator'],
        )
        execute.assert_any_call(
            'INSERT IGNORE INTO admin_access_profiles (user_id,managed_by) VALUES (%s,NULL)',
            [8],
        )
        self.assertNotIn('password_hash', execute.call_args.args[0])
        audit.assert_called_once_with('user_role_assign', 'user', 8, {'role': 'administrator'})

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 21}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_assign_an_agent_badge(self, atomic, rows, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/badge/', {'id': '21', 'label': 'Trusted host', 'duration': '30', 'section': 'badges'})
        self.assertRedirects(response, '/admin/?section=badges', fetch_redirect_response=False)
        execute.assert_any_call('UPDATE agent_badges SET expires_at=UTC_TIMESTAMP() WHERE agent_user_id=%s AND (expires_at IS NULL OR expires_at>UTC_TIMESTAMP())', [21])
        self.assertEqual(execute.call_args_list[-1].args[0], 'INSERT INTO agent_badges (agent_user_id,badge_label,starts_at,expires_at,assigned_by) VALUES (%s,%s,UTC_TIMESTAMP(),%s,NULL)')
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'id': 15, 'subaccount_id': 31}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_admin_can_approve_a_pending_subagent(self, atomic, rows, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/agent-status/', {'id': '15', 'status': 'approved', 'section': 'agents'})
        self.assertRedirects(response, '/admin/?section=agents', fetch_redirect_response=False)
        execute.assert_any_call('UPDATE users SET status=%s WHERE id=%s', ['active', 15])
        execute.assert_any_call('UPDATE agent_subaccounts SET status=%s WHERE id=%s', ['active', 31])
        audit.assert_called_once()

    @patch('console.views.audit')
    @patch('console.views.execute')
    @patch('console.views.rows', return_value=[{'sid': 'session-1', 'data': '{"user":{"id":8}}'}])
    @patch('console.views.transaction.atomic', return_value=nullcontext())
    def test_mfa_reset_clears_configuration_and_revokes_api_sessions(self, atomic, rows, execute, audit):
        self.authenticate_admin()
        response = self.client.post('/admin/action/mfa-reset/', {'id': '8', 'section': 'access'})
        self.assertRedirects(response, '/admin/?section=access', fetch_redirect_response=False)
        execute.assert_any_call('UPDATE users SET mfa_enabled=FALSE,mfa_secret_encrypted=NULL WHERE id=%s', [8])
        execute.assert_any_call('DELETE FROM web_sessions WHERE sid=%s', [rows.return_value[0]['sid']])