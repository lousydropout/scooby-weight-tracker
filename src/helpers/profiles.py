"""Only Cognito subjects select human identities. Pet names never become keys."""

import json
import os
import re
import unicodedata
from uuid import UUID

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers.access import reply

DOG = "scooby"
PEOPLE = ("vincent", "jackie", "fiona")
TRACKERS = (DOG, *PEOPLE)
REGISTRY = "registry#pets"
PET_ID = re.compile(r"pet-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")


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


def pets(table):
    result = {DOG: "Scooby"}
    args = {
        "KeyConditionExpression": Key("name").eq(REGISTRY)
        & Key("datetime").begins_with("pet-"),
        "ConsistentRead": True,
    }
    while True:
        page = table.query(**args)
        for row in page["Items"]:
            result[row["datetime"]] = row["displayName"]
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
