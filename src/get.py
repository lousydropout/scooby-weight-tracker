import json
from datetime import UTC, datetime, timedelta

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from helpers import album, dynamodb, originals, profiles, records, walks
from helpers.access import permitted, reply
from helpers.diagnostics import log_issue

client = boto3.client("dynamodb")
TABLE_NAME = "ScoobyTable"


def get_items(name: str, params: dict) -> list[dict]:
    comparison = ">=" if params["inclusive"] else ">"
    statement = f"""
    SELECT datetime, weight, measuredAt, removedAt
    FROM {TABLE_NAME}
    WHERE "name" = ? AND datetime {comparison} ? AND datetime <= ?;
    """

    response = client.execute_statement(
        Statement=statement,
        Parameters=[{"S": name}, {"S": params["from"]}, {"S": params["to"]}],
    )
    return [dynamodb.from_(x) for x in response["Items"] if "removedAt" not in x]


def get_query_params(event: dict) -> dict[str, str | int | bool]:
    # default params
    result = {
        "from": "2023-06-01T00:00:00",
        "to": datetime.now(UTC).replace(tzinfo=None).isoformat(),
        "limit": 1000,
        "inclusive": True,
        "timezone_offset": 0,
    }

    # update params
    params = event.get("queryStringParameters") or {}
    for k, v in params.items():
        if k.lower() in {"from", "to"}:
            result[k.lower()] = v
        elif k.lower() == "limit":
            result["limit"] = int(v)
        elif k.lower() == "inclusive":
            result["inclusive"] = v.lower() != "false"
        elif k.lower() == "timezone_offset":
            result["timezone_offset"] = int(v)

    return result


def shift_dt(time: str, shift: int) -> str:
    x = datetime.fromisoformat(time)
    y = x - timedelta(hours=shift)
    return y.isoformat()


def handler(event: dict, context) -> dict:
    if not permitted(event):
        return reply(403, {"message": "Private history."})
    name = (event.get("pathParameters") or {}).get("name")
    viewer = profiles.viewer(event)
    if name == "me":
        name = viewer
    if (name not in profiles.TRACKERS and not profiles.custom(name)) or (
        not viewer and name != profiles.DOG
    ):
        return reply(404, {"message": "Unknown tracker."})
    query = event.get("queryStringParameters") or {}
    if query.get("format") in (
        "history",
        "walk-status",
        "photo",
        "gallery-photo",
        "gallery",
        "original",
    ):
        table = boto3.resource("dynamodb").Table(TABLE_NAME)
        if query["format"] == "history":
            # Older clients treat every non-Scooby option as a person.
            roster = details = None
            if viewer and (query.get("pets") == "1" or profiles.custom(name)):
                if query.get("details") == "1":
                    details = {}
                roster = profiles.pets(table, details, name)
            if profiles.custom(name) and name not in roster:
                return reply(404, {"message": "Unknown tracker."})
            return records.history(table, name, viewer, roster, details)
        if not profiles.known(table, name):
            return reply(404, {"message": "Unknown tracker."})
        if query["format"] == "walk-status":
            return walks.handle(table, name, viewer, {"action": "walkStatus"})
        if query["format"] == "gallery":
            return reply(200, {"images": album.listing(table, name)})
        if query["format"] == "original":
            if not viewer:
                return reply(403, {"message": "Profile unavailable."})
            try:
                key = album.key(name, album.identifier(query.get("id")))
            except (ValueError, AttributeError, TypeError):
                return reply(400, {"message": "Invalid photo ID."})
            return originals.download(
                name,
                table.get_item(Key=key, ConsistentRead=True).get("Item"),
                query.get("version"),
            )
        if query["format"] == "gallery-photo":
            return album.image(
                table,
                name,
                query.get("id"),
                query.get("small") == "1",
                query.get("medium") == "1",
            )
        if query["format"] == "photo":
            return records.photo(table, name, query.get("id"))
    if name != profiles.DOG:
        return reply(400, {"message": "Request history format."})
    try:
        params = get_query_params(event)
    except (TypeError, ValueError):
        log_issue(context, "invalid_query_parameters")
        return {
            "statusCode": 400,
            "body": json.dumps({"message": "Invalid limit or timezone_offset."}),
        }
    timezone_offset = params["timezone_offset"]
    try:
        results = get_items(name, params)
    except (BotoCoreError, ClientError) as error:
        log_issue(context, "weight_read_failed", error)
        raise

    return {
        "statusCode": 200,
        "headers": {
            "content-type": "application/json",
            "Cache-Control": "private, no-store",
        },
        "body": json.dumps(
            {
                "results": [
                    (
                        shift_dt(x.get("measuredAt", x["datetime"]), timezone_offset),
                        x["weight"],
                    )
                    for x in results
                ]
            },
            default=str,
        ),
    }
