-- Cleaning Manager STAGING ONLY: create the initial five business tables.
-- Reconstructed from the original schema's exported column and constraint inventories.
-- This file does NOT contain any customer/employee rows.
-- Do NOT execute on Cleaning Manager original or Dulce Cafecito.
BEGIN;

-- Safety stop: refuse to initialize a database containing an existing
-- Cleaning Manager schema. Do not remove this guard.
DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p')
      AND c.relname IN (
        'admin_users','clients','properties','employees',
        'jobs','job_assignments','job_payments','time_entries'
      )
  ) THEN
    RAISE EXCEPTION 'STOP: Business tables already exist. This SQL is STAGING-only.';
  END IF;
END
$guard$;

CREATE TABLE public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text,
  phone text,
  secondary_phone text,
  email text,
  preferred_contact_method text,
  general_notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text,
  phone text,
  role text NOT NULL DEFAULT 'employee',
  is_owner boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  default_hourly_rate numeric,
  general_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  property_name text NOT NULL,
  address_line1 text NOT NULL,
  address_line2 text,
  city text,
  state text,
  zip_code text,
  property_type text,
  access_type text,
  access_code text,
  usual_price numeric,
  estimated_duration_minutes integer,
  usual_day_of_week integer,
  usual_start_time time,
  frequency_type text,
  employee_notes text,
  private_notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  job_date date NOT NULL,
  start_time time,
  estimated_end_time time,
  status text NOT NULL DEFAULT 'scheduled',
  price numeric,
  employee_notes text,
  private_notes text,
  is_extra_job boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancellation_reason text,
  original_job_id uuid REFERENCES public.jobs(id)
);

CREATE TABLE public.job_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT job_assignments_job_id_employee_id_key UNIQUE (job_id, employee_id)
);

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.job_assignments ENABLE ROW LEVEL SECURITY;

-- No read/write authorization until a later migration installs
-- a strict allowlist policy.
REVOKE ALL ON TABLE public.clients, public.employees, public.properties,
  public.jobs, public.job_assignments
FROM PUBLIC, anon, authenticated;

COMMIT;

-- Next on STAGING only, in order:
-- 20261117_secure_admin_mvp.sql
-- 20261118_finance_time.sql
-- 20261118_time_audit_void.sql
-- 20261118_business_audit.sql
-- supabase/staging/99_restrict_privileges.sql
-- Do not activate the mandatory MFA policy before test users enroll.
