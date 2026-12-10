#!/bin/sh
# Start local Supabase Auth, PostgREST and Realtime for a two-person demo.
set -eu
cd "$(dirname "$0")"
default_state="${XDG_STATE_HOME:-${HOME}/.local/state}/by-chance"
if [ ! -w "$HOME" ] && [ -z "${XDG_STATE_HOME:-}" ]; then
  default_state="${TMPDIR:-/tmp}/by-chance-stack"
fi
state_dir="${BY_CHANCE_STATE_DIR:-$default_state}"
public_config="${BY_CHANCE_PUBLIC_CONFIG:-/tmp/by-chance-supabase-public.json}"
node config.mjs init "$state_dir"
compose() {
  docker compose --env-file "$state_dir/stack.env" -f compose.yaml "$@"
}
compose up -d
curl -fsS --retry 30 --retry-all-errors --retry-delay 1 http://127.0.0.1:54321/auth/v1/health >/dev/null
# PostgREST presents the packed JWT claims using its current settings format.
compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;
SQL
for migration in ../supabase/migrations/*.sql; do
  [ -f "$migration" ] || continue
  migration_id=$(basename "$migration")
  applied=$(compose exec -T db psql -U postgres -At -v ON_ERROR_STOP=1 <<SQL
create schema if not exists chance_infra;
create table if not exists chance_infra.migrations (id text primary key);
select id from chance_infra.migrations where id = '$migration_id';
SQL
)
  if ! printf '%s\n' "$applied" | grep -Fxq "$migration_id"; then
    { cat "$migration"; printf "\ninsert into chance_infra.migrations values ('%s');\nnotify pgrst, 'reload schema';\n" "$migration_id"; } |
      compose exec -T db psql -U postgres -1 -v ON_ERROR_STOP=1
  fi
done
node config.mjs publish "$state_dir" "$public_config"
printf '%s\n' 'Local Supabase is ready.'
