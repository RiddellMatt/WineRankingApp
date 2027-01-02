import { readFileSync, readdirSync } from 'node:fs'

/**
 * Issue #593: the database the friends tests run on, for PGlite (in memory) and
 * for a real Postgres: supabase/schema.sql, every migration in order, and one
 * person of each kind.
 */

export const DIR = 'supabase/migrations'
export const STEP_1 = '20261226_friend_profiles_and_lookup_limit.sql'
export const STEP_2 = '20261227_profiles_owner_only.sql'

/**
 * Don't run here, and don't touch profiles: schema.sql already has the first
 * four, and the last two sort before the file that makes their table. Add a
 * migration only if it needs something this database lacks, such as cron.
 */
const SKIPPED = new Set([
  '20260827_activity_reactions.sql',
  '20260827_milestone_notifications.sql',
  '20260827_notifications.sql',
  '20260827_passport_journeys.sql',
  '20261122_gemini_model_sample_source.sql',
  '20261122_gemini_model_sample_unavailable.sql',
])

export const ROLES = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
`
/** What Supabase Auth would make itself. */
const AUTH = `
  create schema auth;
  create table auth.users (
    id uuid primary key, email text, raw_user_meta_data jsonb default '{}',
    is_anonymous boolean not null default false, created_at timestamptz default now(), banned_until timestamptz,
    encrypted_password varchar(255), email_confirmed_at timestamptz, confirmation_token varchar(255), confirmation_sent_at timestamptz
  );
  create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, created_at timestamptz default now(), refreshed_at timestamp);
  create table auth.audit_log_entries (
    instance_id uuid, id uuid primary key, payload json, created_at timestamptz, ip_address varchar(64) not null default ''
  );
  alter table auth.audit_log_entries enable row level security;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  create function auth.uid() returns uuid language sql stable
    as $$ select (auth.jwt() ->> 'sub')::uuid $$;
`
/** Storage, and Supabase's default grants on new tables and functions. */
export const STORAGE_AND_GRANTS = `
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, created_at timestamptz default now(), updated_at timestamptz default now(), metadata jsonb, version text, owner uuid, owner_id text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql as $$ select string_to_array(name, '/') $$;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

/** The parts of Supabase the migrations lean on. */
export const SUPABASE = ROLES + AUTH + STORAGE_AND_GRANTS

/** Each file to run, in order: Supabase's parts, the schema, then the migrations up to and including `upTo`. */
export function schemaFiles(upTo?: string): { name: string; sql: string }[] {
  const files = readdirSync(DIR).filter((name) => name.endsWith('.sql')).sort()
  const wanted = files.slice(0, upTo ? files.indexOf(upTo) + 1 : files.length).filter((name) => !SKIPPED.has(name))
  return [
    { name: "Supabase's parts", sql: SUPABASE },
    { name: 'schema.sql', sql: readFileSync('supabase/schema.sql', 'utf8') },
    ...wanted.map((name) => ({ name, sql: readFileSync(`${DIR}/${name}`, 'utf8') })),
  ]
}

/** The undo written at the end of a migration, as SQL. */
export function undoOf(file: string): string {
  const text = readFileSync(`${DIR}/${file}`, 'utf8')
  const undo = text.slice(text.indexOf('-- To undo'))
  return undo.split('\n').filter((line) => line.startsWith('--   ')).map((line) => line.slice(5)).join('\n')
}

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
/** Everyone is named by what they are to the owner. */
export const OWNER = id(1)
export const FRIEND = id(2)
export const ASKED_OWNER = id(3)
export const ASKED_BY_OWNER = id(4)
export const DECLINED = id(5)
export const STRANGER = id(6)
export const BLOCKED_BY_OWNER = id(7)
export const BLOCKED_OWNER = id(8)
export const GUEST = id(9)
export const email = (person: string) => `person${Number(person.slice(-2))}@example.com`
export const PHOTO = `https://wqkllahjpusemdpznxfb.supabase.co/storage/v1/object/public/avatars/${OWNER}/avatar.jpg?v=1`

const quoted = (value: string) => `'${value.replaceAll("'", "''")}'`

/** Everyone, and what they are to the owner. The blocked two are still friends underneath, so only the block keeps them out. */
export const PEOPLE_SQL = [
  ...[OWNER, FRIEND, ASKED_OWNER, ASKED_BY_OWNER, DECLINED, STRANGER, BLOCKED_BY_OWNER, BLOCKED_OWNER, GUEST].map(
    (person) => `insert into auth.users (id, email, raw_user_meta_data, is_anonymous) values ('${person}', ${
      person === GUEST ? 'null' : quoted(email(person))
    }, '{"display_name":"Name ${Number(person.slice(-2))}"}', ${person === GUEST});`,
  ),
  `update public.profiles set taste_prior = '{"v":1}', avatar_url = ${quoted(PHOTO)} where id = '${OWNER}';`,
  `insert into public.user_blocks (blocker_id, blocked_id) values ('${OWNER}', '${BLOCKED_BY_OWNER}'), ('${BLOCKED_OWNER}', '${OWNER}');`,
  ...[
    [OWNER, FRIEND, 'accepted'],
    [ASKED_OWNER, OWNER, 'pending'],
    [OWNER, ASKED_BY_OWNER, 'pending'],
    [DECLINED, OWNER, 'declined'],
    [BLOCKED_BY_OWNER, OWNER, 'accepted'],
    [OWNER, BLOCKED_OWNER, 'accepted'],
  ].map(([from, to, status]) => `insert into public.friendships (requester_id, addressee_id, status) values ('${from}', '${to}', '${status}');`),
].join('\n')

/** Every rule and function a pasted file could change: policies, functions with who may call them, triggers, columns, constraints, table grants and buckets. */
export const RULES_SQL = `
  select 'policy' as kind, format('%s.%s %s', schemaname, tablename, policyname) as name, concat_ws(' | ', cmd, permissive, roles::text, qual, with_check) as is from pg_policies
  union all select 'function', oid::regprocedure::text, regexp_replace(pg_get_functiondef(oid), '\\s+', ' ', 'g') || coalesce((select string_agg(who::text, ',' order by who::text) from unnest(proacl) as who), '') from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace) and prokind = 'f'
  union all select 'trigger', format('%s %s', tgrelid::regclass, tgname), pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
  union all select 'column', format('%s.%s', attrelid::regclass, attname), concat_ws(' | ', atttypid::regtype, attnotnull, attacl) from pg_attribute join pg_class c on c.oid = attrelid where relnamespace = 'public'::regnamespace and relkind = 'r' and attnum > 0
  union all select 'constraint', format('%s %s', conrelid::regclass, conname), pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all select 'table', oid::regclass::text, concat_ws(' | ', relrowsecurity, (select string_agg(who::text, ',' order by who::text) from unnest(relacl) as who)) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v', 'i')
  union all select 'bucket', id, concat_ws(' | ', public, file_size_limit, allowed_mime_types) from storage.buckets
  order by 1, 2`
