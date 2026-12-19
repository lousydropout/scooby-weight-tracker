"""Private, short-lived status per walker. Coordinates never enter presence or push."""

import json
import os
import time

import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import BotoCoreError, ClientError

from helpers import album, profiles
from helpers.access import reply
from helpers.diagnostics import log_issue

ACTIONS = ("walkState", "exerciseRoute")
LIFETIME = 105


def trail(value):
    if not isinstance(value, list) or len(value) > 500:
        raise ValueError
    count = 0
    for path in value:
        if not isinstance(path, list) or len(path) < 2:
            raise ValueError
        count += len(path)
        if count > 1000:
            raise ValueError
        for point in path:
            if (
                not isinstance(point, list)
                or len(point) != 2
                or any(type(v) is not int for v in point)
                or abs(point[0]) > 9000000
                or abs(point[1]) > 18000000
            ):
                raise ValueError
    return value


def notify(profile, walker, token, phase, now):
    target = os.environ.get("WALK_DELIVERY")
    if not target:
        return
    try:
        boto3.client("lambda").invoke(
            FunctionName=target,
            InvocationType="Event",
            Payload=json.dumps(
                dict(
                    action="walk",
                    profile=profile,
                    walker=walker,
                    token=token,
                    phase=phase,
                    issued=now,
                )
            ).encode(),
        )
    except (ClientError, BotoCoreError) as error:
        log_issue(None, "walk_notification_failed", error)


def status(table, group, now):
    rows = table.query(
        KeyConditionExpression=Key("name").eq(group), ConsistentRead=True
    )["Items"]
    return reply(
        200,
        {
            "active": [
                {
                    "person": r["datetime"],
                    "started": int(r["started"]),
                    "paused": r["paused"],
                    "remaining": int(r["expires"] - now),
                }
                for r in rows
                if r["expires"] > now and r["datetime"] in profiles.PEOPLE
            ]
        },
    )


def handle(table, profile, viewer, body):
    if viewer not in profiles.PEOPLE:
        return reply(403, {"message": "Profile unavailable."})
    if profile in profiles.PEOPLE:
        return reply(400, {"message": "Choose a pet."})
    now = int(time.time())
    group = "live#" + profiles.partition(profile)
    try:
        if body["action"] == "exerciseRoute":
            key = album.key(profile, album.identifier(body["id"]), "care")
            row = table.get_item(Key=key, ConsistentRead=True).get("Item")
            if (
                not row
                or row["deleted"]
                or not row.get("route")
                or row["version"] != body.get("version")
            ):
                return reply(
                    404, {"message": "Route unavailable. Refresh the journal."}
                )
            return reply(
                200,
                {
                    "route": [
                        [[int(a), int(b)] for a, b in path] for path in row["route"]
                    ]
                },
            )
        if body["action"] == "walkStatus":
            return status(table, group, now)
        phase = body["phase"]
        token = album.identifier(body["session"])
        if phase not in ("start", "moving", "paused", "stop", "cancel"):
            raise ValueError
    except (ValueError, KeyError, AttributeError, TypeError):
        return reply(400, {"message": "Invalid walk request."})
    key = {"name": group, "datetime": viewer}
    prior = table.get_item(Key=key, ConsistentRead=True).get("Item")
    same = prior and prior["session"] == token
    # A reconnect may retry the start after a lost heartbeat. Refresh the
    # original session without notifying again, but never reopen a stopped one.
    if phase == "start" and same:
        if not prior["expires"] or prior["expires"] > now:
            return reply(200, {"shared": prior["expires"] > now})
        phase = "paused" if prior["paused"] else "moving"
    if phase == "start":
        if prior and prior["expires"] > now:
            return reply(409, {"message": "This walker already has a live session."})
        started = now
    else:
        if not same or prior["expires"] == 0:
            return reply(200, {"shared": False})
        started = prior["started"]
    done = phase in ("stop", "cancel")
    revision = int(prior["revision"]) if prior else 0
    guard = (
        {
            "ConditionExpression": "#rev = :old",
            "ExpressionAttributeValues": {":old": revision},
        }
        if prior
        else {"ConditionExpression": "attribute_not_exists(#rev)"}
    )
    try:
        table.put_item(
            ExpressionAttributeNames={"#rev": "revision"},
            Item={
                **key,
                "session": token,
                "revision": revision + 1,
                "started": started,
                "expires": 0 if done else now + LIFETIME,
                "paused": phase == "paused",
            },
            **guard,
        )
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return reply(409, {"message": "Live walk changed. Refresh and try again."})
    if phase == "start" or (phase == "stop" and prior["expires"] > now):
        notify(profile, viewer, token, phase, now)
    return reply(200, {"shared": not done})
