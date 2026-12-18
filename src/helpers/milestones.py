"""Private, date-based events. Photos belong to the date, not the event."""

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers import album
from helpers.access import reply
from helpers.profiles import partition

ACTIONS = ("addMilestone", "editMilestone", "deleteMilestone", "restoreMilestone")


def present(row):
    return {
        "id": row["datetime"],
        "version": int(row["version"]),
        **{k: row[k] for k in ("day", "kind", "title", "note", "deleted")},
    }


def listing(table, profile):
    query = {
        "KeyConditionExpression": Key("name").eq("milestone#" + partition(profile)),
        "ConsistentRead": True,
    }
    events = []
    while True:
        page = table.query(**query)
        events.extend(present(row) for row in page["Items"])
        if "LastEvaluatedKey" not in page:
            return sorted(events, key=lambda event: event["day"], reverse=True)
        query["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def change(table, profile, body):
    action = body["action"]
    new = action == "addMilestone"
    conflict = {"message": "This milestone changed. Refresh and try again."}
    try:
        token = album.identifier(body["requestId"])
        key = album.key(
            profile, token if new else album.identifier(body["id"]), "milestone"
        )
        version = 0 if new else body["version"]
        if type(version) is not int or (not new and version < 1):
            raise ValueError
        fields = {}
        if new or action == "editMilestone":
            title = album.caption(body["title"])
            kind = body["kind"]
            if (
                not title
                or len(title) > 80
                or kind not in ("birthday", "adoption", "vet", "grooming", "other")
            ):
                raise ValueError
            fields = {
                "day": album.day(body["day"]),
                "title": title,
                "kind": kind,
                "note": album.caption(body.get("note", "")),
            }
    except (KeyError, ValueError, TypeError, AttributeError):
        return reply(400, {"message": "Check the milestone date, title and details."})

    previous = table.get_item(Key=key, ConsistentRead=True).get("Item")
    if previous and previous["mutationId"] == token:
        return reply(200, {"milestone": present(previous)})
    if new:
        if previous:
            return reply(409, conflict)
        guard = {
            "ConditionExpression": "attribute_not_exists(#d)",
            "ExpressionAttributeNames": {"#d": "datetime"},
        }
    else:
        if (
            not previous
            or previous["version"] != version
            or previous["deleted"] != (action == "restoreMilestone")
        ):
            return reply(409, conflict)
        guard = {
            "ConditionExpression": "#v=:v",
            "ExpressionAttributeNames": {"#v": "version"},
            "ExpressionAttributeValues": {":v": version},
        }
    row = {
        **(previous or key),
        **fields,
        "mutationId": token,
        "version": version + 1,
        "deleted": action == "deleteMilestone",
    }
    try:
        table.put_item(Item=row, **guard)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return reply(409, conflict)
    return reply(200, {"milestone": present(row)})
