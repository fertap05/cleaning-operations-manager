# Cleaning Manager — Staging bootstrap (schema only)

The source inventories contain **86 columns** and **105 catalog entries**
(27 constraints, 14 indexes, 8 policies, 4 functions, one trigger,
51 privileges). The initial five tables in this folder were reconstructed
from those exported definitions and contain **NO business rows**.

## Where to run

Run only in the **NEW, EMPTY Cleaning Manager Staging Supabase project**.
Never select the original Cleaning Manager or Dulce Cafecito project.
These are manual SQL Editor steps; SQL Editor queries may not appear in
Supabase's migration history automatically.

## Execute in this precise order (one complete file per SQL Editor query)

1. supabase/staging/00_core_schema.sql
2. supabase/migrations/20261117_secure_admin_mvp.sql
3. supabase/migrations/20261118_finance_time.sql
4. supabase/migrations/20261118_time_audit_void.sql
5. supabase/migrations/20261118_business_audit.sql
6. supabase/staging/99_restrict_privileges.sql

Check for success after every execution. If an error occurs, STOP and
investigate without continuing or trying to repair grants by granting anon.

Do NOT yet execute supabase/migrations/20261118_enforce_mfa.sql.
MFA database enforcement is a separate, later step only after admin
test accounts have enrolled and verified TOTP.

## Verification queries (read-only)

SELECT tablename, policyname FROM pg_policies
WHERE schemaname='public' ORDER BY tablename, policyname;

SELECT role, count(*) FROM public.admin_users GROUP BY role;

SELECT c.relname, c.relrowsecurity AS rls_enabled,
  has_table_privilege('anon',c.oid,'SELECT') AS anon_can_read,
  has_table_privilege('authenticated',c.oid,'TRUNCATE') AS logged_in_can_truncate
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN
  ('admin_users','clients','employees','properties','jobs',
   'job_assignments','job_payments','time_entries')
  AND c.relkind='r'
ORDER BY c.relname;

Expected: 8 RLS policies, 0 admin users until a STAGING test
user is invited and allowlisted, anon SELECT false and TRUNCATE false.

## Remaining schema verification

The CSVs did not include column typmod detail, privileges on functions or
other Supabase-managed customizations. Before claiming schema equivalence,
take a schema-only official Supabase CLI pull/dump, review it for secrets,
and compare against this reconstructed schema. Avoid remote db reset/push
against the original project until migration history is reconciled.

The original inventory contains authenticated TRUNCATE permissions on all
eight tables. RLS does NOT protect TRUNCATE. Prepare and review a separate
production hardening change after taking verified backups.
See PostgreSQL row security documentation for details.

Staging test accounts use their own Supabase Auth user IDs, not
the production users. Never import client, payment or access-code data.
