-- Cleaning Manager STAGING ONLY: least-privilege hardening after migrations.
-- PostgreSQL TRUNCATE is not governed by RLS. Revoke excess grants.
-- Do not run this on Cleaning Manager original or Dulce Cafecito.
BEGIN;
DO $guard$
BEGIN
  IF to_regclass('public.clients') IS NULL
    OR to_regclass('public.admin_users') IS NULL
    OR to_regclass('public.time_entries') IS NULL
    OR to_regclass('private.time_entry_audit') IS NULL THEN
    RAISE EXCEPTION 'STOP: Run all core, auth, payments and time-audit migrations first.';
  END IF;
END
$guard$;

REVOKE ALL ON TABLE
  public.admin_users, public.clients, public.employees,
  public.properties, public.jobs, public.job_assignments,
  public.job_payments, public.time_entries
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.admin_users TO authenticated;

GRANT SELECT, INSERT, UPDATE ON TABLE
  public.clients, public.employees, public.properties,
  public.jobs, public.job_payments, public.time_entries
TO authenticated;

-- The invoker save_job function replaces crew membership atomically.
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.job_assignments TO authenticated;

-- Voided open shifts must no longer block an employee from clocking in.
DROP INDEX IF EXISTS public.idx_time_entry_one_open_per_employee;
CREATE UNIQUE INDEX idx_time_entry_one_open_per_employee
  ON public.time_entries (employee_id)
  WHERE ended_at IS NULL AND voided_at IS NULL;

DROP POLICY IF EXISTS "members see their account" ON public.admin_users;
CREATE POLICY "members see their account" ON public.admin_users
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) AND is_active IS TRUE);
COMMIT;

-- Verify table privileges and RLS through read-only SQL and API-level tests.
-- Do not deploy to production merely because this migration succeeded.
