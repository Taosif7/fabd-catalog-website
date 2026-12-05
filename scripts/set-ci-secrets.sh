#!/usr/bin/env bash
# Run while logged into GitHub as Taosif7 (personal):
#   gh auth login
#   ./scripts/set-ci-secrets.sh /path/to/github-actions-deploy.json
set -euo pipefail

REPO="Taosif7/fabd-catalog-website"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/web/.env"
SA_FILE="${1:-}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE"
  exit 1
fi

if [[ -z "$SA_FILE" || ! -f "$SA_FILE" ]]; then
  echo "Usage: $0 /path/to/firebase-service-account.json"
  exit 1
fi

ACTIVE="$(gh api user --jq .login)"
if [[ "$ACTIVE" != "Taosif7" && "$ACTIVE" != "taosif7" ]]; then
  echo "Active gh user is '$ACTIVE'. Switch to personal Taosif7 first:"
  echo "  gh auth login"
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

gh secret set FIREBASE_SERVICE_ACCOUNT --repo "$REPO" < "$SA_FILE"
gh secret set VITE_FIREBASE_API_KEY --repo "$REPO" --body "${VITE_FIREBASE_API_KEY}"
gh secret set VITE_FIREBASE_AUTH_DOMAIN --repo "$REPO" --body "${VITE_FIREBASE_AUTH_DOMAIN}"
gh secret set VITE_FIREBASE_PROJECT_ID --repo "$REPO" --body "${VITE_FIREBASE_PROJECT_ID}"
gh secret set VITE_FIREBASE_STORAGE_BUCKET --repo "$REPO" --body "${VITE_FIREBASE_STORAGE_BUCKET}"
gh secret set VITE_FIREBASE_MESSAGING_SENDER_ID --repo "$REPO" --body "${VITE_FIREBASE_MESSAGING_SENDER_ID}"
gh secret set VITE_FIREBASE_APP_ID --repo "$REPO" --body "${VITE_FIREBASE_APP_ID}"
gh secret set VITE_FIREBASE_MEASUREMENT_ID --repo "$REPO" --body "${VITE_FIREBASE_MEASUREMENT_ID}"
gh secret set VITE_WHATSAPP_NUMBER --repo "$REPO" --body "${VITE_WHATSAPP_NUMBER}"

echo "Secrets set on $REPO"
gh secret list --repo "$REPO"
