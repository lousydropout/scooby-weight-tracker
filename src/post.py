import json
from datetime import UTC, datetime
from decimal import Decimal, DecimalException

import boto3
from boto3.dynamodb.types import DYNAMODB_CONTEXT
from botocore.exceptions import BotoCoreError, ClientError

from helpers import album, care, milestones, originals, profiles, records, walks
from helpers.access import parse_body, permitted, reply, session
from helpers.diagnostics import log_issue

dynamodb = boto3.resource("dynamodb")
SCOOBY_TABLE = dynamodb.Table("ScoobyTable")


def bad_response(status_code: int, message: str) -> dict:
    return {
        "statusCode": status_code,
        "body": json.dumps({"message": message}),
    }


def parse_weight(raw: str | None) -> Decimal | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    # Validate with the same precision and rounding rules as boto3's serializer.
    try:
        value = DYNAMODB_CONTEXT.create_decimal(raw.strip())
    except DecimalException:
        return None
    if not value.is_finite():
        return None
    # DynamoDB's service limits are narrower than the SDK's decimal context.
    if value and not -130 <= value.adjusted() <= 125:
        return None
    return value


def handler(event: dict, context) -> dict:
    route = event.get("requestContext", {}).get("routeKey")
    if (
        route == "POST /auth/session"
        or event.get("resource") == "/auth/session"
        or event.get("path") in ("/auth/session", "/prod/auth/session")
    ):
        return session(event, context)
    if not permitted(event):
        return reply(403, {"message": "Private history."})
    name = (event.get("pathParameters") or {}).get("name")
    if name == "pets":
        if not profiles.viewer(event):
            return reply(403, {"message": "Profile unavailable."})
        try:
            body = parse_body(event, limit=36000)
        except (ValueError, TypeError):
            return reply(400, {"message": "Invalid request."})
        if body.get("action") in ("editPet", "archivePet", "restorePet"):
            return profiles.change_pet(SCOOBY_TABLE, body)
        return profiles.add_pet(SCOOBY_TABLE, body)
    if name and not profiles.known(SCOOBY_TABLE, name):
        return reply(404, {"message": "Unknown tracker."})
    if event.get("body") and name:
        try:
            body = parse_body(event, limit=520000)
        except (ValueError, TypeError):
            return reply(400, {"message": "Invalid request."})
        viewer = profiles.viewer(event)
        actor = viewer if name not in profiles.PEOPLE else None
        if (name != profiles.DOG or "pair" in body) and not viewer:
            return reply(403, {"message": "Profile unavailable."})
        if (
            body.get("action") in ("uploadOriginal", "attachOriginal", "cacheMedium")
            and not viewer
        ):
            return reply(403, {"message": "Profile unavailable."})
        if body.get("action") == "uploadOriginal":
            return originals.upload(name, body)
        if body.get("action") == "cacheMedium":
            return album.cache_medium(SCOOBY_TABLE, name, body)
        if body.get("action") == "setActivityGoals":
            if not profiles.viewer(event):
                return reply(403, {"message": "Profile unavailable."})
            if name in profiles.PEOPLE:
                return reply(400, {"message": "Choose a pet."})
            return care.set_goals(SCOOBY_TABLE, name, body)
        if body.get("action") in walks.ACTIONS:
            return walks.handle(SCOOBY_TABLE, name, viewer, body)
        if body.get("action") in care.PUSH:
            if not profiles.viewer(event):
                return reply(403, {"message": "Profile unavailable."})
            return care.subscription(SCOOBY_TABLE, body, viewer)
        if body.get("action") in care.ACTIONS and name in profiles.PEOPLE:
            return reply(400, {"message": "Choose a pet."})
        if body.get("action") in milestones.ACTIONS + care.ACTIONS:
            if not profiles.viewer(event):
                return reply(403, {"message": "Profile unavailable."})
            return milestones.change(SCOOBY_TABLE, name, body, actor)
        if body.get("action") in album.ACTIONS:
            return album.change(SCOOBY_TABLE, name, body, actor)
        return records.change(SCOOBY_TABLE, body, name, viewer)
    if name and name != profiles.DOG:
        return reply(400, {"message": "Expected a JSON weigh-in."})
    query = event.get("queryStringParameters") or {}
    weight = query.get("weight") if isinstance(query, dict) else None
    value = parse_weight(weight)
    if value is None:
        log_issue(context, "invalid_weight")
        return bad_response(
            status_code=400,
            message="A valid query param 'weight' is required.",
        )

    name = (event.get("pathParameters") or {}).get("name")
    if not name:
        log_issue(context, "missing_name")
        return bad_response(400, "A name is required.")

    timestamp = datetime.now(UTC).replace(tzinfo=None).isoformat()
    try:
        SCOOBY_TABLE.put_item(
            Item={"name": name, "datetime": timestamp, "weight": value}
        )
    except (BotoCoreError, ClientError) as error:
        log_issue(context, "weight_write_failed", error)
        raise

    return {
        "statusCode": 200,
        "headers": {"content-type": "application/json"},
        "body": json.dumps({"name": name, "weight": weight, "timestamp": timestamp}),
    }
