#!/usr/bin/env python3
"""Tiny status page for the Spider Farmer Hotspot add-on (served via HA ingress).

Shows the AP settings, the DNS redirect target, whether the integration's proxy
is listening on :8883, the connected Wi-Fi clients, and the devices that have
dropped off.
"""
import html
import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

OPTIONS = "/data/options.json"
LEASES = "/data/dnsmasq.leases"
# When each device was last on the hotspot; survives add-on and host restarts.
LAST_SEEN = "/data/last_seen.json"
SAMPLE_SEC = 30
SAVE_SEC = 600          # an SD card should not be written every sample
# The Spider Farmer Bridge integration writes this map (mac -> friendly name)
# into HA's config dir, which this add-on mounts read-write. With the modern
# `homeassistant_config` map it mounts at /homeassistant (was /config under the
# deprecated `config` map); we try each candidate so names keep working on either
# mount, with the bare filename as the pre-3.x fallback. (add-on 0.8.6)
DEVICE_MAP_CANDIDATES = [
    "/homeassistant/sf/ap/sf_hotspot_devices.json",
    "/homeassistant/sf_hotspot_devices.json",
    "/config/sf/ap/sf_hotspot_devices.json",
    "/config/sf_hotspot_devices.json",
]
PORT = int(os.environ.get("INGRESS_PORT", "8099"))
DNS_PORT = int(os.environ.get("DNS_PORT", "53"))
BRIDGE_NAME = "sf.mqtt.spider-farmer.com"


def opts():
    try:
        with open(OPTIONS) as f:
            return json.load(f)
    except Exception:
        return {}


def device_names():
    """mac (lower, no separators) -> friendly name, from the integration.
    Reads whichever HA-config mount exists (/homeassistant now, /config legacy),
    so names keep working across the map migration and location change."""
    raw = None
    for path in DEVICE_MAP_CANDIDATES:
        try:
            with open(path) as f:
                raw = json.load(f)
            break
        except (FileNotFoundError, OSError):
            continue
    if raw is None:
        return {}
    try:
        out = {}
        for k, v in raw.items():
            mac = re.sub(r"[^0-9a-f]", "", str(k).lower())
            name = v.get("name") if isinstance(v, dict) else v
            if mac and name:
                out[mac] = str(name)
        return out
    except Exception:
        return {}


def stations():
    """mac (lower, colon) -> {signal dBm, inactive ms, tx MBit/s}, from the AP's
    station table across all wifi interfaces. A device present here is currently
    associated (online); one only in the DHCP leases is offline."""
    out = {}
    try:
        ifaces = re.findall(
            r"Interface (\w+)",
            subprocess.run(["iw", "dev"], capture_output=True, text=True,
                           timeout=2).stdout,
        )
    except Exception:
        ifaces = []
    for ifc in ifaces:
        try:
            dump = subprocess.run(
                ["iw", "dev", ifc, "station", "dump"],
                capture_output=True, text=True, timeout=2,
            ).stdout
        except Exception:
            continue
        cur = None
        for ln in dump.splitlines():
            m = re.match(r"Station ([0-9a-fA-F:]{17})", ln)
            if m:
                cur = out.setdefault(m.group(1).lower(), {})
                continue
            if cur is None:
                continue
            # 0 means "nothing received from it yet", not a perfect signal.
            s = re.search(r"signal:\s*(-\d+)", ln)
            if s:
                cur["signal"] = int(s.group(1))
            i = re.search(r"inactive time:\s*(\d+)", ln)
            if i:
                cur["inactive"] = int(i.group(1))
            t = re.search(r"tx bitrate:\s*([\d.]+)", ln)
            if t:
                cur["tx"] = float(t.group(1))
    return out


def fmt_ago(ms):
    """A wifi 'inactive time' in ms -> a short 'last seen' string."""
    if ms is None:
        return ""
    s = ms / 1000.0
    if s < 5:
        return "now"
    if s < 90:
        return f"{int(s)}s ago"
    return f"{int(s // 60)}m ago"


def signal_quality(dbm):
    """dBm -> (label, colour). None dBm -> unknown."""
    if dbm is None:
        return "—", "#8b98a5"
    if dbm >= -55:
        return "Excellent", "#3fb950"
    if dbm >= -67:
        return "Great", "#56d364"
    if dbm >= -75:
        return "OK", "#d29922"
    return "Poor", "#f85149"


def leases():
    rows = []
    try:
        with open(LEASES) as f:
            for ln in f:
                p = ln.split()
                if len(p) >= 4:
                    rows.append((p[1], p[2], p[3], p[0]))  # mac, ip, name, expiry
    except FileNotFoundError:
        pass
    return rows


def mac_key(mac):
    return re.sub(r"[^0-9a-f]", "", str(mac).lower())


class Seen:
    """When each device was last on the hotspot, and with which address and signal."""

    def __init__(self, path=LAST_SEEN):
        self.path = path
        self.lock = threading.Lock()
        self.saved_at = 0.0
        self.online = None
        try:
            with open(path) as f:
                raw = json.load(f)
            self.data = {k: v for k, v in raw.items()
                         if isinstance(v, dict) and isinstance(v.get("at"), (int, float))}
            for v in self.data.values():        # up to 0.8.14, "no reading" was saved as 0
                if v.get("signal") == 0:
                    v["signal"] = None
        except Exception:
            self.data = {}

    def update(self, sta, rows, names, now):
        """Note who is on the hotspot. Written when that changes, else every SAVE_SEC."""
        leased = {mac_key(r[0]): r for r in rows}
        with self.lock:
            for mac, st in sta.items():
                key = mac_key(mac)
                old = self.data.get(key, {})
                lease = leased.get(key)
                self.data[key] = {"at": int(now), "mac": mac,
                                  "ip": lease[1] if lease else old.get("ip"),
                                  "signal": st.get("signal", old.get("signal"))}
            if names:       # forget phones and laptops once their lease is gone
                self.data = {k: v for k, v in self.data.items() if k in names or k in leased}
            online = {mac_key(m) for m in sta}
            if online == self.online and now - self.saved_at < SAVE_SEC:
                return
            self.online, self.saved_at = online, now
            try:
                with open(self.path + ".tmp", "w") as f:
                    json.dump(self.data, f)
                os.replace(self.path + ".tmp", self.path)
            except OSError:
                pass

    def get(self, key):
        with self.lock:
            return dict(self.data.get(key, {}))


SEEN = Seen()


def watch():
    while True:
        try:
            SEEN.update(stations(), leases(), device_names(), time.time())
        except Exception as err:
            print(f"last-seen check failed: {err}", flush=True)
        time.sleep(SAMPLE_SEC)


def fmt_since(sec):
    """Seconds -> how long ago, for a device that is gone."""
    if sec < 90:
        return "a minute ago"
    if sec < 5400:
        return f"{int(sec // 60)} min ago"
    if sec < 172800:
        return f"{int(sec // 3600)} h ago"
    return f"{int(sec // 86400)} days ago"


def client_name(key, hostname, names):
    """The integration's friendly name, else the DHCP hostname, else "(unknown)"."""
    if names.get(key):
        return html.escape(names[key])
    if hostname and hostname != "*":
        return html.escape(hostname)
    return "<span style='opacity:.55'>(unknown)</span>"


def signal_html(dbm):
    label, colour = signal_quality(dbm)
    txt = label + (f" ({dbm} dBm)" if dbm is not None else "")
    return f"<span style='color:{colour}'>{txt}</span>"


DASH = "<span style='opacity:.4'>—</span>"


def connected_rows(sta, rows, names, now):
    """One table row per client that is on the hotspot right now."""
    leased = {mac_key(r[0]): r for r in rows}
    out = []
    for mac, st in sta.items():
        key = mac_key(mac)
        _, ip, hostname, exp = leased.get(key, (mac, "", "", ""))
        try:
            left = int(exp) - int(now)
            lease = f"{left // 60} min" if left > 0 else "expired"
        except ValueError:
            lease = html.escape(exp) or DASH
        ago = fmt_ago(st.get("inactive"))
        status = ("<span style='color:#3fb950'>Online</span>"
                  + (f" <span style='opacity:.55'>· {ago}</span>" if ago else ""))
        tx = st.get("tx")
        link = f"{tx:g} Mbit/s" if tx is not None else DASH
        nm = client_name(key, hostname, names)
        out.append((nm.lower(), f"<tr><td>{nm}</td><td>{status}</td>"
                    f"<td>{signal_html(st.get('signal'))}</td><td>{link}</td>"
                    f"<td>{html.escape(ip) or DASH}</td><td>{html.escape(mac)}</td>"
                    f"<td>{lease}</td></tr>"))
    return [row for _, row in sorted(out)]


def offline_rows(sta, rows, names, seen, now):
    """(rows of devices that dropped off, rows of known devices never seen here)."""
    online = {mac_key(m) for m in sta}
    leased = {mac_key(r[0]): r for r in rows}
    gone, never = [], []
    for key in (set(names) | set(leased)) - online:
        last = seen.get(key)
        lease = leased.get(key)
        mac = last.get("mac") or (lease[0] if lease else ":".join(re.findall("..", key)))
        ip = last.get("ip") or (lease[1] if lease else "")
        nm = client_name(key, lease[2] if lease else "", names)
        here = bool(last or lease)
        when = fmt_since(max(0, now - last["at"])) if last else DASH
        status = ("<span style='color:#f85149'>Offline</span>" if here
                  else "<span style='color:#8b98a5'>Not seen on this hotspot yet</span>")
        row = (f"<tr><td>{nm}</td><td>{status}</td><td>{when}</td>"
               f"<td>{signal_html(last.get('signal'))}</td>"
               f"<td>{html.escape(ip) or DASH}</td><td>{html.escape(mac)}</td></tr>")
        # Most recently lost first, then by name.
        (gone if here else never).append((-last.get("at", 0), nm.lower(), row))
    return [r[2] for r in sorted(gone)], [r[2] for r in sorted(never)]


def redirect_hits():
    """Packets that hit the nft 8883 -> proxy redirect rule (None if none)."""
    try:
        out = subprocess.run(
            ["nft", "list", "chain", "ip", "sfhs", "pre"],
            capture_output=True, text=True, timeout=2,
        ).stdout
        m = re.search(r"counter packets (\d+)", out)
        if m:
            return int(m.group(1))
    except Exception:
        pass
    return None


def proxy_listening(port=8883):
    for fam, addr in ((socket.AF_INET, ("127.0.0.1", port)),):
        s = socket.socket(fam, socket.SOCK_STREAM)
        s.settimeout(0.4)
        try:
            if s.connect_ex(addr) == 0:
                return True
        except OSError:
            pass
        finally:
            s.close()
    return False


def dns_works(ip, port, target, tries=3, timeout=1.0):
    """True if the hotspot's own name service answers with the bridge's address."""
    try:
        want = socket.inet_aton(target)
    except OSError:
        return False
    ask = (b"\x5f\x5f\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00"
           + b"".join(bytes([len(p)]) + p.encode() for p in BRIDGE_NAME.split("."))
           + b"\x00\x00\x01\x00\x01")
    for _ in range(tries):
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(timeout)
            try:
                s.connect((ip, port))
                s.send(ask)
                got = s.recv(512)
            except OSError:
                continue
            if got[:2] == ask[:2] and got.endswith(want):
                return True
    return False


def page():
    o = opts()
    hotspot_ip = o.get("hotspot_ip", "")
    dns_target = o.get("dns_target") or hotspot_ip
    proxy_port = int(o.get("proxy_port", 8883) or 8883)
    rows = leases()
    up = proxy_listening(proxy_port)
    proxy_html = (
        f"<span style='color:#3fb950'>:{proxy_port} listening ✓</span>" if up
        else f"<span style='color:#f85149'>:{proxy_port} NOT listening ✗ — is the "
             "Spider Farmer Bridge integration running?</span>"
    )
    dns_html = (
        "<span style='color:#3fb950'>answering ✓</span>"
        if dns_works(hotspot_ip, DNS_PORT, dns_target, tries=1, timeout=0.4)
        else "<span style='color:#f85149'>NOT answering ✗ — devices that reconnect cannot find "
             "the bridge; the add-on restarts it within a minute</span>"
    )
    redirect_html = f" (device :8883 &rarr; proxy :{proxy_port})"
    hits = redirect_hits()
    if hits is not None:
        hcolor = "#3fb950" if hits > 0 else "#d29922"
        note = "" if hits > 0 else " (no device traffic on :8883 yet)"
        hits_html = (f"<div style='margin-top:6px'><span class=k>Cloud redirect:</span> "
                     f"<span style='color:{hcolor}'>{hits} pkts{note}</span></div>")
    else:
        hits_html = ""
    names = device_names()
    sta = stations()
    now = time.time()
    SEEN.update(sta, rows, names, now)
    on = connected_rows(sta, rows, names, now)
    trs = "".join(on) or ("<tr><td colspan=7 style='opacity:.55'>No clients connected yet"
                          "</td></tr>")
    gone, never = offline_rows(sta, rows, names, SEEN, now)
    offline_html = ""
    if gone or never:
        colour = "#f85149" if gone else "#8b98a5"
        offline_html = (
            f"<div class=card><h3 style='color:{colour}'>Offline devices ({len(gone)})</h3>"
            "<table><tr><th>Name</th><th>Status</th><th>Last here</th><th>Last signal</th>"
            f"<th>Last IP</th><th>MAC</th></tr>{''.join(gone + never)}</table></div>")
    e = lambda v: html.escape(str(v))
    return f"""<!doctype html><html><head><meta charset=utf-8>
<meta http-equiv=refresh content=10>
<title>Spider Farmer Hotspot</title>
<style>
body{{font-family:system-ui,sans-serif;margin:16px;background:#0e0e0e;color:#e6e6e6}}
h2{{font-weight:500;margin:.2em 0}} h3{{font-weight:500}}
table{{border-collapse:collapse;width:100%}}
td,th{{text-align:left;padding:7px 9px;border-bottom:1px solid #2a2a2a;font-size:14px}}
th{{color:#9aa;font-weight:400}}
.card{{background:#181818;border-radius:12px;padding:12px 16px;margin-bottom:14px}}
.k{{color:#8b98a5}}
</style></head><body>
<h2>Spider Farmer Hotspot</h2>
<div class=card>
  <div><span class=k>SSID:</span> {e(o.get('ssid',''))} &nbsp;
       <span class=k>Channel:</span> {e(o.get('channel',''))} &nbsp;
       <span class=k>AP IP:</span> {e(o.get('hotspot_ip',''))} &nbsp;
       <span class=k>Interface:</span> {e(o.get('wifi_interface',''))}</div>
  <div style='margin-top:6px'><span class=k>DNS redirect:</span>
       sf.mqtt.spider-farmer.com &rarr; {e(dns_target)}:8883{redirect_html}</div>
  <div style='margin-top:6px'><span class=k>Name lookups:</span> {dns_html}</div>
  <div style='margin-top:6px'><span class=k>Proxy:</span> {proxy_html}</div>
  {hits_html}
</div>
<div class=card>
  <h3>Connected clients ({len(on)})</h3>
  <table><tr><th>Name</th><th>Status</th><th>Signal</th><th>Link</th><th>IP</th><th>MAC</th><th>Lease left</th></tr>{trs}</table>
</div>
{offline_html}
<p style='opacity:.5;font-size:12px'>Auto-refreshes every 10s. Grow gear should
appear here within a minute of joining the hotspot. If a device is listed here
but still offline in the app, the proxy/redirect is the next thing to check.</p>
</body></html>"""


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        body = page().encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    if sys.argv[1:2] == ["--dns-check"]:
        sys.exit(0 if dns_works(sys.argv[2], int(sys.argv[3]), sys.argv[4]) else 1)
    threading.Thread(target=watch, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", PORT), H).serve_forever()
