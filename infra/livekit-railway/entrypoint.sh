#!/bin/sh
set -eu

: "${LIVEKIT_KEYS:?Set a LiveKit key and secret as a YAML mapping}"
# On a host with public UDP, publish 7882/udp and 7881/tcp directly.
# The HTTPS reverse proxy forwards signaling and the room API to 7880.
if [ -n "${LIVEKIT_PUBLIC_IP:-}" ]; then
  umask 077
  cat > /tmp/livekit.yaml <<EOF
port: 7880
log_level: info
rtc:
  udp_port: 7882
  tcp_port: 7881
turn:
  enabled: false
EOF
  exec livekit-server --config /tmp/livekit.yaml --node-ip "$LIVEKIT_PUBLIC_IP"
fi

: "${RAILWAY_TCP_PROXY_DOMAIN:?Create a Railway TCP proxy for this service}"
: "${RAILWAY_TCP_PROXY_PORT:?Railway did not supply a public TCP port}"
: "${RAILWAY_TCP_APPLICATION_PORT:?Railway did not supply the application TCP port}"
: "${LIVEKIT_TURN_SECRET:?Set a random secret shared by LiveKit and the TURN relay}"

# Railway forwards only TCP, and LiveKit's own ICE over TCP does not survive the proxy hop:
# its TCP mux resets connections that arrive through a forwarder. Media goes through a TURN
# relay instead: clients reach coturn over TCP via the Railway proxy, and coturn relays to
# LiveKit over UDP inside this container.
public_port=$RAILWAY_TCP_PROXY_PORT
app_port=$RAILWAY_TCP_APPLICATION_PORT
case "$public_port:$app_port" in
  *[!0-9:]*) echo 'Invalid Railway ports' >&2; exit 1 ;;
esac
case "$RAILWAY_TCP_PROXY_DOMAIN" in
  *[!a-z0-9.-]*) echo 'Invalid Railway proxy domain' >&2; exit 1 ;;
esac
case "$LIVEKIT_TURN_SECRET" in
  *[!A-Za-z0-9]*) echo 'LIVEKIT_TURN_SECRET must be alphanumeric' >&2; exit 1 ;;
esac

# BusyBox ip ignores "scope global", so skip loopback by hand: coturn refuses to relay to 127.0.0.0/8.
local_ip=$(ip -4 addr show | awk '/inet / { split($2, a, "/"); if (a[1] !~ /^127\./) { print a[1]; exit } }')
[ -n "$local_ip" ] || { echo 'No container IPv4 address for the media relay' >&2; exit 1; }

umask 077
cat > /tmp/turnserver.conf <<EOF
listening-port=$app_port
relay-ip=$local_ip
min-port=40000
max-port=40999
realm=edu-pos
use-auth-secret
static-auth-secret=$LIVEKIT_TURN_SECRET
fingerprint
no-udp
no-tls
no-dtls
no-cli
no-multicast-peers
no-software-attribute
# Relay only to LiveKit in this container, never to other hosts.
denied-peer-ip=0.0.0.0-255.255.255.255
denied-peer-ip=::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
allowed-peer-ip=$local_ip
log-file=stdout
simple-log
EOF

cat > /tmp/livekit.yaml <<EOF
port: 7880
log_level: info
rtc:
  udp_port: 7882
  tcp_port: 0
  use_external_ip: false
  stun_servers: []
  turn_servers:
    - host: $RAILWAY_TCP_PROXY_DOMAIN
      port: $public_port
      protocol: tcp
      secret: $LIVEKIT_TURN_SECRET
      ttl: 86400
turn:
  enabled: false
EOF

turnserver -c /tmp/turnserver.conf &
echo "LiveKit signaling on 7880; media over TURN/TCP $RAILWAY_TCP_PROXY_DOMAIN:$public_port -> $app_port -> UDP 7882"
exec livekit-server --config /tmp/livekit.yaml --node-ip "$local_ip"
