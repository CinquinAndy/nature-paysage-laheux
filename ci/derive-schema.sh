#!/usr/bin/env bash
# Contrôle de dérive du schéma : compare la configuration Payload au dernier instantané de src/migrations.
#
# Pourquoi : ci/smoke-seed.ts pousse le schéma depuis la configuration, alors que la production n'a que les
# migrations. Une mise à jour de Payload qui ajoute une colonne sans migration passait donc la CI au vert et
# cassait le build de production (c'est arrivé : #701, réparée par #705).
#
# Aucune base n'est jointe : drizzle compare deux descriptions du schéma. Les variables sont factices.
# Le code de sortie ne suffit pas (la CLI Payload peut sortir en 0 sans rien faire, voir src/scripts/migrate.ts) :
# on exige aussi la ligne qui prouve que la comparaison a eu lieu, et un dossier de migrations inchangé.
set -uo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain src/migrations)" ]; then
	echo "src/migrations contient déjà des changements non enregistrés : contrôle impossible." >&2
	exit 1
fi

export PAYLOAD_SECRET=factice DATABASE_URI=postgres://x:x@127.0.0.1:1/x \
	S3_BUCKET=x S3_ENDPOINT=http://127.0.0.1:1 S3_ACCESS_KEY_ID=x S3_SECRET_ACCESS_KEY=x S3_REGION=auto \
	NEXT_PUBLIC_SERVER_URL=http://127.0.0.1:3000

log=$(mktemp)
trap 'rm -f "$log"' EXIT
# Entrée standard vide : sur un renommage, drizzle pose une question et doit échouer au lieu d'attendre.
pnpm exec payload migrate:create derive --skip-empty </dev/null 2>&1 | tee "$log"
code=$?

problem=''
[ "$code" -eq 0 ] || problem="la commande est sortie en code $code"
grep -q 'statements generation complete' "$log" || problem="${problem:+$problem ; }la comparaison n'est pas allée au bout"
changes=$(git status --porcelain src/migrations)
[ -z "$changes" ] || problem="${problem:+$problem ; }une migration serait nécessaire"

if [ -n "$problem" ]; then
	echo "$changes"
	find src/migrations -name '*_derive.ts' -exec cat {} +
	echo "::error::Payload ou la configuration change le schéma ($problem) : ajouter une migration rejouable (IF NOT EXISTS / IF EXISTS) avec son .json, voir src/scripts/migrate.ts"
	exit 1
fi
echo "Schéma : la configuration correspond au dernier instantané de src/migrations."
