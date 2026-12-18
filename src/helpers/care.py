"""Pet-only care fields and per-device subscriptions. Never persist location samples."""

import base64
import hashlib
import re

from botocore.exceptions import ClientError

from helpers import album
from helpers.access import reply
from helpers.profiles import PEOPLE, attribution, partition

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
        clock = body.get("startTime", "")
        person = body.get("withPerson", "")
        if clock != "":
            if not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", clock):
                raise ValueError
            data["startTime"] = clock
        if person != "":
            if person not in PEOPLE:
                raise ValueError
            data["withPerson"] = person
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
        if "splits" in body:
            splits = body["splits"]
            second, values = splits["second"], splits["meters"]
            if (
                not clock
                or type(second) is not int
                or not 0 <= second < 60
                or not isinstance(values, list)
                or len(values)
                != (int(clock[-2:]) % 5 * 60 + second + seconds + 299) // 300
                or any(v is not None and (type(v) is not int or v < 0) for v in values)
                or source == "manual"
            ):
                raise ValueError
            measured = [v for v in values if v is not None]
            if (sum(measured) if measured else None) != meters:
                raise ValueError
            data["splits"] = {"second": second, "meters": values}
    if kind == "medication":
        dosage = album.caption(body.get("dosage", ""))
        if len(dosage) > 120 or type(body["active"]) is not bool:
            raise ValueError
        data.update(dosage=dosage, active=body["active"])
    return data


def present(row):
    data = fields(
        row
        | (
            {
                "splits": {
                    "second": int(row["splits"]["second"]),
                    "meters": [
                        None if v is None else int(v) for v in row["splits"]["meters"]
                    ],
                }
            }
            if "splits" in row
            else {}
        )
        | {
            k: int(row[k])
            for k in ("repeatDays", "seconds", "meters")
            if row.get(k) is not None
        }
    )
    return dict(
        data,
        id=row["datetime"],
        version=int(row["version"]),
        deleted=row["deleted"],
        **attribution(row.get("loggedBy")),
    )


def goal_key(profile):
    return {"name": "goals#" + partition(profile), "datetime": "activity"}


def goals(table, profile):
    row = table.get_item(Key=goal_key(profile), ConsistentRead=True).get("Item", {})
    return {key: int(row.get(key, 0)) for key in ("version", "hundredths", "minutes")}


def set_goals(table, profile, body):
    try:
        token = album.identifier(body["requestId"])
        version, distance, minutes = (
            body["version"],
            body["hundredths"],
            body["minutes"],
        )
        if any(type(n) is not int for n in (version, distance, minutes)) or not (
            0 <= version < 10**12 and 0 <= distance <= 62100 and 0 <= minutes <= 1440
        ):
            raise ValueError
    except (KeyError, ValueError, AttributeError, TypeError):
        return reply(400, {"message": "Check the daily activity goals."})
    values = {"version": version + 1, "hundredths": distance, "minutes": minutes}
    item = {**goal_key(profile), **values, "mutationId": token}
    # Preserve the version even when clearing both goals, to reject stale edits.
    guard = (
        {
            "ConditionExpression": "#v=:old",
            "ExpressionAttributeValues": {":old": version},
        }
        if version
        else {"ConditionExpression": "attribute_not_exists(#v)"}
    )
    try:
        table.put_item(Item=item, ExpressionAttributeNames={"#v": "version"}, **guard)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        if (
            table.get_item(Key=goal_key(profile), ConsistentRead=True).get("Item")
            != item
        ):
            return reply(
                409,
                {"message": "Activity goals changed. Refresh to see the latest goals."},
            )
    return reply(200, {"activityGoals": values})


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
