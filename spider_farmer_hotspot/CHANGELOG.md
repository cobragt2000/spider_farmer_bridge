# Changelog

All notable changes to the **Spider Farmer Hotspot** add-on. The Supervisor
offers an update whenever the `version` in `config.yaml` increases; the notes
below are shown on the add-on's Changelog tab.

## 0.8.15

- **Fixed "Excellent (0 dBm)" on the status page.** A device that reached the
  hotspot without exchanging any data was shown with a perfect signal, and its last
  real reading was lost. The page now keeps the last real reading, or shows a dash
  when there is none.

## 0.8.14

- **Fixed devices that stayed offline after a reload of the integration.** The
  add-on answered name lookups on port 5353, which is also the port for network
  discovery (mDNS). Another add-on that does discovery on the host network, such
  as **ESPHome Device Builder**, took the lookups over when it started or noticed
  the hotspot. Connected devices kept working, but once their connection dropped
  they could no longer find the bridge and kept rejoining the Wi-Fi until this
  add-on was restarted. It now uses port 15353.
- **The name lookups are checked every minute.** If they get no answer, the add-on
  starts its name service again and says so in the log.
- The status page has a **Name lookups** line.
- The log shows the right add-on version again (0.8.13 called itself 0.8.12).

## 0.8.13

- **The status page now lists offline devices.** Below the connected clients, an
  **Offline devices** table shows every device that has dropped off the hotspot,
  the most recent first, with when it was last here and its last signal and IP
  address. The times survive a restart. Devices the integration knows but that
  have never joined this hotspot (for example, because they use your own Wi-Fi)
  are marked as such and not counted as offline.
- **Connected clients** now counts and lists only the devices that are connected
  right now.

## 0.8.12

- **Fixed the DOCKER-USER watchdog storm (false "rules missing" every ~20 s).**
  The checks that test whether the hotspot's nftables rules are present piped
  `nft list chain ... | grep -q`. `grep -q` closes the pipe the moment it finds a
  match, so `nft` is killed by SIGPIPE and, under `set -o pipefail`, the pipeline
  returns 141 instead of 0 -- which the add-on read as "rule absent". Since the
  rules are inserted at the **head** of `DOCKER-USER`, the match was always the
  first line, so the test failed on almost every watchdog pass: the two forward
  ACCEPT rules were re-inserted every 20-25 s and the `DOCKER-USER` chain grew
  without bound (one report reached 2044 rules in ~10 h). The checks now capture
  the chain listing into a variable and substring-match it (new `chain_has`
  helper), so they are reliable regardless of chain length -- the rules are
  inserted once and the watchdog stays quiet while they are present. Thanks to
  **@Le-NooNz** for the detailed diagnosis (#41).
- **Silenced the `/proc/sys/net/ipv4/ip_forward: Read-only file system` log
  line.** `/proc/sys` is read-only inside the add-on container and IP forwarding
  is already enabled at the host level, so the add-on now reads the value first
  and only attempts the write when it is actually off, with the shell's redirect
  error routed to `/dev/null`.

## 0.8.11

- **`wifi_interface` is now a free-text field — any Wi-Fi card works, including
  USB dongles.** It was previously a fixed dropdown offering only
  `auto`/`wlan0`/`wlan1`/`wlan2`, so a USB adapter that enumerates under a
  predictable name (e.g. an RT5370 showing up as `wlp1s0u1u3`) couldn't be
  selected at all — there was simply no choice for it. You can now type the exact
  interface name the add-on prints in its `detected wireless interfaces:` log line.
  (HA add-on option pages are static and can't list your live hardware in a
  dropdown, which is why a hardcoded list never worked for USB adapters.)
- **Clearer guidance when several radios are present.** If more than one AP-capable
  interface is detected (e.g. the Pi's built-in Wi-Fi plus a USB dongle), the log
  now reminds you to set `wifi_interface` to pin the specific one, since `auto`
  just takes the first it finds.

## 0.8.10

- **Wi-Fi diagnostics in the add-on log.** On startup (and whenever the watchdog
  has to recover the AP) the add-on now logs the radio's real state: regulatory
  domain, whether the interface is actually in AP mode, driver, powersave, the
  radio's supported modes, any competing NetworkManager profiles on the Wi-Fi
  interface, and recent driver/firmware errors. This makes "the AP comes up then
  the SSID disappears" reports diagnosable straight from the log, without needing
  host SSH. The radio MAC is deliberately not logged.
- **Watchdog now also catches a non-beaconing AP.** Previously it only noticed
  when NetworkManager *deactivated* the AP connection. It now also detects the
  case where NetworkManager still reports the connection active but the radio has
  dropped out of AP mode (a known brcmfmac behavior), and forces a full down/up to
  restore it.
- Quieted a harmless `ip_forward: Read-only file system` log line on HAOS (the
  value is already correct host-wide; the add-on no longer tries to rewrite it).

## 0.8.9

- **Self-heals when the AP drops (Raspberry Pi / brcmfmac fix).** On some Pi
  built-in radios NetworkManager would silently deactivate the access point after
  a background scan, connectivity check, or driver reset — the SSID stopped
  broadcasting even though the add-on and its DNS were still running, so it looked
  like "worked overnight, then the Wi-Fi vanished" and only an add-on restart
  brought it back. The watchdog now checks every ~20 s that NetworkManager still
  has the AP connection active and re-activates it if it was dropped, so the
  hotspot recovers on its own. No configuration needed.
- **Wi-Fi powersave now disabled at the driver level too.** In addition to the
  NetworkManager powersave setting, the add-on tells the radio directly
  (`iw dev … set power_save off`) on bring-up and after any re-activation —
  NetworkManager's property doesn't always stick on brcmfmac.
- Startup banner now reports the correct add-on version.

## 0.8.8

- **Coexists with AdGuard Home / Pi-hole (port 53).** A host-wide DNS server that
  listens on `0.0.0.0:53` used to stop the hotspot from starting — dnsmasq couldn't
  bind the hotspot's `:53` ("Address in use"), so DHCP and the `sf.mqtt` DNS spoof
  never came up. The add-on now runs its DNS on `:5353` and adds an nftables
  prerouting redirect of the hotspot interface's `:53` to it. The AP clients still
  point at `:53` and get the same answers; the host's own `:53` is left completely
  untouched. No configuration needed — it's automatic. Falls back to binding `:53`
  directly when nftables isn't available, and the failure log now names the likely
  culprit and the fix.

## 0.8.7

- **Add-on icon/logo.** The add-on now shows the Spider Farmer Bridge icon in the
  Add-on Store and on its info page (matching the integration). No behaviour change.

## 0.8.6

- Clear Supervisor deprecation warnings: use the `homeassistant_config` map
  instead of the deprecated `config` map, and drop the deprecated `armv7`/`armhf`
  architectures (keeps `aarch64` + `amd64`).
- The HA config dir now mounts at `/homeassistant` (was `/config`); the status
  page reads the device-name map from either location, so controller names keep
  showing across the change.

## 0.8.5

- **Fix: the add-on reported the wrong version at startup.** `run.sh` had a hard-coded
  `ADDON_VERSION` still reading `0.6.7`, so the startup log and status page showed a stale
  version even though the add-on was up to date. It now matches `config.yaml`. No behaviour
  change — hotspot, DNS/DHCP, the :8883 redirect and the update-blocking option are unchanged.

## 0.8.4

- **New: `block_updates` option.** Off by default. Turn it on to blackhole the
  firmware host (Alibaba OSS) so controllers can't download OTA updates over the
  hotspot; MQTT/control (via the local :8883 redirect) and NTP are unaffected. Turn
  it off to allow updates. Takes effect on add-on restart.

## 0.8.3

- **Fix: firmware/OTA downloads (and NTP) blocked for hotspot clients.** Docker/HAOS
  run a FORWARD chain with a DROP policy that only passes their own bridge networks;
  the hotspot subnet isn't one, so client->internet forwarding was silently dropped.
  DNS, DHCP and the local :8883 redirect still worked (so devices looked connected and
  control worked), but the controllers couldn't reach the internet — so firmware
  updates stalled at 0% and you had to move devices to your main network. The add-on
  now whitelists its subnet in DOCKER-USER (a terminating accept ahead of the FORWARD
  drop), and the watchdog re-adds it whenever Docker rebuilds that chain. Removed on
  shutdown so no orphan rules are left behind.


## 0.8.2

- **Self-healing NAT/redirect watchdog.** The masquerade (client internet) and the
  :8883 -> proxy redirect are nft rules the add-on adds at start. If the host
  rebuilds nftables (Docker/NetworkManager/Supervisor) it can silently drop them —
  DNS/DHCP keep working, but clients lose internet, so GGS controllers get stuck
  retrying NTP and never reach the cloud (they look "connected but offline" until an
  add-on/HA reload). A watchdog now re-checks every ~20s and re-asserts the rules if
  they've gone missing, so it recovers on its own. It also logs "WATCHDOG: ...
  reasserting" when it fires — a clear marker for diagnosing the cause.

## 0.8.1

### Changed
- **Device-name map read from `/config/sf/ap/`.** The connected-clients page now
  reads friendly names from `/config/sf/ap/sf_hotspot_devices.json` (where the
  integration now writes it), falling back to the old `/config/sf_hotspot_devices.json`
  so names keep showing if the integration hasn't updated yet. Needs Spider Farmer
  Bridge 3.19.118+ to write the new location. No configuration change required.

## 0.8.0

### Changed
- **Removed the `internet_access` option.** Joined devices always get real internet (IP forward + NAT
  to the host uplink), same as the LAN, which is what controllers need to come online. The toggle only
  invited breakage, so it's hardcoded on. No action required. To keep devices from reaching the Spider
  Farmer cloud, use the **Block cloud / local-only** toggle in the integration instead — it air-gaps
  both hotspot and NAT'd devices at the proxy.

## 0.7.2

### Changed
- **Removed the `dns_target` option.** `sf.mqtt.spider-farmer.com` now always resolves to the hotspot
  IP (where the integration's proxy listens) — the override was never needed. No action required.

## 0.7.1

### Added
- **Online status + last-seen** and **link speed** per client, from the same AP station table. The
  connected-clients list now shows Status (Online with how long since it was last heard from, or
  Offline when a device still holds a DHCP lease but has dropped off the air) and Link (the current
  Wi-Fi tx bitrate in Mbit/s).

## 0.7.0

### Added
- **Signal strength for each connected client.** The status page now shows a Signal column —
  Excellent / Great / OK / Poor with the dBm — read straight from the access point's station table
  (`iw station dump`), so you can see which grow controllers have a weak link to the hotspot.
- **Real device names.** When the Spider Farmer Bridge integration is running (v3.19.95+), it writes a
  `mac → name` map to `/config`, and the client list now shows the friendly device name (e.g. "SF
  Power Strip AC10") instead of the DHCP hostname ("GGS-CB") or "(unknown)". Falls back to the
  DHCP hostname, then "(unknown)", if the integration hasn't identified a device yet.

## 0.6.8

- **`proxy_port` now defaults to `8000`** (was `8883`), matching the integration's new
  default listen port. The MQTT broker add-on binds `8883` on the HA host, so the proxy
  listens on `8000` and the add-on redirects the hotspot's inbound `8883` there. Existing
  installs keep whatever you set; new installs line up out of the box. If you changed the
  integration's listen port, set `proxy_port` to match.

## 0.6.7

- **Dropped the socat forwarder + :18883 hop.** Now that we know the integration proxy
  listens on 0.0.0.0, the nft rule redirects the device's :8883 **straight to the proxy
  port** (e.g. :8000) instead of bouncing through a socat listener on :18883. The redirect
  (which pre-empts Mosquitto) is still required and unchanged; this just removes the extra
  process, the extra port, and the `socat` package. Also preserves the device's real source
  IP (socat had masked it as 127.0.0.1). Dashboard shows the redirect packet count.

## 0.6.6

- **Firewall consolidated onto native nftables; iptables dropped.** All rules - the :8883
  redirect, the internet MASQUERADE, and the forward accepts - now live in one nft table
  (`sfhs`), so teardown is a single `nft delete table`. Removed the `iptables` package and
  the iptables-nft code paths. No behaviour change; the working path is identical, just one
  firewall tool instead of two. (nft syntax validated; note the forward chain is named
  `fwdc` because `fwd` is a reserved word.)

## 0.6.5

- **Cleanup (no functional change to the working path).** Removed dead code left from the
  abandoned DNAT-to-LAN-IP attempt (`LAN_IP`). Moved the noisy diagnostics behind the
  existing `dns_logging` toggle: the verbose regulatory/channel dump and dnsmasq's
  per-transaction DHCP + DNS query logging now only appear when `dns_logging` is on. The
  DHCP lease file (which powers the dashboard's client list) is still always written, and
  the concise one-line status messages (backend, forwarder, redirect, proxy check) stay.

## 0.6.4

- **Interception via native nftables at an early priority.** The iptables-nft REDIRECT of
  :8883 wasn't reliably matching on HAOS (probably other nat chains ran first). The add-on
  now installs a native `nft` rule in its own table at priority -150 - ahead of Docker/HAOS
  - to redirect the device's :8883 to the socat forwarder on :18883 (with a packet counter).
  Falls back to iptables-nft if `nft` is unavailable. This pre-empts Mosquitto so both can
  share the host.

## 0.6.3

- **Cloud path now survives the Mosquitto :8883 clash.** Since no socket can share :8883
  with Mosquitto, the add-on intercepts the device's :8883 with an iptables REDIRECT (in
  PREROUTING, before the socket layer, so Mosquitto never sees it) and points it at a free
  port (18883) where socat listens and bridges to the proxy on 127.0.0.1:proxy_port. This
  combines packet-layer interception with a forwarder we fully control. The dashboard shows
  both the forwarder state and the redirect packet count.

## 0.6.2

- **Fix: port 8883 clash with the Mosquitto broker.** HA's Mosquitto add-on binds :8883 on
  all interfaces, so the forwarder's `0.0.0.0:8883` bind failed with "address in use". The
  forwarder now binds the **specific hotspot IP** (`<hotspot_ip>:8883`) with SO_REUSEADDR,
  which coexists with Mosquitto's wildcard bind - the device's traffic to the hotspot IP
  reaches the SF proxy while Mosquitto keeps :8883 everywhere else. Also waits for the
  hotspot IP to be assigned before binding.

## 0.6.1

- **Fix: socat forwarder failed to bind.** It bound the specific hotspot IP (which may not
  be assigned yet at that moment) and its error was suppressed. Now it listens on `0.0.0.0`
  and the real socat error is written to the log if it still fails.

## 0.6.0

- **Cloud connection now uses a userspace forwarder instead of iptables NAT.** The device's
  SYN to the hotspot IP:8883 was getting no reply because HAOS's firewall drops the NAT
  (REDIRECT/DNAT) path - yet inbound to a *listening socket* on the hotspot works (dnsmasq
  answers DHCP/DNS there). So the add-on now runs `socat`, listening on
  `<hotspot_ip>:8883` and forwarding to the proxy at `127.0.0.1:<proxy_port>`. The kernel
  sends the SYN-ACK from a real socket - nothing for the firewall to drop. Replaces the
  8883->proxy iptables redirect. The dashboard shows the forwarder's listening state.

## 0.5.7

- **Fix: light's SYN to the proxy got no reply (dropped).** tcpdump showed the device
  sending SYN to 192.168.10.1:8883 with zero replies - the `REDIRECT` to the hotspot IP was
  being dropped by the host firewall on HAOS. The add-on now **DNATs** tcp/8883 to the
  host's detected **wired LAN IP:proxy_port** - the exact destination the working router-NAT
  rule uses, which HAOS already permits - instead of REDIRECT to the hotspot IP.
  (Falls back to REDIRECT if the LAN IP can't be detected.)

## 0.5.6

- **Fix: tcpdump capture produced no output** - the prefix pipe used `sed -u`, which
  BusyBox's sed doesn't support, so it errored instead of logging. Switched to `awk` with
  per-line flush; the `[tcpdump]` lines now appear in the log.

## 0.5.5

- **Diagnostics.** With `dns_logging` on, the add-on now runs a `tcpdump` capture of TCP
  SYNs on the hotspot (`[tcpdump]` lines in the log) so we can see exactly where the device
  tries to connect and whether it gets a reply. Also logs the effective `ip_forward` value.
- Note: writing `/proc/sys/net/ipv4/ip_forward` from the container is blocked (read-only),
  so hotspot internet relies on the host having forwarding enabled (Docker usually does).

## 0.5.4

- **Fix: iptables rules had no effect on HAOS (0 redirect hits).** The container's default
  `iptables` is the legacy backend, but Home Assistant OS processes **nftables** — so the
  8883->proxy redirect and the internet-NAT rules were added to a table the kernel never
  evaluates. They reported success yet matched 0 packets, which is why the light dialed
  192.168.10.1 but nothing reached the proxy. The add-on now uses `iptables-nft` (the
  nft-backed backend) so the rules land in the ruleset the kernel actually uses.

## 0.5.3

- **Internet access for the hotspot (likely fix for "connected but offline").** The add-on
  now enables IP forwarding + NAT (MASQUERADE) from the hotspot subnet to the host's uplink,
  so joined devices have real internet just like they do on the LAN in the router-NAT method.
  Many controllers won't open their cloud MQTT connection until they can reach the internet,
  which left them joined but offline on an isolated hotspot. The `:8883` redirect still
  intercepts the cloud connection to the local proxy. New `internet_access` option (default
  on) to disable it if you want a fully isolated hotspot.

## 0.5.2

- **Dashboard: redirect packet counter.** When `proxy_port` != 8883, the dashboard now
  shows how many packets have hit the 8883 -> proxy redirect rule. 0 pkts means no device
  has actually sent traffic to :8883 on the hotspot (it isn't attempting the cloud
  connection, or is using a cached IP); >0 confirms the redirect is catching it.

## 0.5.1

- **Fix: DNS/DHCP logs were invisible.** dnsmasq defaulted to syslog (absent in the
  container), so `log-dhcp` and the `dns_logging` query log never reached the add-on
  Log tab. Added `log-facility=-` so all dnsmasq logging goes to stderr and shows up
  in the log.

## 0.5.0

- **`proxy_port` option + port redirect.** Devices always connect to the cloud on
  tcp/8883, but the integration's proxy may listen elsewhere (e.g. :8000). Set
  `proxy_port` to the integration's listen port and the add-on redirects the
  hotspot's inbound 8883 to it (iptables), so devices actually reach the proxy —
  the job the router did in the NAT method. The startup health check and the
  dashboard now reflect the configured port and show the 8883 -> proxy_port
  redirect.

## 0.4.0

- **Status dashboard (HA ingress).** The add-on now has a Web UI (Open in the
  sidebar / add-on page) showing the AP settings, the DNS redirect target,
  whether the integration's proxy is **listening on :8883**, and a live table of
  **connected Wi-Fi clients** (name / IP / MAC / lease) from the DHCP leases.
- **DHCP logging** is always on now (`log-dhcp` + a lease file), so the add-on
  log shows each device's DHCP handshake and assigned IP. New **`dns_logging`**
  option adds per-query DNS logging to see the controller's cloud lookups
  (noisy; off by default).
- **Proxy health check at startup:** logs a clear warning if nothing is
  listening on :8883 (a device can join the hotspot yet stay offline if the
  integration/proxy isn't reachable at the DNS target).

## 0.3.9

- **Raspberry Pi / brcmfmac support:** disable Wi-Fi powersave on the AP
  connection in the nmcli backend, which improves access-point stability on
  Broadcom radios (Pi 3B+/4/5 built-in Wi-Fi). Applied best-effort so it can
  never break the connection.
- Docs: documented that the Pi's built-in Wi-Fi is supported and that `auto`
  (nmcli) is the recommended backend there.

## 0.3.8

- **New `security` option** (`wpa2` / `wpa` / `open`) for both backends. This is
  a workaround for radios whose driver can't set a WPA2/CCMP key in AP mode
  (e.g. old Ralink `rt73usb`, which reaches `AP-ENABLED` then fails with
  `key not allowed` / `Failed to set beacon parameters`): try `wpa` (TKIP) or,
  as a hardware test only, `open`. When `open`, no password is required.
- Docs: added a Wi-Fi adapter compatibility section with the log symptoms of an
  incompatible radio and known-good AP chipsets (MediaTek MT7601U/MT76x2U,
  Ralink RT5370/rt2800usb).

## 0.3.7

- **hostapd:** dropped `ieee80211n`/`wmm` so the AP uses a plain 20MHz channel.
  This avoids the HT40 "(extension) channel is disabled" failure some radios hit
  even in a valid country domain.
- **Diagnostics:** the startup now logs the radio's driver/chipset, whether any
  radio is self-managed, the full `iw reg get` output, and the actual 2.4GHz
  channel flags for the chosen radio - so a channel that's `disabled`/`no IR` at
  the radio level is visible in the log.

## 0.3.6

- Version bump to ensure the Supervisor detects the update. Includes all of the
  0.3.5 regulatory-domain handling. No other change. **When pushing, confirm
  `config.yaml` on GitHub shows the new `version:` - the Supervisor reads the
  version from that file only.**

## 0.3.5

- **Fix (root cause of AP failures):** both backends were failing because the
  radio sat in the world ("00") regulatory domain, where 2.4GHz AP transmission
  is forbidden - hostapd reported "channel is disabled" and NetworkManager timed
  out as "802.1X supplicant took too long to authenticate". The add-on now sets
  the regulatory domain (`iw reg set <country_code>`) before starting either
  backend, logs the domain before/after, flags self-managed radios, and prints a
  clear warning (with the exact HA setting to change) if the domain is still
  world/unset. Added the `wireless-regdb` package.
- **Note:** the definitive fix is host-side - set your country under
  **Settings > System > General > Country** in Home Assistant, which sets the
  system-wide Wi-Fi regulatory domain.

## 0.3.4

- **Build:** removed the deprecated `build.yaml`. The base-image `LABEL` moved
  into the Dockerfile and `ARG BUILD_FROM` now has a default, which silences the
  Supervisor's "build.yaml is deprecated" and Docker's `InvalidDefaultArgInFrom`
  warnings. The Supervisor still injects the correct per-architecture base image
  at build time (archs are declared in `config.yaml`). No runtime change.

## 0.3.3

- **Fix (build):** removed the `rfkill` apk package - it does not exist in the
  Alpine 3.19 base and broke the image build. `/dev/rfkill` isn't exposed to the
  add-on container anyway, so the tool couldn't have run; the hostapd fallback
  still sets the regulatory domain via `iw reg set`, and the `rfkill unblock`
  call remains guarded so it's simply skipped when the tool is absent.

## 0.3.2

- Log the running add-on version at startup (`... add-on v0.3.2 starting`) to
  make support and update verification easier. No functional change to the
  hotspot or DNS behaviour.

## 0.3.1

- **Fix (nmcli):** the AP connection is now built in a single `nmcli con add`
  with `802-11-wireless.mode ap` set at creation. Previously the mode was applied
  by a follow-up `modify` that also carried an invalid per-connection country
  property; when NetworkManager rejected that property the whole command was
  silently dropped, leaving the radio in client mode and failing with
  "Wi-Fi network could not be found".
- **Fix (nmcli):** `con add` / `con up` errors are surfaced to the log instead of
  being swallowed, so real NetworkManager messages are visible.
- **Fix (hostapd fallback):** run `rfkill unblock all` and `iw reg set <country>`
  and add `ieee80211d=1` before starting hostapd, addressing
  "channel is disabled" on radios whose regulatory domain wasn't set. Added the
  `rfkill` package.

## 0.3.0

- **Wi-Fi interface dropdown + auto-detection.** `wifi_interface` is now a
  dropdown (`auto` / `wlan0` / `wlan1` / `wlan2`) defaulting to `auto`. On start
  the add-on enumerates wireless interfaces, prefers one that advertises AP mode,
  selects it, and logs every card it found (so oddly-named USB dongles are
  handled and easy to identify for a manual override).

## 0.2.0

- **NetworkManager AP backend.** New `ap_backend` option (`auto` / `nmcli` /
  `hostapd`). On Home Assistant OS, `nmcli` lets NetworkManager own the AP so it
  no longer fights the OS for the radio; our dnsmasq still provides DHCP and the
  DNS override. `auto` picks nmcli when a running NetworkManager is present, else
  hostapd, and falls back to hostapd if nmcli fails.
- Added `host_dbus` so the in-container `nmcli` can reach the host NetworkManager.

## 0.1.0

- Initial release. Wi-Fi access point (hostapd) on a dedicated radio plus
  dnsmasq for DHCP and a local DNS override that points
  `sf.mqtt.spider-farmer.com` at the Spider Farmer Bridge proxy — so GGS
  controllers reach the integration over Wi-Fi with no router NAT rule.
