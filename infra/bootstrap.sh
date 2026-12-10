#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 -v password="$POSTGRES_PASSWORD" --username postgres --dbname postgres <<'SQL'
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator login password :'password' noinherit;
grant anon, authenticated to authenticator;
create role supabase_auth_admin login password :'password' noinherit;
create schema auth authorization supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth, public;
grant usage on schema auth to anon, authenticated;
create schema _realtime;
create schema realtime;
create role supabase_admin login superuser replication password :'password';
create publication supabase_realtime;
SQL
