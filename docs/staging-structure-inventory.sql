-- Cleaning Manager: read-only inventory for an accurate STAGING schema baseline
-- Run this on the ORIGINAL Cleaning Manager SQL Editor, NOT on Staging.
-- Exports database structure only. Contains NO rows from business tables.
-- IMPORTANT: inspect function definitions before sharing; custom SQL can
-- theoretically contain hardcoded secrets.
-- The results can be exported as CSV; select "No limit" if truncated.

WITH target_tables AS (
  SELECT c.oid, n.nspname, c.relname
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r','p')
    AND c.relname IN (
      'admin_users','clients','properties','employees',
      'jobs','job_assignments','job_payments','time_entries'
    )
),
inventory AS (
  SELECT 'constraint'::text AS object_type,
    'public.' || t.relname AS target,
    k.conname::text AS object_name,
    pg_get_constraintdef(k.oid, true) AS definition
  FROM pg_constraint k
  JOIN target_tables t ON t.oid = k.conrelid

  UNION ALL
  SELECT 'index', 'public.' || t.relname,
    i.relname, pg_get_indexdef(ix.indexrelid)
  FROM pg_index ix
  JOIN target_tables t ON t.oid = ix.indrelid
  JOIN pg_class i ON i.oid = ix.indexrelid

  UNION ALL
  SELECT 'trigger', 'public.' || t.relname,
    tr.tgname, pg_get_triggerdef(tr.oid, true)
  FROM pg_trigger tr
  JOIN target_tables t ON t.oid = tr.tgrelid
  WHERE NOT tr.tgisinternal

  UNION ALL
  SELECT 'policy', 'public.' || p.tablename,
    p.policyname, concat(
      'type=', p.permissive, '; roles=', p.roles::text,
      '; operation=', p.cmd,
      '; using=', coalesce(p.qual,'<none>'),
      '; with_check=', coalesce(p.with_check,'<none>')
    )
  FROM pg_policies p
  WHERE p.schemaname = 'public'
    AND p.tablename IN (SELECT relname FROM target_tables)

  UNION ALL
  SELECT 'function', n.nspname || '.' || fn.proname,
    pg_get_function_identity_arguments(fn.oid),
    pg_get_functiondef(fn.oid)
  FROM pg_proc fn
  JOIN pg_namespace n ON n.oid = fn.pronamespace
  WHERE n.nspname IN ('private','public')
    AND fn.prokind IN ('f','p')
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_proc'::regclass
        AND d.objid = fn.oid
        AND d.deptype = 'e'
    )

  UNION ALL
  SELECT 'grant', 'public.' || g.table_name,
    g.grantee || ':' || g.privilege_type,
    'GRANT ' || g.privilege_type || ' on public.' ||
      g.table_name || ' to ' || g.grantee
  FROM information_schema.role_table_grants g
  WHERE g.table_schema = 'public'
    AND g.table_name IN (SELECT relname FROM target_tables)
    AND g.grantee IN ('anon','authenticated','PUBLIC')
)
SELECT object_type, target, object_name, definition
FROM inventory
ORDER BY object_type, target, object_name;
