# Staging invitation onboarding

New route `/auth/accept` lets invited testers set their password before
their user ID is allowlisted in the admin_users table. No business data
is queried on this route, and RLS remains enforced for business data.

1. Clone the fix/security-time-entry-audit branch into a distinct
   local directory cleaning-manager-staging. Never overwrite original.
2. Set ONLY the Staging project URL/publishable key in its .env.local.
   Never use secret/service_role keys in browser code.
3. Run npm install and npm run dev -- -p 3001.
4. After localhost:3001/auth/accept works, set Staging Supabase
   Authentication > URL Configuration Site URL to
   http://localhost:3001/auth/accept (allowed Redirect URLs may remain
   http://localhost:3001/** for local testing).
5. Issue a new invitation. The former link was invalid/expired.
   A pre-existing invited Auth user may require a recovery flow or
   dashboard user action; do not delete live users.
6. Once the password is set, create the authorized Staging developer
   membership by selecting the Staging Auth user ID via trusted SQL.
7. MFA registration and RLS API-level checks still remain to be tested.

Keep production's environment and login entirely separate. Git branches
are NOT deployed automatically from this branch.
