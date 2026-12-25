# Security Policy

## Supported Versions

Security fixes go into the latest release only. Always update to it before
reporting an issue.

| Version | Supported |
| ------- | --------- |
| 4.6.x (latest) | :white_check_mark: |
| 4.0.x to 4.5.x | :warning: update first |
| 3.x or earlier | :x: |

The Spider Farmer Hotspot add-on has its own version number; the same applies to
it: only its latest version (0.8.13 or newer) receives fixes.

## Reporting a Vulnerability

**Please do not open a public GitHub issue for a security problem.**

Report it privately via GitHub's **Security → Report a vulnerability** (private
security advisory) on this repository. If that isn't available to you, reach the
maintainer through the community Discord (linked in the README) and ask for a
private channel — do **not** post details in a public channel.

Please include:

- The affected version (`custom_components/sf/manifest.json` → `version`).
- A description of the issue and its impact.
- Steps to reproduce (and a proof-of-concept if you have one).
- Any relevant logs — **with MACs, IPs, `uid` values, and Wi-Fi names and
  passwords redacted**.

What to expect:

- Acknowledgement within about a week (this is a hobby project — please be patient).
- Coordinated disclosure: we'll agree on a fix and a disclosure timeline before
  any public write-up. Credit is given unless you prefer to stay anonymous.

## Security model

This integration is a **local bridge**. It runs entirely on your Home Assistant
host and needs no cloud account; signing in to a Spider Farmer account is optional
(see [Credentials & data](#credentials--data)). It works as a transparent
**TLS man-in-the-middle (MITM) proxy**: each Spider Farmer GGS device's own TLS
connection to the Spider Farmer cloud is terminated locally so status frames can
be decoded into HA entities and (optionally) commands injected back. Understanding
that design is the key to using it safely.

### Certificates & TLS

- **Device-facing side (the bridge acts as the "cloud").** The device only trusts
  a specific CA that is baked into its firmware trust store, so the bridge must
  present the matching, **bundled** certificate and key (`server.pem` and
  `server_key.pem` in `custom_components/sf/certs/`).
  Because that key is shipped with the integration, it is **not secret** — anyone
  who can both (a) reach a GGS device on your LAN and (b) redirect its traffic
  (DNS/router redirect or the Spider Farmer Hotspot add-on) could impersonate the
  cloud to that device. Treat LAN access and traffic-redirect control as the real
  trust boundary. This is inherent to the device's design, not a defect the bridge
  can remove.
- **Cloud-facing side.** When the bridge forwards a device's traffic upstream to
  the real Spider Farmer cloud, it **verifies the cloud's certificate**
  (`check_hostname = True`, `verify_mode = CERT_REQUIRED`). The bridge does not
  weaken or bypass upstream TLS.

### Network exposure

- The proxy listens on a LAN port (default **8000**, configurable). **Keep it on a
  trusted network and never port-forward it to the internet.** It speaks the GGS
  device protocol, not a hardened public service.
- Without a Spider Farmer account, the integration sends nothing new off your
  network. If you sign in, it also contacts `api.spider-farmer.com` over HTTPS for
  the sign-in, your outlet names, firmware checks and planting templates.
- The devices themselves still reach the Spider Farmer cloud through the bridge
  unless you firewall them or turn on **Block cloud** in the integration's settings.

### Device control

- Writing commands back to devices is **disabled by default** (`allow_control` =
  off). Read-only monitoring never injects anything. Enable control only if you
  want HA to change device settings, and only on a trusted network.
- Config writes are block-preserving and staged/atomic (the `sf.apply_bundle`
  path), reducing the chance of a partial write corrupting a device's config.

### Bluetooth

- Bluetooth is optional. The backup connection is **off by default**. Listening for
  new controllers nearby only receives what they broadcast; the integration connects
  to a device only when you add one or when the backup connection is on.
- The controllers accept Bluetooth connections **without pairing or a password**, and
  the encryption keys are the same for every device of a type. Someone within
  Bluetooth range could therefore read or control a device. This is inherent to the
  devices and is the case with or without this integration.
- When you add a device over Bluetooth, your Wi-Fi password is sent to the device
  over that same link and is not saved by the integration. Do it when you trust who
  is in range, and prefer a separate Wi-Fi for the controllers, such as the one of
  the hotspot add-on.

### Credentials & data

- Without signing in, the integration stores **no Spider Farmer credentials**: it
  proxies each device's own already-authenticated connection.
- If you sign in to a Spider Farmer account, your **password is not saved**. Home
  Assistant does store what the service returns: a session token, the account's
  email, nickname and user id, and its MQTT user name and password. Like all
  integration settings they are kept unencrypted in Home Assistant's `.storage`
  folder and are part of its backups, so **protect both**. Signing out in the
  integration removes them.
- Data handled is grow-environment telemetry and device configuration (temps,
  humidity, soil, schedules, alarms). Device identifiers (MAC, `uid`) pass through
  and may appear in the optional diagnostic log — **redact these before sharing a
  log.**
- Since 4.6.0 the diagnostic log hides Wi-Fi names and passwords. **Logs written by
  earlier versions can contain them** if the Wi-Fi of a device was changed through
  the bridge: check or delete those before you share anything.

## Scope

In scope: the integration code (`custom_components/sf/`), the bundled Lovelace
cards, and the Spider Farmer Hotspot add-on in this repository. Out of scope:
vulnerabilities in Home Assistant itself, the Spider Farmer devices or their
firmware, and the Spider Farmer cloud service.
