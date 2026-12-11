#!/bin/sh
# Запуск контейнера: создаёт js/config.js из .env (адрес анкеты и контакты)
# и запускает Caddy.
set -eu

# --- Адрес анкеты: без правильного адреса контейнер не запускается --------
endpoint="${RSVP_ENDPOINT:-}"
pattern='^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$'

if [ -z "$endpoint" ]; then
  echo "ВНИМАНИЕ: RSVP_ENDPOINT в .env не задан — анкета будет показывать гостям ошибку отправки." >&2
elif ! printf '%s' "$endpoint" | grep -Eq "$pattern"; then
  echo "ОШИБКА: RSVP_ENDPOINT должен выглядеть как https://script.google.com/macros/s/…/exec" >&2
  echo "Сейчас: $endpoint" >&2
  case "$endpoint" in
    *googleusercontent.com*)
      echo "Это адрес, на который браузер перешёл после открытия /exec, для анкеты он не подходит." >&2
      echo "Нужен адрес из окна развертывания в Apps Script — он заканчивается на /exec." >&2
      ;;
  esac
  exit 1
fi

# --- Контакты: неверное значение не роняет сайт, строка просто скрывается --
phone="${CONTACT_PHONE:-}"
if [ -n "$phone" ] && ! printf '%s' "$phone" | grep -Eq '^\+?[0-9 ()-]{6,20}$'; then
  echo "ВНИМАНИЕ: CONTACT_PHONE «$phone» не похож на телефон (пример: +7 999 123-45-67) — строка телефона скрыта." >&2
  phone=""
fi

telegram="${CONTACT_TELEGRAM:-}"
if [ -n "$telegram" ] && ! printf '%s' "$telegram" | grep -Eq '^(https://t\.me/|@)?[A-Za-z0-9_]{4,32}$'; then
  echo "ВНИМАНИЕ: CONTACT_TELEGRAM «$telegram» не похож на ник Telegram (пример: diana_ivanova) — строка Telegram скрыта." >&2
  telegram=""
fi

cat > /srv/js/config.js <<EOF
// Создан при запуске контейнера из .env
window.WEDDING_CONFIG = {
  rsvpEndpoint: "$endpoint",
  contactPhone: "$phone",
  contactTelegram: "$telegram",
};
EOF

echo "Сайт запущен (порт 80 внутри контейнера)"
echo "  анкета:   ${endpoint:-не настроена}"
echo "  телефон:  ${phone:-не указан}"
echo "  telegram: ${telegram:-не указан}"
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
