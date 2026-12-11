# Свадебный сайт: статичные файлы, которые раздаёт Caddy по HTTP.
# Домен и HTTPS — на nginx сервера, он проксирует в контейнер.
FROM caddy:2-alpine

COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY deploy/docker-entrypoint.sh /docker-entrypoint.sh
# sed — на случай, если git на Windows сохранил скрипт с CRLF
RUN sed -i 's/\r$//' /docker-entrypoint.sh /etc/caddy/Caddyfile \
 && chmod +x /docker-entrypoint.sh

# Только файлы сайта. js/config.js не копируется: его создаёт
# docker-entrypoint.sh при запуске из RSVP_ENDPOINT в .env.
COPY index.html links.html artem-i-diana.ics favicon.svg /srv/
COPY css/ /srv/css/
COPY images/ /srv/images/
COPY js/main.js /srv/js/

ENTRYPOINT ["/docker-entrypoint.sh"]
