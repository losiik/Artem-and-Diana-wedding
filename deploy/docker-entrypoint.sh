#!/bin/sh
# Запуск контейнера: создаёт js/config.js из RSVP_ENDPOINT (.env) и запускает Caddy.
set -eu

endpoint="${RSVP_ENDPOINT:-}"
pattern='^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'

if [ -z "$endpoint" ]; then
  echo "ВНИМАНИЕ: RSVP_ENDPOINT в .env не задан — анкета будет показывать гостям ошибку отправки." >&2
elif ! printf '%s' "$endpoint" | grep -Eq "$pattern"; then
  echo "ОШИБКА: RSVP_ENDPOINT должен выглядеть как https://script.google.com/macros/s/…/exec" >&2
  echo "Сейчас: $endpoint" >&2
  exit 1
fi

cat > /srv/js/config.js <<EOF
// Создан при запуске контейнера из RSVP_ENDPOINT в .env
window.WEDDING_CONFIG = {
  rsvpEndpoint: "$endpoint",
};
EOF

echo "Сайт запущен (порт 80 внутри контейнера); анкета: ${endpoint:-не настроена}"
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
