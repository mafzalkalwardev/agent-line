#!/bin/sh
# Copy the nginx Let's Encrypt certificate onto Asterisk transport-tls and reload PJSIP.
# Run on the VPS as root. Does not print certificate or key material.
set -eu

CERT_NAME="${CERT_NAME:-agentline.induswebagency.com}"
LIVE="${RENEWED_LINEAGE:-/etc/letsencrypt/live/${CERT_NAME}}"
FULLCHAIN="${LIVE}/fullchain.pem"
PRIVKEY="${LIVE}/privkey.pem"
CONTAINER="${ASTERISK_CONTAINER:-agent-line-asterisk}"
KEYS_DIR="${ASTERISK_KEYS_DIR:-}"

if [ ! -f "$FULLCHAIN" ] || [ ! -f "$PRIVKEY" ]; then
  echo "Missing Let's Encrypt files for ${CERT_NAME}." >&2
  exit 1
fi

install_pair() {
  dest="$1"
  mkdir -p "$dest"
  install -m 644 "$FULLCHAIN" "$dest/asterisk.crt"
  install -m 640 "$PRIVKEY" "$dest/asterisk.key"
  if id asterisk >/dev/null 2>&1; then
    chown asterisk:asterisk "$dest/asterisk.crt" "$dest/asterisk.key"
  fi
}

if [ -z "$KEYS_DIR" ]; then
  if [ -d /opt/agent-line/asterisk/keys ] || [ -d /opt/agent-line/asterisk ]; then
    KEYS_DIR=/opt/agent-line/asterisk/keys
  else
    KEYS_DIR=/etc/asterisk/keys
  fi
fi

install_pair "$KEYS_DIR"

if command -v docker >/dev/null 2>&1 && docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  docker cp "$KEYS_DIR/asterisk.crt" "$CONTAINER:/etc/asterisk/keys/asterisk.crt"
  docker cp "$KEYS_DIR/asterisk.key" "$CONTAINER:/etc/asterisk/keys/asterisk.key"
  docker exec "$CONTAINER" chown asterisk:asterisk /etc/asterisk/keys/asterisk.crt /etc/asterisk/keys/asterisk.key
  docker exec "$CONTAINER" chmod 644 /etc/asterisk/keys/asterisk.crt
  docker exec "$CONTAINER" chmod 640 /etc/asterisk/keys/asterisk.key
  docker exec "$CONTAINER" asterisk -rx "pjsip reload"
elif command -v asterisk >/dev/null 2>&1; then
  asterisk -rx "pjsip reload"
else
  echo "Certificate files are in ${KEYS_DIR}. Asterisk was not reloaded because it is not running here." >&2
  exit 1
fi

HOOK_DIR=/etc/letsencrypt/renewal-hooks/deploy
HOOK="$HOOK_DIR/agent-line-asterisk"
if [ -d /etc/letsencrypt ] && [ ! -f "$HOOK" ]; then
  mkdir -p "$HOOK_DIR"
  cat > "$HOOK" <<'EOF'
#!/bin/sh
set -eu
name="${CERT_NAME:-agentline.induswebagency.com}"
lineage="${RENEWED_LINEAGE:-}"
if [ -n "$lineage" ] && [ "$(basename "$lineage")" != "$name" ]; then
  exit 0
fi
exec /opt/agent-line/scripts/install-asterisk-tls-cert.sh
EOF
  chmod 755 "$HOOK"
fi

echo "Asterisk TLS certificate updated for ${CERT_NAME}."
