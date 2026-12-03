"""SSL contexts for both legs. Both read files: call them in an executor.

- Device leg: TLS 1.2+ with the bundled ``server.pem``/``server_key.pem``. The bundled
  CA can not be regenerated, it is baked into the devices' trust store (invariant 1). No client
  certificate is requested; the devices do not send one.
- Cloud leg: TLS 1.2+, verified against the bundled ``upstream_ca.pem`` with hostname check
  .
"""
from __future__ import annotations

import ssl


def server_context(cert_file: str, key_file: str) -> ssl.SSLContext:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.load_cert_chain(certfile=cert_file, keyfile=key_file)
    return ctx


def upstream_context(ca_file: str | None = None, *, ca_data: str | None = None) -> ssl.SSLContext:
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    ctx.check_hostname = True
    ctx.verify_mode = ssl.CERT_REQUIRED
    ctx.load_verify_locations(cafile=ca_file, cadata=ca_data)
    return ctx
