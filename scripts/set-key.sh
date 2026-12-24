#!/bin/bash
# Saves an Anthropic API key for the request box: npm run set-key
# The key is typed or pasted hidden, kept only in .env.local (git-ignored,
# readable by this Mac account only), and never printed.
set -euo pipefail
cd "$(dirname "$0")/.."
read -rsp "Paste the key (it stays hidden), then press Return: " key
echo
key="$(printf '%s' "$key" | tr -d '[:space:]')"
case "$key" in
  sk-ant-*) ;;
  *) echo "That does not look like an Anthropic key (they start with sk-ant-). Nothing was changed."; exit 1 ;;
esac
umask 077
tmp="$(mktemp .env.local.XXXXXX)"
trap 'rm -f "$tmp"' EXIT
if [ -f .env.local ]; then grep -v '^ANTHROPIC_API_KEY=' .env.local > "$tmp" || true; fi
printf 'ANTHROPIC_API_KEY=%s\n' "$key" >> "$tmp"
mv "$tmp" .env.local
echo "Key saved."
if command -v pm2 >/dev/null 2>&1; then
  if pm2 restart chief-app >/dev/null; then echo "App restarted. Reload This week in the browser."; else echo "Now run: pm2 restart chief-app"; fi
else
  echo "Now restart the app."
fi
