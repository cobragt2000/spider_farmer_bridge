#!/usr/bin/env bash
# Spider Farmer Hotspot add-on entrypoint.
#
# Brings up a Wi-Fi access point on a dedicated radio and runs dnsmasq so that
# Spider Farmer GGS controllers which join the hotspot resolve
# sf.mqtt.spider-farmer.com to the LOCAL Spider Farmer Bridge proxy (:8883)
# instead of the real cloud. The proxy still relays to the cloud over the
# host's wired uplink, so the phone app keeps working.
#
# Two AP backends:
#   nmcli   - NetworkManager creates the AP connection. Coexists with HAOS.
#   hostapd - raw hostapd owns the radio directly.
#   auto    - nmcli if a running NetworkManager is reachable, else hostapd.
set -uo pipefail

ADDON_VERSION="0.8.15"
OPTIONS=/data/options.json
NM_CON="SF-Bridge-Hotspot"
DNSMASQ_PID=""
HOSTAPD_PID=""
STATUS_PID=""
TCPDUMP_PID=""
NFT_ADDED=""
BACKEND=""
CHOSEN_IFACE=""

# Logs go to stderr so command substitution never captures them by accident.
log() { echo "[sf-hotspot] $*" >&2; }
get() { jq -r "$1" "$OPTIONS"; }

log "Spider Farmer Hotspot add-on v${ADDON_VERSION} starting"

ENABLED=$(get '.hotspot_enabled')
AP_BACKEND=$(get '.ap_backend')
IFACE=$(get '.wifi_interface')
SSID=$(get '.ssid')
PASSWORD=$(get '.password')
CHANNEL=$(get '.channel')
HOTSPOT_IP=$(get '.hotspot_ip')
# sf.mqtt.spider-farmer.com always resolves to the hotspot IP (where the
# integration's proxy listens). The old configurable dns_target override was
# removed in 0.7.2 — it was never needed.
DNS_TARGET="${HOTSPOT_IP}"
COUNTRY=$(get '.country_code')
UNMANAGE=$(get '.unmanage_via_nmcli')
SECURITY=$(get '.security')
DNS_LOGGING=$(get '.dns_logging')
BLOCK_UPDATES=$(get '.block_updates')
PROXY_PORT=$(get '.proxy_port')
[ -z "${PROXY_PORT}" ] || [ "${PROXY_PORT}" = "null" ] && PROXY_PORT=8883
# Internet passthrough (NAT to the uplink) is always on — controllers need it
# to come online. The user-facing toggle was removed in 0.8.0.
INTERNET_ACCESS="true"

# DNS coexistence (v0.8.8): the AP clients use us as their DNS (that's how the
# sf.mqtt.spider-farmer.com -> proxy spoof reaches them). A host-wide DNS server —
# AdGuard Home, Pi-hole — listening on 0.0.0.0:53 already owns the AP IP's :53, so
# dnsmasq's bind to :53 fails ("Address in use") and the hotspot can't start. To
# coexist, we run dnsmasq's DNS on an alternate port and add an nft prerouting
# redirect of the AP's :53 to it (the AP clients still point at :53; they never
# notice). This pre-empts the host DNS for the hotspot subnet only and leaves the
# host's own :53 untouched. Falls back to binding :53 directly if nft is absent.
#
# The port must not be 5353: that is the mDNS port. A program on the host that does
# network discovery there (e.g. the ESPHome add-on) opens <hotspot IP>:5353 as well,
# Linux then hands it every lookup, and the devices can no longer find the bridge
# once their connection drops, until this add-on restarts. (v0.8.14)
if command -v nft >/dev/null 2>&1; then DNS_PORT=15353; else DNS_PORT=53; fi

# All firewall work goes through native nftables (HAOS's own backend), in a
# single dedicated table "sfhs" so teardown is one command. Helper creates the
# table on demand (idempotent) and records that we own it.
nft_table() {
  command -v nft >/dev/null 2>&1 || return 1
  nft add table ip sfhs 2>/dev/null || true
  NFT_ADDED=1
}

# (Re)assert every nft rule the hotspot needs: the uplink masquerade + forward
# accepts (internet for the clients) and the :8883 -> proxy redirect. Idempotent
# — our own chains are flushed first so a re-assert never stacks duplicate rules.
# Split out so the watchdog can re-apply it if HAOS/Docker/NetworkManager rebuild
# the host nftables and wipe our chains. (v0.8.2)
apply_nft_rules() {
  nft_table || return 1
  nft flush chain ip sfhs post 2>/dev/null || true
  nft flush chain ip sfhs fwdc 2>/dev/null || true
  nft flush chain ip sfhs pre  2>/dev/null || true
  if [ "${INTERNET_ACCESS}" = "true" ]; then
    # ip_forward lives in /proc/sys, which is read-only inside the add-on
    # container; it is already enabled at the host level. Read it first and only
    # attempt the write when it is genuinely off, and wrap that write in a group
    # so the shell's "Read-only file system" redirect error is sent to /dev/null
    # instead of the add-on log (it leaked past `2>/dev/null` before, because the
    # `>` target is opened before stderr is redirected). (v0.8.12)
    if [ "$(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null || echo 0)" != "1" ]; then
      { echo 1 > /proc/sys/net/ipv4/ip_forward ; } 2>/dev/null \
        || sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1 || true
    fi
    nft add chain ip sfhs post '{ type nat hook postrouting priority 100 ; }' 2>/dev/null
    nft add rule ip sfhs post ip saddr "${PREFIX}.0/24" oifname != "${IFACE}" counter masquerade 2>/dev/null
    nft add chain ip sfhs fwdc '{ type filter hook forward priority 0 ; }' 2>/dev/null
    nft add rule ip sfhs fwdc iifname "${IFACE}" ip saddr "${PREFIX}.0/24" counter accept 2>/dev/null
    nft add rule ip sfhs fwdc oifname "${IFACE}" ct state established,related counter accept 2>/dev/null
  fi
  nft add chain ip sfhs pre '{ type nat hook prerouting priority -150 ; }' 2>/dev/null
  nft add rule ip sfhs pre iifname "${IFACE}" tcp dport 8883 counter redirect to :"${PROXY_PORT}" 2>/dev/null
  # DNS coexistence: send the AP's :53 to dnsmasq's alternate port so we work
  # alongside a host DNS server (AdGuard/Pi-hole) that owns :53. (v0.8.8)
  if [ "${DNS_PORT}" != "53" ]; then
    nft add rule ip sfhs pre iifname "${IFACE}" udp dport 53 counter redirect to :"${DNS_PORT}" 2>/dev/null
    nft add rule ip sfhs pre iifname "${IFACE}" tcp dport 53 counter redirect to :"${DNS_PORT}" 2>/dev/null
  fi
  apply_docker_user_accept
}

# True if the nft chain named by <chain-spec> (unquoted and word-split into
# nft's arguments, e.g. "ip filter DOCKER-USER") currently contains <needle> as
# a literal substring. The listing is captured into a variable first, on purpose:
# the old checks piped `nft list ... | grep -q`, and grep closes the pipe the
# instant it matches, so nft takes SIGPIPE and -- under `set -o pipefail`
# (line 14) -- the pipeline returns 141. The callers read that 141 as "rule
# absent". Because our rules are inserted at the HEAD of DOCKER-USER, the match
# is always the first line, so the early close (and the false "missing") fired on
# nearly every watchdog pass: the pair was re-inserted every ~20 s and the chain
# grew without bound (one report reached 2044 rules). Capturing the output first
# removes the early pipe close, so the test is reliable at any chain length. (v0.8.12)
chain_has() {  # usage: chain_has "ip filter DOCKER-USER" "<fixed string>"
  local listing
  # shellcheck disable=SC2086  # $1 is intentionally split into nft's chain args
  listing=$(nft list chain $1 2>/dev/null) || return 1
  [[ "${listing}" == *"$2"* ]]
}

# Docker/HAOS run their own `ip filter FORWARD` chain with a DROP policy, letting
# only their bridge networks through (via DOCKER-USER). Our hotspot subnet isn't a
# Docker network, so client->internet forwarding falls through to that DROP: DNS,
# DHCP and the local :8883 redirect keep working (so the app looks connected), but
# clients can't reach the internet — which silently blocks firmware OTA downloads
# and NTP ("connected, but the update won't download"). The add-on's own forward
# ACCEPT can't override another chain's drop, so we whitelist the subnet in
# DOCKER-USER (a terminating ACCEPT, evaluated before the FORWARD drop). Docker
# rebuilds DOCKER-USER, so the watchdog re-adds this too. `ip filter` is
# iptables-nft managed; DOCKER-USER exists specifically for user rules. (v0.8.3)
apply_docker_user_accept() {
  [ "${INTERNET_ACCESS}" = "true" ] || return 0
  command -v nft >/dev/null 2>&1 || return 1
  nft list chain ip filter DOCKER-USER >/dev/null 2>&1 || return 1   # Docker not up yet
  chain_has "ip filter DOCKER-USER" "iifname \"${IFACE}\" ip saddr ${PREFIX}.0/24" \
    || nft insert rule ip filter DOCKER-USER iifname "${IFACE}" ip saddr "${PREFIX}.0/24" counter accept 2>/dev/null
  chain_has "ip filter DOCKER-USER" "oifname \"${IFACE}\" ct state established,related" \
    || nft insert rule ip filter DOCKER-USER oifname "${IFACE}" ct state established,related counter accept 2>/dev/null
}

# True when our DOCKER-USER whitelist is present (both directions).
docker_user_ok() {
  [ "${INTERNET_ACCESS}" = "true" ] || return 0
  chain_has "ip filter DOCKER-USER" "iifname \"${IFACE}\" ip saddr ${PREFIX}.0/24"
}

# Watchdog check: are our key rules still present? The host periodically rebuilds
# nftables (Docker/NM/Supervisor), which silently drops our chains — DNS/DHCP keep
# working (local listeners) but the clients lose their route to the internet, so
# GGS controllers get stuck retrying NTP and never reach the cloud/proxy. When the
# rules go missing we re-assert them so it self-heals without an HA reboot.
reassert_nft_if_missing() {
  command -v nft >/dev/null 2>&1 || return 0
  local ok=1
  chain_has "ip sfhs pre" 'redirect to' || ok=0
  if [ "${INTERNET_ACCESS}" = "true" ]; then
    chain_has "ip sfhs post" 'masquerade' || ok=0
    docker_user_ok || ok=0
  fi
  if [ "${ok}" != "1" ]; then
    log "WATCHDOG: hotspot NAT/forward/redirect rules missing (host rebuilt nftables?) - reasserting."
    apply_nft_rules \
      && log "WATCHDOG: rules reasserted (masquerade + DOCKER-USER forward + 8883->:${PROXY_PORT} redirect)." \
      || log "WATCHDOG: re-assert failed."
  fi
}

# One-shot dump of the radio's actual state to the add-on log. Called at startup
# and whenever the watchdog has to recover the AP, so "the SSID vanished" issues
# can be diagnosed from the log alone instead of needing host SSH. Everything is
# best-effort and read-only; it never prints the radio MAC. (v0.8.10)
dump_wifi_diag() {
  local when="${1:-}"
  command -v iw >/dev/null 2>&1 || { log "diag: iw not available"; return 0; }
  log "----- Wi-Fi diagnostics (${when}) -----"
  # A '00'/unset regulatory domain can leave channels flagged no-IR (the radio
  # may associate but refuse to beacon) - a prime "AP up but no SSID" cause.
  log "  regdomain: $(iw reg get 2>/dev/null | awk '/^country|^global/{print; exit}' || echo '?')  (config country_code=${COUNTRY:-unset})"
  local info
  info=$(iw dev "${IFACE}" info 2>/dev/null)
  # Note: deliberately skip the 'addr' (MAC) line.
  log "  ${IFACE}: $(printf '%s' "${info}" | awk '/ssid|type|channel|txpower/{$1=$1;printf "%s; ",$0}' || echo '?')"
  local drv
  drv=$(basename "$(readlink -f "/sys/class/net/${IFACE}/device/driver" 2>/dev/null || true)" 2>/dev/null)
  log "  driver: ${drv:-?}   powersave: $(iw dev "${IFACE}" get power_save 2>/dev/null | awk -F': ' '{print $2}' || echo '?')"
  local phy
  phy=$(printf '%s' "${info}" | awk '/wiphy/{print "phy"$2; exit}')
  if [ -n "${phy}" ]; then
    log "  ${phy} modes: $(iw phy "${phy}" info 2>/dev/null | awk '/Supported interface modes/{f=1;next} f&&/\*/{gsub(/[\t *]/,"");printf "%s ",$0;next} f{exit}' || echo '?')"
  fi
  if command -v nmcli >/dev/null 2>&1; then
    # A competing wlan0 client profile with autoconnect will fight the AP.
    log "  nmcli active: $(nmcli -t -f NAME,DEVICE,STATE,TYPE con show --active 2>/dev/null | tr '\n' '|' || echo '?')"
    log "  nmcli known:  $(nmcli -t -f NAME,TYPE,DEVICE,AUTOCONNECT con show 2>/dev/null | tr '\n' '|' || echo '?')"
  fi
  local dm
  dm=$(dmesg 2>/dev/null | grep -iE "brcmfmac|cfg80211|ieee80211|firmware" | tail -8)
  if [ -n "${dm}" ]; then
    log "  recent driver log (last 8):"
    printf '%s\n' "${dm}" | while IFS= read -r l; do log "    ${l}"; done
  else
    log "  recent driver log: none / no kmsg access"
  fi
  log "----------------------------------------"
}

# Make sure the AP is still really up (nmcli backend only). Two failure modes on
# Raspberry Pi built-in radios (brcmfmac), neither caught by the PID watchdog
# because dnsmasq keeps running the whole time:
#   1. NetworkManager deactivates the AP connection (background scan /
#      connectivity check / driver reset) - 'con show --active' loses it.
#   2. NM still reports the connection active, but the radio dropped out of AP
#      mode and stopped beaconing - 'con show --active' still lists it, so we
#      also check that the interface is actually 'type AP'.
# Either way, force a full down/up so the hotspot self-heals without an add-on
# restart, and dump diagnostics so a recurring case is visible in the log.
# (v0.8.9, extended v0.8.10)
ensure_ap_up() {
  [ "${BACKEND}" = "nmcli" ] || return 0
  command -v nmcli >/dev/null 2>&1 || return 0
  local active=0 apmode=1 reason=""
  nmcli -t -f NAME con show --active 2>/dev/null | grep -qx "${NM_CON}" && active=1
  if command -v iw >/dev/null 2>&1; then
    iw dev "${IFACE}" info 2>/dev/null | grep -q "type AP" || apmode=0
  fi
  if [ "${active}" = "1" ] && [ "${apmode}" = "1" ]; then
    return 0
  fi
  if [ "${active}" = "1" ]; then
    reason="NM reports AP '${SSID}' active but ${IFACE} is NOT in AP mode (radio stopped beaconing)"
  else
    reason="AP '${SSID}' is no longer active (NetworkManager dropped it)"
  fi
  log "WATCHDOG: ${reason} - restarting the AP."
  dump_wifi_diag "watchdog-recover"
  nmcli dev set "${IFACE}" managed yes 2>/dev/null || true
  nmcli con down "${NM_CON}" 2>/dev/null || true
  if nmcli con up "${NM_CON}" 2>/dev/null; then
    iw dev "${IFACE}" set power_save off 2>/dev/null || true
    log "WATCHDOG: AP reactivated."
  else
    log "WATCHDOG: AP reactivation failed - will retry in ~20s."
  fi
}


if [ "${ENABLED}" != "true" ]; then
  log "hotspot_enabled is false - nothing to do. Sleeping."
  exec sleep infinity
fi

# --- wireless interface detection ---------------------------------------
# Names of all wireless interfaces (from sysfs; works in host_network mode).
list_wifi_ifaces() {
  local p ifc
  for p in /sys/class/net/*/wireless; do
    [ -e "${p}" ] || continue
    ifc=$(basename "$(dirname "${p}")")
    echo "${ifc}"
  done
}

# True if the interface's radio advertises AP mode.
iface_ap_capable() {
  local ifc="$1" phy
  phy=$(iw dev "${ifc}" info 2>/dev/null | sed -n 's/.*wiphy \([0-9]\+\).*/\1/p')
  [ -n "${phy}" ] || return 1
  iw phy "phy${phy}" info 2>/dev/null \
    | grep -A 40 "Supported interface modes" | grep -qw "AP"
}

# Sets CHOSEN_IFACE to the first AP-capable card (or first wireless card),
# and logs every candidate so the user can pick from the dropdown if needed.
detect_interface() {
  CHOSEN_IFACE=""
  local cands ifc report="" apcount=0
  cands=$(list_wifi_ifaces)
  [ -z "${cands}" ] && return 1
  for ifc in ${cands}; do
    if iface_ap_capable "${ifc}"; then
      report="${report} ${ifc}(AP-capable)"
      apcount=$((apcount + 1))
      [ -z "${CHOSEN_IFACE}" ] && CHOSEN_IFACE="${ifc}"
    else
      report="${report} ${ifc}(no-AP?)"
    fi
  done
  log "detected wireless interfaces:${report}"
  # 'wifi_interface' is free text — set it to any name shown above (e.g. a USB
  # dongle like wlp1s0u1u3, not just wlanN) to pin that radio. This hint matters
  # most when more than one AP-capable card is present (e.g. the Pi's built-in
  # plus a USB dongle) and 'auto' would otherwise just take the first.
  if [ "${apcount}" -gt 1 ]; then
    log "  multiple AP-capable interfaces found — set 'wifi_interface' to one of the names above to pin a specific radio (e.g. your USB dongle)."
  fi
  # If capability probing found nothing (some drivers hide modes), fall back
  # to the first wireless interface.
  [ -z "${CHOSEN_IFACE}" ] && CHOSEN_IFACE="${cands%%$'\n'*}"
  return 0
}

if [ "${IFACE}" = "auto" ] || [ -z "${IFACE}" ] || [ "${IFACE}" = "null" ]; then
  if ! detect_interface || [ -z "${CHOSEN_IFACE}" ]; then
    log "ERROR: no wireless interface detected. Set 'wifi_interface' explicitly."
    log "All interfaces:"; ip -o link show | awk -F': ' '{print "  " $2}' >&2
    exec sleep infinity
  fi
  IFACE="${CHOSEN_IFACE}"
  log "auto-selected wifi_interface=${IFACE}"
else
  # Log what's available anyway, so the log confirms the chosen name exists.
  detect_interface || true
  log "using configured wifi_interface=${IFACE}"
fi

# --- sanity checks -------------------------------------------------------
if ! ip link show "${IFACE}" >/dev/null 2>&1; then
  log "ERROR: interface '${IFACE}' not found. Available interfaces:"
  ip -o link show | awk -F': ' '{print "  " $2}' >&2
  log "Set 'wifi_interface' to one of the detected wireless cards above."
  exec sleep infinity
fi
if [ "${PASSWORD}" = "changeme123" ]; then
  log "WARNING: still using the default password 'changeme123' - change it."
fi
if [ "${SECURITY}" != "open" ] && [ "${#PASSWORD}" -lt 8 ]; then
  log "ERROR: WPA/WPA2 password must be at least 8 characters."
  exec sleep infinity
fi

PREFIX="${HOTSPOT_IP%.*}"
DHCP_START="${PREFIX}.10"
DHCP_END="${PREFIX}.100"
NETMASK="255.255.255.0"

# --- regulatory domain --------------------------------------------------
# 2.4GHz AP operation is forbidden in the world ("00") regulatory domain, which
# is why hostapd reports "channel is disabled" and NetworkManager times out with
# "802.1X supplicant took too long". Set a real country domain and report what
# the kernel actually applied so the cause is visible.
setup_regdomain() {
  local before after phy
  before=$(iw reg get 2>/dev/null | awk '/^country/{print $2; exit}')
  log "regulatory domain (before): ${before:-unknown}"
  iw reg set "${COUNTRY}" 2>/dev/null || true
  sleep 1
  after=$(iw reg get 2>/dev/null | awk '/^country/{print $2; exit}')
  log "regulatory domain (after set ${COUNTRY}): ${after:-unknown}"

  phy=$(iw dev "${IFACE}" info 2>/dev/null | sed -n 's/.*wiphy \([0-9]\+\).*/\1/p')

  # radio driver (chipset family) - the biggest predictor of AP support
  local drv
  drv=$(basename "$(readlink -f "/sys/class/net/${IFACE}/device/driver" 2>/dev/null)" 2>/dev/null)
  log "radio driver: ${drv:-unknown} (phy${phy:-?})"

  # self-managed radios ignore the global 'iw reg set'
  if iw reg get 2>/dev/null | grep -qi "self-managed"; then
    log "NOTE: a radio reports self-managed regulatory - 'iw reg set' may not apply;"
    log "the driver itself decides which channels are allowed."
  fi

  # Verbose radio diagnostics (full reg table + per-channel flags) only when
  # dns_logging is on - useful when a radio won't come up, noise otherwise.
  if [ "${DNS_LOGGING}" = "true" ]; then
    log "regulatory state:"
    iw reg get 2>/dev/null | sed 's/^/    /' >&2
    if [ -n "${phy}" ]; then
      log "2.4GHz channels on phy${phy} (look for 'disabled' / 'no IR'):"
      iw phy "phy${phy}" info 2>/dev/null \
        | awk '/Frequencies:/{f=1} /valid interface combinations|Supported commands|Band 2:/{f=0} f && /2[0-9][0-9][0-9] MHz/' \
        | sed 's/^/    /' >&2
    fi
  fi

  case "${after}" in
    00*|""|unknown)
      log "WARNING: still in the world/unset regulatory domain, so 2.4GHz AP"
      log "channels remain DISABLED. Fix this on the HOST: set your country under"
      log "Settings > System > General > Country in Home Assistant (that sets the"
      log "Wi-Fi regulatory domain for the whole system), then restart this add-on."
      ;;
  esac
}

# --- pick the backend ----------------------------------------------------
nm_running() {
  command -v nmcli >/dev/null 2>&1 && \
    [ "$(nmcli -t -f RUNNING general status 2>/dev/null)" = "running" ]
}
case "${AP_BACKEND}" in
  nmcli)   BACKEND="nmcli" ;;
  hostapd) BACKEND="hostapd" ;;
  auto|*)  if nm_running; then BACKEND="nmcli"; else BACKEND="hostapd"; fi ;;
esac
if [ "${BACKEND}" = "nmcli" ] && ! nm_running; then
  log "ap_backend=nmcli but no running NetworkManager - falling back to hostapd."
  BACKEND="hostapd"
fi

log "backend=${BACKEND} interface=${IFACE} ssid='${SSID}' channel=${CHANNEL} ip=${HOTSPOT_IP} security=${SECURITY}"
log "DNS: sf.mqtt.spider-farmer.com -> ${DNS_TARGET}"

setup_regdomain


# --- dnsmasq config (used by BOTH backends) ------------------------------
DNSMASQ_CONF=/tmp/dnsmasq.conf
cat > "${DNSMASQ_CONF}" <<DNSM
interface=${IFACE}
bind-interfaces
except-interface=lo
port=${DNS_PORT}
no-resolv
server=1.1.1.1
server=8.8.8.8
dhcp-range=${DHCP_START},${DHCP_END},${NETMASK},12h
dhcp-option=3,${HOTSPOT_IP}
dhcp-option=6,${HOTSPOT_IP}
address=/sf.mqtt.spider-farmer.com/${DNS_TARGET}
dhcp-leasefile=/data/dnsmasq.leases
log-facility=-
DNSM
# Verbose DHCP/DNS query logging only when dns_logging is on (the lease file,
# which feeds the dashboard's client list, is always written above).
if [ "${DNS_LOGGING}" = "true" ]; then
  printf 'log-dhcp\nlog-queries\n' >> "${DNSMASQ_CONF}"
fi
# Optional: block firmware/OTA downloads on the hotspot. The controllers pull
# firmware over HTTP from Alibaba OSS (mz-iot.oss-accelerate.aliyuncs.com); DNS-
# blackholing that host makes the download fail while MQTT/control (sf.mqtt ->
# local proxy) and NTP keep working. Turn on to keep gear from updating over the
# AP; leave off to allow updates. (v0.8.3)
if [ "${BLOCK_UPDATES}" = "true" ]; then
  {
    echo 'address=/mz-iot.oss-accelerate.aliyuncs.com/0.0.0.0'
    echo 'address=/oss-accelerate.aliyuncs.com/0.0.0.0'
  } >> "${DNSMASQ_CONF}"
  log "block_updates on: firmware host (oss-accelerate.aliyuncs.com) blackholed - OTA downloads blocked, control unaffected."
fi

# --- cleanup on exit -----------------------------------------------------
cleanup() {
  log "Shutting down hotspot..."
  [ -n "${DNSMASQ_PID}" ] && kill "${DNSMASQ_PID}" 2>/dev/null || true
  [ -n "${STATUS_PID}" ] && kill "${STATUS_PID}" 2>/dev/null || true
  [ -n "${TCPDUMP_PID}" ] && kill "${TCPDUMP_PID}" 2>/dev/null || true
  # One table holds the redirect + NAT + forward rules, so this removes them all.
  [ -n "${NFT_ADDED}" ] && nft delete table ip sfhs 2>/dev/null || true
  # Remove the whitelist we inserted into Docker's shared DOCKER-USER chain so we
  # don't orphan rules there when the add-on stops. (v0.8.3)
  while nft -a list chain ip filter DOCKER-USER 2>/dev/null \
        | grep -E "(iifname \"${IFACE}\" ip saddr ${PREFIX}.0/24|oifname \"${IFACE}\" ct state established,related)" \
        | grep -oE 'handle [0-9]+' | head -1 | grep -q .; do
    h=$(nft -a list chain ip filter DOCKER-USER 2>/dev/null \
        | grep -E "(iifname \"${IFACE}\" ip saddr ${PREFIX}.0/24|oifname \"${IFACE}\" ct state established,related)" \
        | grep -oE 'handle [0-9]+' | head -1 | awk '{print $2}')
    [ -n "${h}" ] && nft delete rule ip filter DOCKER-USER handle "${h}" 2>/dev/null || break
  done
  [ -n "${HOSTAPD_PID}" ] && kill "${HOSTAPD_PID}" 2>/dev/null || true
  if [ "${BACKEND}" = "nmcli" ]; then
    nmcli con down "${NM_CON}" 2>/dev/null || true
    nmcli con delete "${NM_CON}" 2>/dev/null || true
  else
    ip addr flush dev "${IFACE}" 2>/dev/null || true
    ip link set "${IFACE}" down 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

start_dnsmasq() {
  log "Starting dnsmasq..."
  dnsmasq --keep-in-foreground --conf-file="${DNSMASQ_CONF}" &
  DNSMASQ_PID=$!
  sleep 1
  if ! kill -0 "${DNSMASQ_PID}" 2>/dev/null; then
    log "ERROR: dnsmasq failed to start (DNS on :${DNS_PORT}, DHCP on :67)."
    if [ "${DNS_PORT}" = "53" ]; then
      log "       Port 53 is already bound — a host DNS server (AdGuard Home, Pi-hole)"
      log "       likely holds it. This add-on normally runs DNS on :15353 + an nft"
      log "       redirect to coexist, but nft wasn't available here. Either enable nft"
      log "       on the host, or set AdGuard/Pi-hole to listen on a specific interface"
      log "       (not 'all interfaces') so it leaves ${HOTSPOT_IP}:53 free."
    else
      log "       Something else holds :${DNS_PORT} or :67 — check the log above."
    fi
    DNSMASQ_PID=""
    return 1
  fi
}

# Watchdog check: do our own lookups still get an answer? dnsmasq can be alive and
# yet get no lookups, when another program opened the same address and port after it.
# Starting it again makes it the one that gets them. (v0.8.14)
ensure_dns_ok() {
  python3 /status_server.py --dns-check "${HOTSPOT_IP}" "${DNS_PORT}" "${DNS_TARGET}" && return 0
  log "WATCHDOG: name lookups on ${HOTSPOT_IP}:${DNS_PORT} get no answer (another program on that port?) - restarting dnsmasq."
  if [ -n "${DNSMASQ_PID}" ]; then
    kill "${DNSMASQ_PID}" 2>/dev/null || true
    wait "${DNSMASQ_PID}" 2>/dev/null || true
    DNSMASQ_PID=""
  fi
  if start_dnsmasq; then
    log "WATCHDOG: dnsmasq restarted."
  else
    log "WATCHDOG: dnsmasq did not start - will retry in about a minute."
  fi
}

# --- backend: nmcli ------------------------------------------------------
start_nmcli() {
  log "Configuring AP via NetworkManager..."
  nmcli dev set "${IFACE}" managed yes 2>/dev/null || true
  nmcli con down "${NM_CON}" 2>/dev/null || true
  nmcli con delete "${NM_CON}" 2>/dev/null || true

  # Create the whole AP connection in ONE 'con add' so 802-11-wireless.mode=ap
  # is set at creation time. (If mode were applied by a later 'modify' that
  # failed, NM would activate the radio in client mode and report
  # "Wi-Fi network could not be found".) No per-connection country property -
  # that is a system-wide regulatory setting, not an NM connection property,
  # and including it silently poisons the whole command.
  local out
  local sec_args=()
  case "${SECURITY}" in
    open) sec_args=() ;;
    wpa)  sec_args=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "${PASSWORD}" \
                    wifi-sec.proto wpa wifi-sec.pairwise tkip wifi-sec.group tkip) ;;
    *)    sec_args=(wifi-sec.key-mgmt wpa-psk wifi-sec.psk "${PASSWORD}" \
                    wifi-sec.proto rsn wifi-sec.pairwise ccmp wifi-sec.group ccmp) ;;
  esac
  if ! out=$(nmcli con add type wifi ifname "${IFACE}" con-name "${NM_CON}" \
        autoconnect yes ssid "${SSID}" \
        802-11-wireless.mode ap \
        802-11-wireless.band bg \
        802-11-wireless.channel "${CHANNEL}" \
        ${sec_args[@]+"${sec_args[@]}"} \
        ipv4.method manual \
        ipv4.addresses "${HOTSPOT_IP}/24" \
        ipv6.method ignore 2>&1); then
    log "ERROR creating NM AP connection: ${out}"
    return 1
  fi

  # Disable Wi-Fi powersave on the AP interface (brcmfmac / Raspberry Pi radios
  # are more stable as an AP with it off). Safe/best-effort - never fatal.
  nmcli con modify "${NM_CON}" 802-11-wireless.powersave 2 2>/dev/null || true

  if ! out=$(nmcli con up "${NM_CON}" 2>&1); then
    log "ERROR bringing up NM AP connection: ${out}"
    return 1
  fi
  # Belt-and-braces: NM's powersave property doesn't always stick on brcmfmac,
  # so also tell the driver directly. Best-effort - never fatal.
  iw dev "${IFACE}" set power_save off 2>/dev/null || true
  sleep 2
  start_dnsmasq || return 1
  log "NetworkManager AP '${SSID}' is up."
}

# --- backend: hostapd ----------------------------------------------------
start_hostapd() {
  if [ "${UNMANAGE}" = "true" ] && command -v nmcli >/dev/null 2>&1; then
    log "Marking ${IFACE} unmanaged in NetworkManager (best effort)."
    nmcli dev set "${IFACE}" managed no 2>/dev/null || true
  fi

  # Best effort: clear any rfkill soft-block and set the regulatory domain so
  # the chosen channel is permitted (fixes "channel is disabled").
  command -v rfkill >/dev/null 2>&1 && rfkill unblock all 2>/dev/null || true

  HOSTAPD_CONF=/tmp/hostapd.conf
  cat > "${HOSTAPD_CONF}" <<HAPD
interface=${IFACE}
driver=nl80211
ssid=${SSID}
country_code=${COUNTRY}
ieee80211d=1
hw_mode=g
channel=${CHANNEL}
auth_algs=1
HAPD
  case "${SECURITY}" in
    open) : ;;
    wpa)
      cat >> "${HOSTAPD_CONF}" <<HSEC
wpa=1
wpa_passphrase=${PASSWORD}
wpa_key_mgmt=WPA-PSK
wpa_pairwise=TKIP
HSEC
      ;;
    *)
      cat >> "${HOSTAPD_CONF}" <<HSEC
wpa=2
wpa_passphrase=${PASSWORD}
wpa_key_mgmt=WPA-PSK
rsn_pairwise=CCMP
HSEC
      ;;
  esac
  log "Configuring ${IFACE}..."
  ip link set "${IFACE}" down || true
  pkill -f "wpa_supplicant.*${IFACE}" 2>/dev/null || true
  ip addr flush dev "${IFACE}" || true
  ip link set "${IFACE}" up
  ip addr add "${HOTSPOT_IP}/24" dev "${IFACE}"
  start_dnsmasq || return 1
  log "Starting hostapd..."
  hostapd "${HOSTAPD_CONF}" &
  HOSTAPD_PID=$!
  sleep 1
  if ! kill -0 "${HOSTAPD_PID}" 2>/dev/null; then
    log "ERROR: hostapd failed to start. If NetworkManager owns ${IFACE}, set"
    log "ap_backend=nmcli or unmanage_via_nmcli=true."
    HOSTAPD_PID=""
    return 1
  fi
}

# --- run -----------------------------------------------------------------
if [ "${BACKEND}" = "nmcli" ]; then
  if ! start_nmcli; then
    log "nmcli backend failed - retrying with hostapd."
    BACKEND="hostapd"
    start_hostapd || { log "Both backends failed."; exec sleep infinity; }
  fi
else
  start_hostapd || { log "hostapd backend failed."; exec sleep infinity; }
fi

# Dump the radio's real state once at startup (regdomain, AP mode, driver,
# powersave, competing NM profiles, driver errors). Invaluable for diagnosing
# "AP comes up then the SSID vanishes" reports without needing host SSH.
dump_wifi_diag "startup"

# Give the hotspot general internet (IP forward + NAT to the uplink), the same
# as devices have on the normal LAN in the router-NAT method. Many controllers
# won't attempt their cloud MQTT connection until they can reach the internet,
# so an isolated hotspot leaves them "connected but offline". The :8883 redirect
# below still intercepts the cloud connection to the local proxy regardless.
if [ "${INTERNET_ACCESS}" = "true" ]; then
  # On HAOS /proc/sys is often read-only to the container but ip_forward is
  # already 1 host-wide; only try to set it (and quietly) when it isn't, so the
  # log doesn't show a scary "Read-only file system" line for a non-problem.
  if [ "$(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null || echo 0)" != "1" ]; then
    { echo 1 > /proc/sys/net/ipv4/ip_forward; } 2>/dev/null \
      || sysctl -w net.ipv4.ip_forward=1 >/dev/null 2>&1 || true
  fi
  log "ip_forward = $(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null || echo '?') (1 = internet routing on)"
  if nft_table \
     && nft add chain ip sfhs post '{ type nat hook postrouting priority 100 ; }' 2>/dev/null \
     && nft add rule ip sfhs post ip saddr "${PREFIX}.0/24" oifname != "${IFACE}" counter masquerade 2>/dev/null \
     && nft add chain ip sfhs fwdc '{ type filter hook forward priority 0 ; }' 2>/dev/null \
     && nft add rule ip sfhs fwdc iifname "${IFACE}" ip saddr "${PREFIX}.0/24" counter accept 2>/dev/null \
     && nft add rule ip sfhs fwdc oifname "${IFACE}" ct state established,related counter accept 2>/dev/null; then
    log "internet access: NAT ${PREFIX}.0/24 -> uplink enabled (nft)."
  else
    log "WARNING: could not enable internet NAT for the hotspot. Devices that need"
    log "internet before connecting to the cloud may stay offline."
  fi
  # Docker's FORWARD chain default-drops non-Docker subnets, which silently blocks
  # client internet (firmware OTA downloads, NTP) even though DNS + the :8883
  # redirect keep working. Whitelist our subnet in DOCKER-USER so forwarding is
  # allowed. (v0.8.3)
  if apply_docker_user_accept; then
    log "internet access: DOCKER-USER forward whitelist for ${PREFIX}.0/24 added."
  else
    log "note: DOCKER-USER not present yet; the watchdog will add the forward"
    log "whitelist once Docker's chain exists (needed for OTA/NTP over the AP)."
  fi
fi

# The device dials the cloud on :8883, but HA's Mosquitto broker owns :8883 on
# the host - so we intercept the device's :8883 with a native nft REDIRECT and
# send it straight to the integration's proxy (proxy_port). The rule runs in
# PREROUTING at an EARLY priority (ahead of Docker/HAOS's own nat chains and
# before the socket layer), so it grabs the packet before Mosquitto sees it.
# The proxy listens on 0.0.0.0:proxy_port, so it receives the redirected packet
# on the hotspot IP - no userspace forwarder needed.
if nft_table \
   && nft add chain ip sfhs pre '{ type nat hook prerouting priority -150 ; }' 2>/dev/null \
   && nft add rule ip sfhs pre iifname "${IFACE}" tcp dport 8883 counter redirect to :"${PROXY_PORT}" 2>/tmp/nft.err; then
  log "cloud redirect: ${IFACE} tcp/8883 -> :${PROXY_PORT} (nft, pre-empts Mosquitto)"
else
  log "WARNING: could not add the 8883 -> ${PROXY_PORT} redirect: $(head -1 /tmp/nft.err 2>/dev/null)"
fi

# DNS coexistence: dnsmasq serves DNS on :${DNS_PORT} (see top of file); redirect the
# AP's :53 to it so the sf.mqtt spoof + client DNS work even when a host DNS server
# (AdGuard Home / Pi-hole) already owns 0.0.0.0:53. Scoped to the hotspot interface,
# so the host's own :53 is never touched. Same early-priority prerouting chain as the
# :8883 redirect. (v0.8.8)
if [ "${DNS_PORT}" = "53" ]; then
  log "DNS: binding dnsmasq on :53 directly (nft unavailable for a :53 redirect)."
elif nft_table \
   && nft add chain ip sfhs pre '{ type nat hook prerouting priority -150 ; }' 2>/dev/null \
   && nft add rule ip sfhs pre iifname "${IFACE}" udp dport 53 counter redirect to :"${DNS_PORT}" 2>/tmp/nft.err \
   && nft add rule ip sfhs pre iifname "${IFACE}" tcp dport 53 counter redirect to :"${DNS_PORT}" 2>/tmp/nft.err; then
  log "DNS coexistence: ${IFACE} :53 -> dnsmasq :${DNS_PORT} (works alongside a host DNS on :53)."
else
  log "WARNING: could not add the :53 -> :${DNS_PORT} DNS redirect: $(head -1 /tmp/nft.err 2>/dev/null)"
  log "         AP clients may not get DNS if a host DNS (AdGuard/Pi-hole) holds :53."
fi

# Health check: is the integration's proxy actually listening on proxy_port? A
# device can join the hotspot and resolve the redirect, yet still be offline if
# nothing answers.
if command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | grep -q ":${PROXY_PORT} "; then
  log "proxy port :${PROXY_PORT} is listening (Spider Farmer Bridge integration up)."
else
  log "WARNING: nothing is listening on :${PROXY_PORT}. Devices will join the hotspot"
  log "but stay OFFLINE until the Spider Farmer Bridge integration is running and its"
  log "proxy is reachable (DNS target ${DNS_TARGET}, device port 8883 -> :${PROXY_PORT})."
fi

# Status dashboard (HA ingress): connected clients, redirect + proxy health.
log "Starting status dashboard on ingress port 8099..."
INGRESS_PORT=8099 DNS_PORT="${DNS_PORT}" python3 /status_server.py &
STATUS_PID=$!

# Diagnostic: with dns_logging on, capture TCP SYNs on the hotspot so we can see
# exactly where the device tries to connect (IP:port) and whether it gets a
# reply. Shows up in the add-on log prefixed [tcpdump].
if [ "${DNS_LOGGING}" = "true" ] && command -v tcpdump >/dev/null 2>&1; then
  log "dns_logging on: capturing TCP SYNs on ${IFACE} ([tcpdump] lines)..."
  tcpdump -i "${IFACE}" -n -l 'tcp[tcpflags] & tcp-syn != 0' 2>/dev/null \
    | awk '{ print "[tcpdump] " $0; fflush(); }' >&2 &
  TCPDUMP_PID=$!
fi

log "Hotspot running. Waiting on services..."
WATCH=0
DNS_WATCH=0
while true; do
  [ -n "${DNSMASQ_PID}" ] && ! kill -0 "${DNSMASQ_PID}" 2>/dev/null && { log "dnsmasq exited."; break; }
  [ -n "${HOSTAPD_PID}" ] && ! kill -0 "${HOSTAPD_PID}" 2>/dev/null && { log "hostapd exited."; break; }
  # Every ~20s, make sure the host didn't rebuild nftables out from under us and
  # drop our masquerade/redirect (clients stay associated but lose internet, so
  # GGS controllers get stuck retrying NTP and never reach the cloud). Re-assert
  # them so it self-heals without an add-on/HA reload. (v0.8.2)
  WATCH=$((WATCH + 1))
  if [ "${WATCH}" -ge 4 ]; then WATCH=0; reassert_nft_if_missing; ensure_ap_up; fi
  # Every ~60s: the name lookups.
  DNS_WATCH=$((DNS_WATCH + 1))
  if [ "${DNS_WATCH}" -ge 12 ]; then DNS_WATCH=0; ensure_dns_ok; fi
  sleep 5
done
