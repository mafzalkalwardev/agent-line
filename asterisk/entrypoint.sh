#!/bin/sh
set -eu

mkdir -p /etc/asterisk/keys /etc/asterisk/generated /var/run/asterisk /var/log/asterisk /var/spool/asterisk
touch /etc/asterisk/generated/pjsip_agents.conf /etc/asterisk/generated/pjsip_gateway.conf /etc/asterisk/generated/sim_routes.conf /etc/asterisk/generated/gw_outbound_slot.conf /etc/asterisk/generated/recording_notice.conf

if [ ! -f /etc/asterisk/keys/asterisk.crt ]; then
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout /etc/asterisk/keys/asterisk.key \
    -out /etc/asterisk/keys/asterisk.crt \
    -days 825 \
    -subj "/CN=${ASTERISK_EXTERNAL_IP:-127.0.0.1}" \
    -addext "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:${ASTERISK_EXTERNAL_IP:-127.0.0.1}"
fi

for name in pjsip.conf extensions.conf queues.conf http.conf rtp.conf manager.conf; do
  envsubst '${AMI_SECRET} ${ASTERISK_EXTERNAL_IP}' \
    < "/usr/local/share/agent-line/${name}" > "/etc/asterisk/${name}"
done

chown -R asterisk:asterisk /etc/asterisk /var/run/asterisk /var/log/asterisk /var/spool/asterisk
exec asterisk -f -U asterisk -G asterisk
