"""Constants of the Spider Farmer Bridge integration.

Keys and defaults are the original, because they are stored in existing config
entries. Only runtime plumbing (signals, ``hass.data`` keys of the old bus) is gone. Names a second
copy of the integration must not share (domain, events, paths,...) come from :mod:`.variant`.
"""
from __future__ import annotations

import re
from typing import Final

from . import variant

DOMAIN: Final = variant.DOMAIN
TITLE: Final = variant.TITLE
MANUFACTURER: Final = "Spider Farmer"

# ── entry.data ─────────────────────────────────────
CONF_LISTEN_PORT: Final = "listen_port"
CONF_UPSTREAM_HOST: Final = "upstream_host"
CONF_UPSTREAM_PORT: Final = "upstream_port"
CONF_ALLOW_CONTROL: Final = "allow_control"
CONF_KEEP_OFFLINE: Final = "keep_offline_entities"
# Optional (not in the original code): the name the upstream's certificate is checked against when it
# is not the upstream host, for a variant chained to the original on 127.0.0.1 (empty = the host).
CONF_UPSTREAM_TLS_NAME: Final = "upstream_tls_name"
# Not 8883: the Mosquitto add-on binds that port on the HA host (invariant 2).
DEFAULT_LISTEN_PORT: Final = 8000
DEFAULT_UPSTREAM_HOST: Final = variant.DEFAULT_UPSTREAM_HOST
DEFAULT_UPSTREAM_PORT: Final = variant.DEFAULT_UPSTREAM_PORT
DEFAULT_UPSTREAM_TLS_NAME: Final = variant.DEFAULT_UPSTREAM_TLS_NAME

# ── Settings step ─────────────────────────
CONF_AI_LEARN: Final = "ai_learn"
DEFAULT_AI_LEARN: Final = False
CONF_AI_STORE: Final = "ai_store"
DEFAULT_AI_STORE: Final = False
CONF_AI_RETENTION_DAYS: Final = "ai_retention_days"
DEFAULT_AI_RETENTION_DAYS: Final = 0
CONF_BLOCK_CLOUD: Final = "block_cloud"
CONF_PRESERVE_ON_REMOVE: Final = "preserve_on_remove"
CONF_DIAG_PER_BOOT: Final = "diagnostic_log_per_boot"
CONF_DIAG_PATH: Final = "diagnostic_log_path"
DEFAULT_DIAG_PATH: Final = variant.DIAG_PATH   # relative to /config
CONF_DIAG_DAYS: Final = "diagnostic_log_days"
DEFAULT_DIAG_DAYS: Final = 7
CONF_OFFLINE_TIMEOUT: Final = "offline_timeout"
CONF_BLUETOOTH: Final = "bluetooth_backup"      # connect over Bluetooth while Wi-Fi is down
CONF_BLUETOOTH_ONLY: Final = "bluetooth_only"  # MACs that are used without Wi-Fi
DEFAULT_OFFLINE_TIMEOUT: Final = 30

# ── Runtime maps kept in entry.options ─────────────────────
CONF_DEVICE_SLOTS: Final = "device_slots"
CONF_SOIL_SLOTS: Final = "soil_slots"
CONF_SOIL_TYPES: Final = "soil_types"
CONF_COMPONENTS: Final = "components"
CONF_CARD_OPTIONS: Final = "card_options"
CONF_STRIP_SENSORS: Final = "strip_sensors"
CONF_SMART_CONTROL: Final = "smart_control"
CONF_OUTLET_ENV: Final = "outlet_env"
# ── Spider Farmer cloud account (Half 1: REST login + outlet-name pull) ──────
# Kept in entry.options. MQTT creds are stored for a future cloud transport
# (Half 2, backlogged) but are not used yet.
CONF_CLOUD_TOKEN: Final = "cloud_token"  # noqa: S105  # option-key name, not a secret
CONF_CLOUD_USER_ID: Final = "cloud_user_id"
CONF_CLOUD_MQTT_USER: Final = "cloud_mqtt_username"
CONF_CLOUD_MQTT_PWD: Final = "cloud_mqtt_password"  # noqa: S105  # option-key name, not a secret
CONF_CLOUD_NICK: Final = "cloud_nick_name"
CONF_CLOUD_EMAIL: Final = "cloud_email"
CONF_CLOUD_DEVICES: Final = "cloud_devices"
CONF_CLOUD_OUTLET_NAMES: Final = "cloud_outlet_names"
CONF_AI_ZONES: Final = "ai_zones"
# Per-panel adaptive-climate opt-in (this build addition, contract:config:ai_panels). An allow-list of
# controller slots the AI captures and learns. EMPTY/UNSET = every qualifying controller, exactly
# the original code (so an install that never set it is unchanged). A non-empty list restricts capture
# and learning to those slots (a zone is named by its sensor_panel slot). Only meaningful while
# CONF_AI_LEARN is on.
CONF_AI_PANELS: Final = "ai_panels"
CONF_TIMELAPSE_INSTANCES: Final = "timelapse_instances"
# Card options the adaptive-climate feature reads, "ai_<name>" with "dev_ai_<name>" fallback
# (original card_opt).
AI_CARD_OPTION_PREFIXES: Final = ("ai_", "dev_ai_")
AI_CARD_OPTIONS: Final = ("learn_level", "outlet_roles", "ambient_temp", "ambient_humidity")
AI_EXTERNAL_ROLES: Final = ("heater", "humidifier", "dehumidifier", "cooler", "fan", "light", "other")

# One-time migration flags.
FLAG_NAMING_SCHEME: Final = "naming_scheme_dp_ac"
FLAG_SOIL_CAL_SLOTS: Final = "soil_cal_slot_reconcile_v1"

# Legacy keys that are read once and migrated or left alone.
CONF_DIAG_LOG: Final = "diagnostic_log"
CONF_ENV_ENTITIES: Final = "environment_entities"          # never read; left in stored options
CONF_INSTALL_CARD: Final = "install_lovelace_card"         # never read; left in stored options
LEGACY_DIAG_PATHS: Final = ("sf_bridge/diagnostic.log", "custom_components/sf/logs/diagnostic.log")
CONF_TIMELAPSE_CAMERA: Final = "timelapse_camera"
CONF_TIMELAPSE_DIR: Final = "timelapse_dir"
CONF_TIMELAPSE_INTERVAL: Final = "timelapse_interval"
CONF_TIMELAPSE_RETENTION: Final = "timelapse_retention"
CONF_TIMELAPSE_ENABLED: Final = "timelapse_enabled"
CONF_TIMELAPSE_OVERLAY: Final = "timelapse_overlay"
CONF_TIMELAPSE_OVERLAY_BURN: Final = "timelapse_overlay_burn"
CONF_TIMELAPSE_OVERLAY_PANEL: Final = "timelapse_overlay_panel"
CONF_TIMELAPSE_OVERLAY_FIELDS: Final = "timelapse_overlay_fields"
DEFAULT_TIMELAPSE_DIR: Final = variant.TIMELAPSE_DIR
DEFAULT_TIMELAPSE_INTERVAL: Final = 300
DEFAULT_TIMELAPSE_RETENTION: Final = 7
DEFAULT_TIMELAPSE_OVERLAY_FIELDS: Final = ("temp", "humidity", "vpd", "timestamp")
DEFAULT_TIMELAPSE_OVERLAY_COLOR: Final = "#ffffff"
DEFAULT_TIMELAPSE_CAPTURE_WINDOW: Final = "all"
TIMELAPSE_CAPTURE_WINDOWS: Final = ("all", "day", "night")
TIMELAPSE_ENV_SIDECAR: Final = "_env.jsonl"
TIMELAPSE_EXPORT_EXT: Final = ".mp4"
TIMELAPSE_BLOCKED_ROOTS: Final = ("/config/www", "/www", "config/www", "www")

# Keys of one timelapse_instances entry.
TL_NAME: Final = "name"
TL_LABEL: Final = "label"
TL_CAMERA: Final = "camera"
TL_DIR: Final = "dir"
TL_INTERVAL: Final = "interval"
TL_RETENTION: Final = "retention"
TL_ENABLED: Final = "enabled"
TL_OVERLAY: Final = "overlay"
TL_OVERLAY_BURN: Final = "overlay_burn"
TL_OVERLAY_PANEL: Final = "overlay_panel"
TL_OVERLAY_FIELDS: Final = "overlay_fields"
TL_OVERLAY_COLOR: Final = "overlay_color"
TL_OVERLAY_GROUPED: Final = "overlay_grouped"
TL_OVERLAY_POS: Final = "overlay_pos"
TL_OVERLAY_ORIENT: Final = "overlay_orient"
TL_ALIGN: Final = "align"
TL_OVERLAY_LABELS: Final = "overlay_labels"
TL_OVERLAY_FONT: Final = "overlay_font"
TL_DAILY_AT: Final = "daily_at"
TL_CAPTURE_WINDOW: Final = "capture_window"

# Settings that change what setup builds; a change reloads the entry instead of being
# live-applied (original, plus listen_port).
RELOAD_KEYS: Final = (CONF_LISTEN_PORT, CONF_UPSTREAM_HOST, CONF_UPSTREAM_PORT,
                      CONF_UPSTREAM_TLS_NAME)

PLATFORMS: Final = ("binary_sensor", "button", "fan", "light", "number", "select", "sensor",
                    "switch", "text", "update")

# Startup grace before devices that have not reported show unavailable (original
#) and the soil-probe staleness window.
STARTUP_GRACE_SEC: Final = 120.0
SOIL_STALE_SEC: Final = 90.0
SOIL_SWEEP_SEC: Final = 30.0

# Events.
EVENT_ALARM: Final = variant.EVENT_ALARM
EVENT_OPLOG: Final = variant.EVENT_OPLOG

# Entity object ids start with this (sf_dp1_temperature); a variant has its own.
OBJECT_PREFIX: Final = variant.OBJECT_PREFIX

# Files under /config.
SF_DIR: Final = variant.DATA_DIR
PRESERVE_FILE: Final = "preserved_registry.json"
HOTSPOT_MAP_PATH: Final = variant.HOTSPOT_MAP_PATH
AI_STORE_FILE: Final = "ai_store.db"
TIMELAPSE_STORE_PREFIX: Final = variant.TIMELAPSE_STORE_PREFIX


def slug_timelapse_id(value: str) -> str:
    """Stable id of a time-lapse instance. Must match the card's _slugId."""
    s = (value or "").strip().lower()
    if s.startswith("camera."):
        s = s[len("camera."):]
    s = re.sub(r"[^a-z0-9]+", "_", s).strip("_")
    return s or "timelapse"
