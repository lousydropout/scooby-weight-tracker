"""Original datetime keys never change. A corrected reading has a separate measuredAt."""

import base64
import re
from datetime import UTC, datetime
from decimal import Decimal, DecimalException
from uuid import UUID

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers import album, care, milestones, profiles
from helpers.access import reply
from helpers.profiles import DOG, PEOPLE, TRACKERS, partition

ID = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}")


def present(row):
    return {
        "id": row["datetime"],
        "weight": str(row["weight"]),
        "at": row.get("measuredAt", row["datetime"]) + "Z",
        "version": int(row.get("version", 0)),
        "deleted": bool(row.get("removedAt")),
        "note": row.get("note", ""),
        "hasPhoto": bool(row.get("hasPhoto")),
        **profiles.attribution(row.get("loggedBy")),
    }


def history(table, profile=DOG, viewer=None, pets=None, details=None):
    kwargs = {
        "KeyConditionExpression": Key("name").eq(partition(profile)),
        "ConsistentRead": True,
    }
    rows = []
    while True:
        page = table.query(**kwargs)
        rows.extend(present(i) for i in page["Items"])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    rows.sort(key=lambda i: i["at"], reverse=True)
    return reply(
        200,
        {
            "records": rows,
            "profile": profile,
            "images": album.listing(table, profile),
            "viewer": viewer,
            "profiles": [*pets, *PEOPLE] if pets else TRACKERS if viewer else [DOG],
            **(
                {
                    "petDetails": details,
                    "milestones": milestones.listing(table, profile),
                    **(
                        {
                            "care": milestones.listing(table, profile, health=True),
                            "activityGoals": care.goals(table, profile),
                        }
                        if profile not in PEOPLE
                        else {}
                    ),
                }
                if details is not None
                else {}
            ),
            **({"pets": pets} if pets else {}),
        },
    )


def weight(raw):
    if not isinstance(raw, str) or not re.fullmatch(
        r"(?:[0-9]{1,3}(?:\.[0-9]{1,3})?|\.[0-9]{1,3})", raw
    ):
        raise ValueError
    value = Decimal(raw)
    if value <= 0:
        raise ValueError
    return value


def fields(body, *, editing=False):
    result = {}
    if not editing or "weight" in body:
        result["weight"] = weight(body["weight"])
    date = body["at"]
    if not isinstance(date, str) or not date.endswith("Z"):
        raise ValueError
    measured = datetime.fromisoformat(date[:-1])
    if (
        measured.tzinfo
        or measured.year < 1900
        or measured > datetime.now(UTC).replace(tzinfo=None)
    ):
        raise ValueError
    note = body.get("note", "")
    if not isinstance(note, str) or len(note) > 500:
        raise ValueError
    result["measuredAt"] = measured.isoformat(timespec="microseconds")
    result["note"] = note.strip()
    return result


def photo_key(key):
    return {"name": "photo#" + key["name"], "datetime": key["datetime"]}


def photo(table, profile, record_id):
    if not isinstance(record_id, str) or not ID.fullmatch(record_id):
        return reply(400, {"message": "Invalid photo ID."})
    key = {"name": partition(profile), "datetime": record_id}
    item = table.get_item(Key=photo_key(key), ConsistentRead=True).get("Item")
    if not item:
        return reply(404, {"message": "Photo unavailable."})
    return reply(200, {"photo": base64.b64encode(bytes(item["jpeg"])).decode("ascii")})


def attachment(key, encoded, row):
    if encoded is None:
        row.pop("hasPhoto", None)
        return {"Delete": {"Key": photo_key(key)}}
    if not isinstance(encoded, str) or len(encoded) > 327680:
        raise ValueError
    data = base64.b64decode(encoded, validate=True)
    if not data.startswith(b"\xff\xd8\xff") or not data.endswith(b"\xff\xd9"):
        raise ValueError
    row["hasPhoto"] = True
    return {"Put": {"Item": {**photo_key(key), "jpeg": data}}}


def new_row(name, values, request_id, actor=None):
    return {
        "name": partition(name),
        **profiles.attribution(actor if name not in PEOPLE else None),
        "datetime": values["measuredAt"],
        **values,
        "version": 1,
        "mutationId": request_id,
    }


def create(row):
    return {
        "Put": {
            "Item": row,
            "ConditionExpression": "attribute_not_exists(#dt)",
            "ExpressionAttributeNames": {"#dt": "datetime"},
        }
    }


def paired(table, body, profile):
    pair = body["pair"]
    person = pair["person"]
    # Older installed clients pair a human with Scooby implicitly.
    pet = pair.get("pet", DOG if profile in PEOPLE else profile)
    if person not in PEOPLE or pet in PEOPLE or profile not in (pet, person):
        raise ValueError
    if not profiles.known(table, pet):
        raise ValueError
    human = weight(pair["human"])
    result = weight(pair["combined"]) - human
    if result <= 0 or weight(body["weight"]) != (result if profile == pet else human):
        raise ValueError
    return (person, human) if profile == pet else (pet, result)


def success(row):
    return reply(200, {"record": present(row)})


def conflict(row, request_id):
    if row and row.get("mutationId") == request_id:
        return success(row)
    return reply(
        409,
        {
            "message": "A reading changed or that time is already in use. Refresh and check the history."
        },
    )


def change(table, body, profile=DOG, actor=None):
    try:
        action = body["action"]
        request_id = str(UUID(body["requestId"]))
        if ("pair" in body and action != "add") or (
            "photo" in body and action not in ("add", "edit")
        ):
            raise ValueError
        if action == "add":
            values = fields(body)
            row = new_row(profile, values, request_id, actor)
            key = {"name": row["name"], "datetime": row["datetime"]}
            writes = [create(row)]
            if "pair" in body:
                other, value = paired(table, body, profile)
                writes.append(
                    create(
                        new_row(
                            other,
                            {"weight": value, "measuredAt": values["measuredAt"]},
                            request_id,
                            actor,
                        )
                    )
                )
        elif action in ("edit", "delete", "restore"):
            record_id, version = body["id"], body["version"]
            if (
                not ID.fullmatch(record_id)
                or type(version) != int
                or not 0 <= version < 2**31
            ):
                raise ValueError
            key = {"name": partition(profile), "datetime": record_id}
            row = table.get_item(Key=key, ConsistentRead=True).get("Item")
            if (
                not row
                or int(row.get("version", 0)) != version
                or ("removedAt" in row) != (action == "restore")
            ):
                return conflict(row, request_id)
            if action == "edit":
                row.update(fields(body, editing=True))
            elif action == "delete":
                row["removedAt"] = datetime.now(UTC).isoformat()
            else:
                del row["removedAt"]
            row.update(version=version + 1, mutationId=request_id)
            condition = "attribute_exists(#dt) AND " + (
                "#v=:current" if version else "attribute_not_exists(#v)"
            )
            put = {
                "Item": row,
                "ConditionExpression": condition,
                "ExpressionAttributeNames": {"#dt": "datetime", "#v": "version"},
            }
            if version:
                put["ExpressionAttributeValues"] = {":current": version}
            writes = [{"Put": put}]
        else:
            raise ValueError

        if "galleryPhoto" in body:
            if action not in ("add", "edit") or "photo" in body:
                raise ValueError
            writes.extend(
                album.create(
                    profile,
                    request_id,
                    body["galleryPhoto"],
                    actor if profile not in PEOPLE else None,
                )
            )
        if "photo" in body:
            writes.append(attachment(key, body["photo"], row))
        # The photo lives separately so history never reads image bytes.
        # Either all the selected records and the attachment commit or none do.
        if len(writes) == 1:
            table.put_item(**writes[0]["Put"])
        else:
            for operation in writes:
                next(iter(operation.values()))["TableName"] = table.name
            table.meta.client.transact_write_items(TransactItems=writes)
    except (ValueError, KeyError, TypeError, AttributeError, DecimalException):
        return reply(
            400,
            {"message": "Check the selected profile, positive weight, date and photo."},
        )
    except ClientError as exc:
        code = exc.response["Error"]["Code"]
        if code == "TransactionCanceledException":
            if not any(
                x.get("Code") == "ConditionalCheckFailed"
                for x in exc.response.get("CancellationReasons", [])
            ):
                return reply(
                    503, {"message": "Could not save both changes. Please retry."}
                )
        elif code != "ConditionalCheckFailedException":
            raise
        existing = table.get_item(Key=key, ConsistentRead=True).get("Item")
        return conflict(existing, request_id)
    return success(row)
