"""Private, date-based events. Photos belong to the date, not the event."""

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from helpers import album, care
from helpers.access import reply
from helpers.profiles import attribution, partition

ACTIONS = ("addMilestone", "editMilestone", "deleteMilestone", "restoreMilestone")


def present(row):
    return {
        "id": row["datetime"],
        "version": int(row["version"]),
        **attribution(row.get("loggedBy")),
        **{k: row[k] for k in ("day", "kind", "title", "note", "deleted")},
    }


def listing(table, profile, *, health=False):
    query = {
        "KeyConditionExpression": Key("name").eq(
            ("care#" if health else "milestone#") + partition(profile)
        ),
        "ConsistentRead": True,
    }
    events = []
    while True:
        page = table.query(**query)
        events.extend(
            (care.present if health else present)(row) for row in page["Items"]
        )
        if "LastEvaluatedKey" not in page:
            return sorted(events, key=lambda event: event["day"], reverse=True)
        query["ExclusiveStartKey"] = page["LastEvaluatedKey"]


def change(table, profile, body, actor=None):
    action = body["action"]
    health = action in care.ACTIONS
    render = care.present if health else present
    new = action in ("addMilestone", "addCare")
    conflict = {
        "message": "This entry changed. Refresh and try again."
        if health
        else "This milestone changed. Refresh and try again."
    }
    try:
        token = album.identifier(body["requestId"])
        key = album.key(
            profile,
            token if new else album.identifier(body["id"]),
            "care" if health else "milestone",
        )
        version = 0 if new else body["version"]
        if type(version) is not int or (not new and version < 1):
            raise ValueError
        fields = {}
        if health and action in ("addCare", "editCare"):
            fields = care.fields(body)
        elif new or action == "editMilestone":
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
        if health:
            return reply(400, {"message": "Check the health entry and reminder dates."})
        return reply(400, {"message": "Check the milestone date, title and details."})

    previous = table.get_item(Key=key, ConsistentRead=True).get("Item")
    if previous and previous["mutationId"] == token:
        return reply(200, {"care" if health else "milestone": render(previous)})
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
            or previous["deleted"] != (action in ("restoreMilestone", "restoreCare"))
        ):
            return reply(409, conflict)
        guard = {
            "ConditionExpression": "#v=:v",
            "ExpressionAttributeNames": {"#v": "version"},
            "ExpressionAttributeValues": {":v": version},
        }
    # Old clients omit the optional exercise fields on edits.
    if not new and fields.get("kind") == previous["kind"] == "exercise":
        if (
            previous.get("route")
            and "route" not in fields
            and body.get("removeRoute") is not True
        ):
            fields["route"] = previous["route"]
        if (
            "movingSeconds" in previous
            and "movingSeconds" not in body
            and all(
                fields.get(k) == previous.get(k)
                for k in ("seconds", "meters", "distanceSource")
            )
        ):
            fields["movingSeconds"] = previous["movingSeconds"]
        for attr in ("startTime", "withPerson"):
            if attr not in body and attr in previous:
                fields[attr] = previous[attr]
        if (
            "splits" in previous
            and "splits" not in body
            and all(
                fields.get(k) == previous.get(k)
                for k in ("seconds", "meters", "distanceSource", "startTime")
            )
        ):
            fields["splits"] = previous["splits"]
    row = {
        **(key if fields else previous),
        **attribution(actor if new else previous.get("loggedBy")),
        **fields,
        "mutationId": token,
        "version": version + 1,
        "deleted": action in ("deleteMilestone", "deleteCare"),
    }
    try:
        table.put_item(Item=row, **guard)
    except ClientError as error:
        if error.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        return reply(409, conflict)
    return reply(200, {"care" if health else "milestone": render(row)})
