#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  echo 'Missing .env: copy .env.example and configure PostgreSQL.' >&2
  exit 1
fi
mkdir -p backups
chmod 700 backups
# Compose reads .env; use the configured container variables, without sourcing shell code.
output="backups/$(date -u +%Y%m%dT%H%M%SZ)-$$.sql.gz"
partial="${output}.partial"
trap 'rm -f "$partial"' EXIT
if docker compose --env-file .env exec -T postgres sh -c 'PGPASSWORD="$POSTGRES_PASSWORD" pg_dump --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$partial"; then
  mv "$partial" "$output"
  printf 'Backup created: %s\n' "$output"
else
  echo 'Backup failed; incomplete file removed.' >&2
  exit 1
fi
