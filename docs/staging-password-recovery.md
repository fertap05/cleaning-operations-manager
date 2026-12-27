# Existing confirmed Staging user: password recovery

If the user already exists in Staging Auth with
invited_at, email_confirmed_at and last_sign_in_at non-null,
do not delete/reinvite or copy production passwords.

1. In Staging Authentication > URL Configuration, set Site URL to
   http://localhost:3001/auth/accept and allow http://localhost:3001/**.
2. Confirm .env.local in cleaning-manager-staging points to the Staging
   Supabase URL and its sb_publishable_ key, not production.
3. Run npm run dev -- -p 3001, then open
   http://localhost:3001/auth/forgot-password.
4. Enter the existing confirmed Staging account email. The UI requests
   a reset through Supabase Auth, with redirectTo=origin/auth/accept.
   No account existence details are shown.
5. Open the newest password recovery email, not the expired invite.
   The link should land on /auth/accept with an authenticated recovery
   session. Set a unique 12+ character password; it signs the user out.
6. Bootstrap Staging admin membership separately through trusted SQL:
   INSERT INTO public.admin_users(user_id,role,is_active)
   SELECT id,'developer',true FROM auth.users WHERE email='TEST_EMAIL'
   ON CONFLICT(user_id) DO UPDATE
   SET role=excluded.role,is_active=true;
   Do this ONLY on Cleaning Manager Staging with email replaced by that
   user's confirmed email. Do not save personal emails to Git.
7. Log into localhost:3001/login and complete TOTP/MFA enrollment.
   Do not apply mandatory-MFA database policy until MFA has been
   enrolled and tested with both aal1 and aal2 sessions.

Reminder: public password recovery does NOT create new accounts and
has no business table access. Supabase Auth may throttle repeated emails.
The API and data access security must be tested independently.
