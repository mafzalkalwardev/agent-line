FROM debian:bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends asterisk ca-certificates gettext-base openssl \
  && rm -rf /var/lib/apt/lists/*

COPY conf/ /usr/local/share/agent-line/
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 5038 5060/udp 5060/tcp 5061/tcp 8088 8089 10000-10100/udp
ENTRYPOINT ["/entrypoint.sh"]
