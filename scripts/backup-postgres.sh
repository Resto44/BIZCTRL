#!/usr/bin/env bash
# PostgreSQL component only. Never use this as proof of full Supabase recovery.
# Run on a trusted ephemeral host with an imported owner public key, outside CI logs.
set -euo pipefail
umask 077
ref=mqubwgbppncldyiicbtu
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ $# == 1 && $1 == /* && -d $1 ]] || fail 'Expected an absolute private output directory'
[[ ${PGHOST:-} == "db.$ref.supabase.co" && ${PGPORT:-5432} == 5432 ]] || fail 'Unexpected database endpoint'
[[ ${PGUSER:-} == bizctrl_backup && -n ${PGPASSWORD:-} ]] || fail 'Missing dedicated backup login'
[[ -r ${PGSSLROOTCERT:-} && ${BACKUP_FINGERPRINT:-} =~ ^[A-Fa-f0-9]{40}$ ]] || fail 'Missing CA or owner key fingerprint'
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGPASSFILE
export PGDATABASE=postgres PGSSLMODE=verify-full PGCONNECT_TIMEOUT=15 PGOPTIONS='-c default_transaction_read_only=on'
for tool in psql pg_dump pg_restore gpg sha256sum; do command -v "$tool" >/dev/null || fail "Missing $tool"; done
gpg --batch --list-keys "$BACKUP_FINGERPRINT" >/dev/null 2>&1 || fail 'Missing public key'
dir=$(mktemp -d "$1/bizctrl-XXXXXXXX")
trap 'rm -f "$dir/db.dump" "$dir/list" "$dir/db.gpg.part"' EXIT
cd "$dir"
# Do not expose server diagnostics or object names in build logs.
ok=$(psql -XwAtq -v ON_ERROR_STOP=1 -c "select current_user='bizctrl_backup' and current_setting('transaction_read_only')='on' and not rolsuper and not rolcreatedb and not rolcreaterole and not rolreplication and to_regclass('public.debt_records') is not null from pg_roles where rolname=current_user" 2>/dev/null) || fail 'Connection check failed'
[[ $ok == t ]] || fail 'Source check failed'
pg_dump -w -Fc --lock-wait-timeout=10s -f db.dump 2>/dev/null || fail 'Database dump failed'
unset PGPASSWORD
pg_restore -l db.dump >list 2>/dev/null || fail 'Unreadable archive'
for entry in 'public debt_records' 'public supplier_invoices' 'auth users' 'storage objects'; do
  grep -Fq " TABLE DATA $entry " list || fail 'Required table missing'
done
pg_restore --file=/dev/null db.dump 2>/dev/null || fail 'Archive decoding failed'
gpg --batch --no-options --trust-model always --recipient "$BACKUP_FINGERPRINT" --output db.gpg.part --encrypt db.dump 2>/dev/null || fail 'Encryption failed'
mv db.gpg.part db.gpg
sha256sum db.gpg > db.gpg.sha256
sha256sum -c db.gpg.sha256
printf '%s\n' 'PostgreSQL archive only. Roles, Storage binaries, Drive upload and isolated restore remain unverified.'
