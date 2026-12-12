#!/bin/sh
# Резервная копия базы лагеря: npm run backup
# Копии складываются в server/backups, хранятся последние 30.
# Восстановление: pg_restore --clean --if-exists -d jeruy_camp backups/<файл>.dump
set -e
cd "$(dirname "$0")/.."
DB="${DATABASE_URL:-postgresql:///jeruy_camp}"
mkdir -p backups
F="backups/jeruy_camp_$(date +%Y-%m-%d_%H-%M).dump"
pg_dump --format=custom --schema=camp --file="$F" "$DB"
ls -1t backups/*.dump | tail -n +31 | xargs rm -f 2>/dev/null || true
echo "Резервная копия: server/$F ($(du -h "$F" | cut -f1))"
