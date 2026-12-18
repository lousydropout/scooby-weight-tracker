"""Only Cognito subjects select human identities. Pet names never become keys."""

import json
import os
import re
import unicodedata
from datetime import UTC, datetime, timedelta
from uuid import UUID

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers.access import reply

DOG = "scooby"
PEOPLE = ("vincent", "jackie", "fiona")
TRACKERS = (DOG, *PEOPLE)
REGISTRY = "registry#pets"
PET_ID = re.compile(r"pet-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


def attribution(person):
    return {"loggedBy": person} if person in PEOPLE else {}


def viewer(event):
    auth = (event.get("requestContext") or {}).get("authorizer") or {}
    claims = (auth.get("jwt") or auth).get("claims") or {}
    mapping = json.loads(os.environ.get("SCOOBY_PROFILES", "{}"))
    name = mapping.get(claims.get("sub"))
    return name if name in PEOPLE else None


def custom(profile):
    return isinstance(profile, str) and bool(PET_ID.fullmatch(profile))


def partition(profile):
    if profile == DOG:
        return DOG
    if profile in PEOPLE:
        return "person#" + profile
    if custom(profile):
        return "pet#" + profile[4:]
    raise ValueError


def key(id_):
    return {"name": REGISTRY, "datetime": id_}


def known(table, profile):
    return profile in TRACKERS or (
        custom(profile)
        and "Item" in table.get_item(Key=key(profile), ConsistentRead=True)
    )


def pets(table, details=None, current=None):
    result = {DOG: "Scooby"}
    args = {
        "KeyConditionExpression": Key("name").eq(REGISTRY),
        "ConsistentRead": True,
    }
    while True:
        page = table.query(**args)
        for row in page["Items"]:
            id_ = row["datetime"]
            if id_ != DOG and not custom(id_):
                continue
            # The original clients require pets.scooby to be the literal "Scooby".
            if id_ != DOG:
                result[id_] = row["displayName"]
            if details is not None:
                details[id_] = public_pet(row, id_ == current)
        if "LastEvaluatedKey" not in page:
            return result
        args["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def pet_name(raw):
    if not isinstance(raw, str):
        raise TypeError
    name = unicodedata.normalize("NFKC", raw)
    if any(unicodedata.category(c) in ("Cc", "Cf", "Cs") for c in name):
        raise ValueError
    name = " ".join(name.split())
    if len(name) > 32 or not any(c.isalnum() for c in name):
        raise ValueError
    return name


def add_pet(table, body):
    try:
        name = pet_name(body["name"])
        token = str(UUID(body["requestId"]))
        if body.get("action") != "addPet" or body["requestId"] != token:
            raise ValueError
    except (KeyError, ValueError, TypeError, AttributeError):
        return reply(
            400,
            {
                "message": "Enter a pet name up to 32 characters with a letter or number."
            },
        )
    conflict = reply(
        409, {"message": "That name is already in use. Choose a different pet name."}
    )
    normalized = name.casefold()
    if normalized in (*TRACKERS, "me", "add pet"):
        return conflict
    id_ = "pet-" + token
    # Both the immutable profile ID and its case-insensitive name are unique,
    # even when two family members add the same pet at the same time.
    items = [
        {**key(id_), "displayName": name},
        {**key("name#" + normalized), "petId": id_},
    ]
    writes = [
        {
            "Put": {
                "TableName": table.name,
                "Item": item,
                "ConditionExpression": "attribute_not_exists(#dt)",
                "ExpressionAttributeNames": {"#dt": "datetime"},
            }
        }
        for item in items
    ]
    try:
        table.meta.client.transact_write_items(TransactItems=writes)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        stored = table.get_item(Key=key(id_), ConsistentRead=True).get("Item")
        if not stored or stored["displayName"] != name:
            if any(
                c.get("Code") == "ConditionalCheckFailed"
                for c in exc.response.get("CancellationReasons", [])
            ):
                return conflict
            return reply(503, {"message": "Couldn’t add that pet. Please retry."})
    return reply(200, {"pet": {"id": id_, "name": name}})


def public_pet(row, include_avatar):
    info = {
        "name": row["displayName"],
        "version": int(row.get("version", 0)),
        "archived": row.get("archived", False),
        "breed": row.get("breed", ""),
        "birthday": row.get("birthday", ""),
        "adopted": row.get("adopted", ""),
    }
    if include_avatar:
        info["avatar"] = row.get("avatar", "")
    return info


def edited_fields(body, id_):
    from helpers import album

    name = pet_name(body["name"])
    if name.casefold() in (*PEOPLE, "me", "add pet") or (
        name.casefold() == DOG and id_ != DOG
    ):
        raise ValueError
    breed = body.get("breed", "")
    if (
        not isinstance(breed, str)
        or len(breed) > 80
        or any(unicodedata.category(c) in ("Cc", "Cf", "Cs") for c in breed)
    ):
        raise ValueError
    fields = {"displayName": name, "breed": breed.strip()}
    # Allow the current local day in time zones ahead of UTC.
    tomorrow = (datetime.now(UTC) + timedelta(hours=14)).date().isoformat()
    for field in ("birthday", "adopted"):
        value = body.get(field, "")
        if value != "" and album.day(value) > tomorrow:
            raise ValueError
        fields[field] = value
    if fields["adopted"] and fields["adopted"] < fields["birthday"]:
        raise ValueError
    if "avatar" in body:
        if body["avatar"] != "":
            album.jpeg(body["avatar"], 16 * 1024)
        fields["avatar"] = body["avatar"]
    return fields


def change_pet(table, body):
    conflict = reply(
        409,
        {"message": "This profile changed or the name is taken. Refresh and retry."},
    )
    try:
        id_, version = body["id"], body["version"]
        token = str(UUID(body["requestId"]))
        if (id_ != DOG and not custom(id_)) or type(version) is not int or version < 0:
            raise ValueError
        action = body["action"]
        patch = (
            edited_fields(body, id_)
            if action == "editPet"
            else {"archived": action == "archivePet"}
        )
    except (ValueError, KeyError, TypeError, AttributeError):
        return reply(400, {"message": "Check the pet name, breed, dates and picture."})

    old = table.get_item(Key=key(id_), ConsistentRead=True).get("Item")
    if not old and id_ != DOG:
        return reply(404, {"message": "Unknown pet."})
    old = old or {**key(DOG), "displayName": "Scooby"}
    if old.get("mutationId") == token:
        return reply(200, {"pet": public_pet(old, True)})
    if old.get("version", 0) != version or bool(old.get("archived")) != (
        action == "restorePet"
    ):
        return conflict
    row = {**old, **patch, "version": version + 1, "mutationId": token}
    put = {
        "TableName": table.name,
        "Item": row,
        "ExpressionAttributeNames": {"#v": "version"},
    }
    if version:
        put.update(
            ConditionExpression="#v = :v", ExpressionAttributeValues={":v": version}
        )
    else:
        put["ConditionExpression"] = "attribute_not_exists(#v)"
    writes = [{"Put": put}]
    before, after = old["displayName"].casefold(), row["displayName"].casefold()
    # Never release the built-in Scooby alias. Archived names remain reserved.
    if before != after:
        if after != DOG:
            writes.append(
                {
                    "Put": {
                        "TableName": table.name,
                        "Item": {**key("name#" + after), "petId": id_},
                        "ConditionExpression": "attribute_not_exists(petId)",
                    }
                }
            )
        if before != DOG:
            writes.append(
                {
                    "Delete": {
                        "TableName": table.name,
                        "Key": key("name#" + before),
                        "ConditionExpression": "petId = :pet",
                        "ExpressionAttributeValues": {":pet": id_},
                    }
                }
            )
    try:
        table.meta.client.transact_write_items(TransactItems=writes)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "TransactionCanceledException":
            raise
        return conflict
    return reply(200, {"pet": public_pet(row, True)})
