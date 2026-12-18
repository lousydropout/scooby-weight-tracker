"""Pet-only care fields and per-device subscriptions. Never persist location samples."""

import base64
import hashlib
import re

from helpers import album
from helpers.access import reply

KINDS = (
    "vet",
    "appointment",
    "medication",
    "vaccination",
    "symptom",
    "exercise",
    "grooming",
    "weighIn",
    "other",
)
ACTIONS = ("addCare", "editCare", "deleteCare", "restoreCare")
PUSH = ("enablePush", "disablePush", "pushStatus")
ENDPOINT = re.compile(
    r"https://(?:web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)/[A-Za-z0-9._~%:?=&/+-]{1,1900}"
)


def fields(body):
    kind = body["kind"]
    title = album.caption(body["title"])
    due = body.get("due", "")
    repeat = body.get("repeatDays", 0)
    if (
        kind not in KINDS
        or not title
        or len(title) > 80
        or type(repeat) is not int
        or not 0 <= repeat <= 3650
        or (not due and (repeat or due != ""))
    ):
        raise ValueError
    data = {
        "kind": kind,
        "title": title,
        "day": album.day(body["day"]),
        "note": album.caption(body.get("note", "")),
        "due": album.day(due) if due else "",
        "repeatDays": repeat,
    }
    if kind == "exercise":
        seconds = body["seconds"]
        meters = body.get("meters")
        source = body["distanceSource"]
        if (
            type(seconds) is not int
            or not 1 <= seconds <= 604800
            or source not in ("gps", "partial", "manual", "none")
            or (meters is None) != (source == "none")
            or (
                meters is not None
                and (type(meters) is not int or not 0 <= meters <= 1000000)
            )
        ):
            raise ValueError
        data.update(seconds=seconds, meters=meters, distanceSource=source)
    if kind == "medication":
        dosage = album.caption(body.get("dosage", ""))
        if len(dosage) > 120 or type(body["active"]) is not bool:
            raise ValueError
        data.update(dosage=dosage, active=body["active"])
    return data


def present(row):
    data = fields(
        row
        | {
            k: int(row[k])
            for k in ("repeatDays", "seconds", "meters")
            if row.get(k) is not None
        }
    )
    return dict(
        data, id=row["datetime"], version=int(row["version"]), deleted=row["deleted"]
    )


def subscription(table, body):
    endpoint = body.get("endpoint")
    if not isinstance(endpoint, str) or not ENDPOINT.fullmatch(endpoint):
        return reply(400, {"message": "Unsupported push service."})
    key = {
        "name": "push#devices",
        "datetime": hashlib.sha256(endpoint.encode()).hexdigest(),
    }
    if body["action"] == "disablePush":
        table.delete_item(Key=key)
        return reply(200, {"enabled": False})
    if body["action"] == "pushStatus":
        return reply(
            200, {"enabled": "Item" in table.get_item(Key=key, ConsistentRead=True)}
        )
    try:
        keys = {}
        for k, length in (("p256dh", 65), ("auth", 16)):
            value = body["keys"][k]
            if not isinstance(value, str) or not re.fullmatch(
                r"[a-zA-Z0-9_-]{20,90}", value
            ):
                raise ValueError
            raw = base64.urlsafe_b64decode(value + "==")
            if len(raw) != length or (k == "p256dh" and raw[0] != 4):
                raise ValueError
            keys[k] = value
    except (ValueError, TypeError, KeyError):
        return reply(400, {"message": "Invalid subscription."})
    table.put_item(Item={**key, "endpoint": endpoint, "keys": keys})
    return reply(200, {"enabled": True})
