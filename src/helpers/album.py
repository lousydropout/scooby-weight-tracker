"""Date-based photos. Query only the metadata for a profile, fetch bytes on demand."""

import base64
import re
from datetime import UTC, date, datetime
from uuid import UUID

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers import originals
from helpers.access import reply
from helpers.profiles import attribution, partition

ACTIONS = (
    "addPhoto",
    "editPhoto",
    "deletePhoto",
    "restorePhoto",
    "favoritePhoto",
    "attachOriginal",
)


def identifier(value):
    result = str(UUID(value))
    if value != result:
        raise ValueError
    return result


def key(profile, id_, kind="album"):
    return {"name": kind + "#" + partition(profile), "datetime": id_}


def day(value):
    if (
        not isinstance(value, str)
        or not re.fullmatch(r"\d{4}-\d\d-\d\d", value)
        or date.fromisoformat(value).year < 1900
    ):
        raise ValueError
    return value


def caption(value):
    if not isinstance(value, str) or len(value) > 500:
        raise ValueError
    return value.strip()


def jpeg(text, limit):
    if not isinstance(text, str) or len(text) > limit * 4 // 3 + 4:
        raise ValueError
    raw = base64.b64decode(text, validate=True)
    if (
        len(raw) > limit
        or not raw.startswith(b"\xff\xd8\xff")
        or not raw.endswith(b"\xff\xd9")
    ):
        raise ValueError
    return raw


def pixels(profile, id_, body):
    return {
        **key(profile, id_, "image"),
        "jpeg": jpeg(body["jpeg"], 240 * 1024),
        **({"medium": jpeg(body["medium"], 90 * 1024)} if "medium" in body else {}),
        "thumb": jpeg(body["thumb"], 16 * 1024),
    }


def details(body):
    original = body.get("captured", "")
    if original:
        if not isinstance(original, str) or not re.fullmatch(
            r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:[+-]\d\d:\d\d|Z)?", original
        ):
            raise ValueError
        datetime.fromisoformat(original)
    return {
        "day": day(body["day"]),
        "caption": caption(body.get("caption", "")),
        "captured": original or "",
    }


def create(profile, id_, body, actor=None):
    id_ = identifier(id_)
    row = {
        **key(profile, id_),
        **attribution(actor),
        **details(body),
        **(
            {"original": originals.verified(profile, body["original"])}
            if "original" in body
            else {}
        ),
        "created": datetime.now(UTC).isoformat(),
        "version": 1,
        "mutationId": id_,
        "placement": id_,
    }
    return [
        {
            "Put": {
                "Item": item,
                "ConditionExpression": "attribute_not_exists(#d)",
                "ExpressionAttributeNames": {"#d": "datetime"},
            }
        }
        for item in [row, pixels(profile, id_, body)]
    ]


def present(row, favorite=False):
    return {
        "id": row["datetime"],
        "day": row["day"],
        "caption": row["caption"],
        "captured": row["captured"],
        "created": row["created"],
        "version": int(row["version"]),
        "deleted": "removedAt" in row,
        "favorite": favorite,
        **(
            {"original": {**row["original"], "size": int(row["original"]["size"])}}
            if "original" in row
            else {}
        ),
        **attribution(row.get("loggedBy")),
    }


def listing(table, profile):
    kwargs = {
        "KeyConditionExpression": Key("name").eq(key(profile, "")["name"]),
        "ConsistentRead": True,
    }
    rows = []
    favorites = {}
    while True:
        page = table.query(**kwargs)
        for row in page["Items"]:
            if row["datetime"].startswith("favorite#"):
                favorites[row["day"]] = row["placement"]
            else:
                rows.append(row)
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    return [
        present(
            row,
            "removedAt" not in row and favorites.get(row["day"]) == row["placement"],
        )
        for row in rows
    ]


def cache_medium(table, profile, body):
    # Never attach a late browser-generated preview to a replacement photo.
    try:
        id_ = identifier(body["id"])
        if type(body["version"]) is not int:
            raise ValueError
        table.meta.client.transact_write_items(
            TransactItems=[
                {
                    "ConditionCheck": {
                        "TableName": table.name,
                        "Key": key(profile, id_),
                        "ConditionExpression": "#v=:v AND attribute_not_exists(removedAt)",
                        "ExpressionAttributeNames": {"#v": "version"},
                        "ExpressionAttributeValues": {":v": body["version"]},
                    }
                },
                {
                    "Update": {
                        "TableName": table.name,
                        "Key": key(profile, id_, "image"),
                        "ConditionExpression": "attribute_exists(jpeg) AND attribute_not_exists(#m)",
                        "UpdateExpression": "SET #m=:m",
                        "ExpressionAttributeNames": {"#m": "medium"},
                        "ExpressionAttributeValues": {
                            ":m": jpeg(body["medium"], 90 * 1024)
                        },
                    }
                },
            ]
        )
        return reply(200, {"saved": True})
    except (ValueError, TypeError, AttributeError, KeyError, ClientError):
        return reply(409, {"message": "Preview not saved."})


def image(table, profile, id_, thumbnail, medium=False):
    try:
        identifier(id_)
    except (ValueError, AttributeError, TypeError):
        return reply(400, {"message": "Invalid photo ID."})
    field = "thumb" if thumbnail else "medium" if medium else "jpeg"

    def read(column):
        return (
            table.get_item(
                Key=key(profile, id_, "image"),
                ConsistentRead=True,
                ProjectionExpression="#bytes",
                ExpressionAttributeNames={"#bytes": column},
            )
            .get("Item", {})
            .get(column)
        )

    data = read(field)
    result = {}
    if field == "medium" and not data:
        data = read("jpeg")
        result["needsMedium"] = True
    if not data:
        return reply(404, {"message": "Photo unavailable."})
    return reply(
        200, {**result, "photo": base64.b64encode(bytes(data)).decode("ascii")}
    )


def change(table, profile, body, actor=None):
    conflict = reply(
        409, {"message": "That photo changed. Refresh the gallery and try again."}
    )
    try:
        action = body["action"]
        token = identifier(body["requestId"])
        if action == "addPhoto":
            id_ = token
            writes = create(profile, id_, body, actor)
            row = writes[0]["Put"]["Item"]
        else:
            id_ = identifier(body["id"])
            version = body["version"]
            if type(version) != int or version < 1:
                raise ValueError
            row = table.get_item(Key=key(profile, id_), ConsistentRead=True).get("Item")
            if not row:
                return conflict
            if row["mutationId"] == token:
                return reply(200, {"image": present(row)})
            if int(row["version"]) != version or ("removedAt" in row) != (
                action == "restorePhoto"
            ):
                return conflict
            writes = []
            if action == "attachOriginal":
                if "original" in row:
                    return conflict
                row["original"] = originals.verified(profile, body["original"])
            elif action == "editPhoto":
                new_day = day(body["day"])
                row["caption"] = caption(body["caption"])
                if row["day"] != new_day:
                    row.update(day=new_day, placement=token)
                if "jpeg" in body:
                    row.update(details(body))
                    row.pop("original", None)
                    if "original" in body:
                        row["original"] = originals.verified(profile, body["original"])
                    writes.append({"Put": {"Item": pixels(profile, id_, body)}})
            elif action == "deletePhoto":
                row.update(removedAt=datetime.now(UTC).isoformat(), placement=token)
            elif action == "restorePhoto":
                del row["removedAt"]
                row["placement"] = token
            elif action == "favoritePhoto":
                # A single pointer per day ensures concurrent selections cannot
                # create two favorites. Moving/removing a photo retires its token.
                marker = key(profile, "favorite#" + row["day"])
                if body["favorite"] is True:
                    writes.append(
                        {
                            "Put": {
                                "Item": {
                                    **marker,
                                    "day": row["day"],
                                    "placement": row["placement"],
                                }
                            }
                        }
                    )
                elif body["favorite"] is False:
                    writes.append(
                        {
                            "Delete": {
                                "Key": marker,
                                "ConditionExpression": "#p=:p",
                                "ExpressionAttributeNames": {"#p": "placement"},
                                "ExpressionAttributeValues": {":p": row["placement"]},
                            }
                        }
                    )
                else:
                    raise ValueError
            else:
                raise ValueError
            row.update(version=version + 1, mutationId=token)
            writes.append(
                {
                    "Put": {
                        "Item": row,
                        "ConditionExpression": "#v=:v",
                        "ExpressionAttributeNames": {"#v": "version"},
                        "ExpressionAttributeValues": {":v": version},
                    }
                }
            )
        for write in writes:
            next(iter(write.values()))["TableName"] = table.name
        table.meta.client.transact_write_items(TransactItems=writes)
    except (KeyError, ValueError, TypeError, AttributeError, OverflowError):
        return reply(400, {"message": "Check the photo, date and caption."})
    except ClientError as e:
        if e.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        stored = table.get_item(Key=key(profile, id_), ConsistentRead=True).get("Item")
        if not stored or stored["mutationId"] != token:
            if any(
                r.get("Code") == "ConditionalCheckFailed"
                for r in e.response.get("CancellationReasons", [])
            ):
                return conflict
            return reply(503, {"message": "Could not save. Please retry."})
        row = stored
    return reply(200, {"image": present(row)})
