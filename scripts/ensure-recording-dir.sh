#!/bin/sh
# Give the asterisk user a place to write MixMonitor files.
# The portal runs as the deploy user; Asterisk runs as user asterisk and cannot
# create files in a 755 directory owned by that user.
set -eu
DIR="${1:-${RECORDING_DIR:-/opt/agent-line/data/recordings}}"
mkdir -p "$DIR"
if ! id asterisk >/dev/null 2>&1; then
  echo "No asterisk user on this machine. Left $DIR in place."
  exit 0
fi
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root so $DIR is writable by asterisk: sudo $0 $DIR" >&2
  exit 1
fi
chgrp asterisk "$DIR"
chmod 2775 "$DIR"
if command -v setfacl >/dev/null 2>&1; then
  setfacl -m u:asterisk:rwx -m d:u:asterisk:rwx "$DIR"
fi
echo "Asterisk can write $DIR"
