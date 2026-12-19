import json
import os
import unittest
from unittest.mock import patch
from uuid import uuid4

import boto3
from botocore.stub import Stubber
from moto import mock_aws

import get
import post
from helpers import access, records

GOOD = {
    "iss": "https://cognito-idp.us-west-2.amazonaws.com/pool",
    "sub": "member",
    "token_use": "access",
    "client_id": "client",
}
STAMP = "2026-01-01T00:00:00.123456"


def sample(**values):
    return {
        "action": "add",
        "requestId": str(uuid4()),
        "at": STAMP + "Z",
        "weight": "32.1",
        **values,
    }


class PrivateTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(
            os.environ,
            SCOOBY_POOL="pool",
            SCOOBY_CLIENT="client",
            SCOOBY_SUBS="member,other",
            SCOOBY_PROFILES=json.dumps(
                {"member": "vincent", "other": "jackie", "third": "fiona"}
            ),
        )
        self.env.start()
        self.addCleanup(self.env.stop)
        m = mock_aws()
        m.start()
        self.addCleanup(m.stop)
        self.t = boto3.resource("dynamodb", region_name="us-west-2").create_table(
            TableName="ScoobyTable",
            KeySchema=[
                {"AttributeName": "name", "KeyType": "HASH"},
                {"AttributeName": "datetime", "KeyType": "RANGE"},
            ],
            AttributeDefinitions=[
                {"AttributeName": k, "AttributeType": "S"} for k in ("name", "datetime")
            ],
            BillingMode="PAY_PER_REQUEST",
        )

    def perform(self, body, status=200):
        req = {
            "requestContext": {"authorizer": {"claims": GOOD}},
            "pathParameters": {"name": "scooby"},
            "body": json.dumps(body),
        }
        with patch.object(post, "SCOOBY_TABLE", self.t):
            result = post.handler(req, None)
        self.assertEqual(result["statusCode"], status, result)
        return json.loads(result["body"]).get("record")

    def test_private(self):
        for claim in [
            {},
            dict(GOOD, sub="someone"),
            dict(GOOD, iss="elsewhere"),
            dict(GOOD, token_use="id"),
            dict(GOOD, client_id="other"),
        ]:
            event = {"requestContext": {"authorizer": {"claims": claim}}}
            self.assertEqual(get.handler(event, None)["statusCode"], 403)
            self.assertEqual(post.handler(event, None)["statusCode"], 403)
        self.assertTrue(
            access.permitted(
                {"requestContext": {"authorizer": {"jwt": {"claims": GOOD}}}}
            )
        )

    def test_retry_and_conflict(self):
        body = sample()
        first = self.perform(body)
        self.assertEqual(first, self.perform(body))
        self.perform(sample(), 409)
        self.assertEqual(self.t.scan()["Count"], 1)

    def test_change_original_and_restore(self):
        self.t.put_item(Item={"name": "scooby", "datetime": STAMP, "weight": 36})
        self.assertEqual(
            json.loads(records.history(self.t)["body"])["records"][0]["version"], 0
        )
        edit = sample(
            action="edit",
            id=STAMP,
            version=0,
            note="at home",
            at="2026-01-02T01:00:00Z",
        )
        edited = self.perform(edit)
        self.assertEqual(edited["id"], STAMP)
        self.assertEqual(edited["weight"], "32.1")
        self.assertEqual(edited["at"], "2026-01-02T01:00:00.000000Z")
        self.assertEqual(edited, self.perform(edit))
        self.perform(sample(action="delete", id=STAMP, version=0), 409)
        deletion = sample(action="delete", id=STAMP, version=1)
        deleted = self.perform(deletion)
        self.assertTrue(deleted["deleted"])
        self.assertEqual(self.perform(deletion), deleted)
        self.perform(sample(action="edit", id=STAMP, version=2), 409)
        restored = self.perform(sample(action="restore", id=STAMP, version=2))
        self.assertFalse(restored["deleted"])
        self.assertEqual(restored["note"], "at home")
        self.assertEqual(self.t.scan()["Count"], 1)

    def test_edit_note_keeps_legacy_value(self):
        from decimal import Decimal

        weight = Decimal("31.800000000000004")
        self.t.put_item(Item={"name": "scooby", "datetime": STAMP, "weight": weight})
        change = sample(action="edit", id=STAMP, version=0, note="new note")
        del change["weight"]
        self.assertEqual(self.perform(change)["weight"], str(weight))

    def test_invalid(self):
        for w in ["", "0", "-1", "nan", "Infinity", "35kg", "1.12345", None]:
            self.perform(sample(weight=w), 400)
        self.perform(sample(at="2099-01-01T00:00:00Z"), 400)
        self.perform(sample(note="x" * 501), 400)
        self.perform(sample(action="delete", id=STAMP, version=0), 409)
        self.assertEqual(self.t.scan()["Count"], 0)

    def test_non_object_json(self):
        req = {
            "requestContext": {"authorizer": {"claims": GOOD}},
            "pathParameters": {"name": "scooby"},
            "body": "[]",
        }
        self.assertEqual(post.handler(req, None)["statusCode"], 400)

    def test_auth_flow(self):
        headers = {
            "Origin": "https://scooby.doingcloudstuff.com",
            "Content-Type": "application/json",
            "X-Scooby": "1",
        }

        def call(action, **kw):
            return post.handler(
                {
                    "resource": "/auth/session",
                    "headers": headers,
                    "body": json.dumps(dict(action=action, **kw)),
                },
                None,
            )

        # Stub through botocore so response shapes and request fields are
        # validated against the SDK without sending a message or signing in.
        client = boto3.client("cognito-idp", region_name="us-west-2")
        challenge = "challenge-session-123456"
        email = "test@example.org"
        with Stubber(client) as stub, patch.object(access, "idp", return_value=client):
            stub.add_response(
                "initiate_auth",
                {"ChallengeName": "EMAIL_OTP", "Session": challenge},
                {
                    "ClientId": "client",
                    "AuthFlow": "USER_AUTH",
                    "AuthParameters": {
                        "USERNAME": email,
                        "PREFERRED_CHALLENGE": "EMAIL_OTP",
                    },
                },
            )
            stub.add_response(
                "respond_to_auth_challenge",
                {
                    "AuthenticationResult": {
                        "AccessToken": "access",
                        "RefreshToken": "secret",
                        "ExpiresIn": 900,
                    }
                },
                {
                    "ClientId": "client",
                    "Session": challenge,
                    "ChallengeName": "EMAIL_OTP",
                    "ChallengeResponses": {
                        "USERNAME": email,
                        "EMAIL_OTP_CODE": "123456",
                    },
                },
            )
            stub.add_response(
                "get_tokens_from_refresh_token",
                {
                    "AuthenticationResult": {
                        "AccessToken": "new",
                        "RefreshToken": "rotated",
                        "ExpiresIn": 900,
                    }
                },
                {"ClientId": "client", "RefreshToken": "secret"},
            )
            stub.add_response(
                "revoke_token", {}, {"ClientId": "client", "Token": "rotated"}
            )
            start = call("start", email=email.upper())
            self.assertEqual(start["statusCode"], 200)
            self.assertEqual(json.loads(start["body"])["session"], challenge)
            r = call("verify", email=email, code="123456", session=challenge)
            self.assertEqual(json.loads(r["body"])["token"], "access")
            self.assertNotIn("secret", r["body"])
            cookie = r["headers"]["Set-Cookie"]
            for item in ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"]:
                self.assertIn(item, cookie)
            headers["Cookie"] = cookie.split(";")[0]
            refreshed = call("refresh")
            self.assertEqual(json.loads(refreshed["body"])["token"], "new")
            self.assertNotIn("rotated", refreshed["body"])
            self.assertIn("rotated", refreshed["headers"]["Set-Cookie"])
            headers["Cookie"] = refreshed["headers"]["Set-Cookie"].split(";")[0]
            self.assertIn("Max-Age=0", call("logout")["headers"]["Set-Cookie"])
            headers["Origin"] = "https://unknown.example"
            self.assertEqual(call("refresh")["statusCode"], 403)
            stub.assert_no_pending_responses()

    def test_login_route_cannot_change_data(self):
        event = {
            "path": "/auth/session",
            "headers": {
                "Origin": "https://scooby.doingcloudstuff.com",
                "Content-Type": "application/json",
                "X-Scooby": "1",
            },
            "body": json.dumps(sample()),
            "pathParameters": {"name": "scooby"},
        }
        with patch.object(post, "SCOOBY_TABLE", self.t):
            self.assertEqual(post.handler(event, None)["statusCode"], 400)
            self.assertEqual(self.t.scan()["Count"], 0)

    def test_profiles(self):
        with patch.dict(
            os.environ,
            SCOOBY_PROFILES=json.dumps(
                {"member": "vincent", "other": "jackie", "third": "fiona"}
            ),
        ):
            for subject, person in [
                ("member", "vincent"),
                ("other", "jackie"),
                ("third", "fiona"),
            ]:
                env = {
                    "requestContext": {
                        "authorizer": {"jwt": {"claims": dict(GOOD, sub=subject)}}
                    },
                    "pathParameters": {"name": "me"},
                    "queryStringParameters": {"format": "history"},
                }
                with patch.dict(os.environ, SCOOBY_SUBS="member,other,third"):
                    result = json.loads(get.handler(env, None)["body"])
                    self.assertEqual(
                        (result["viewer"], result["profile"]), (person, person)
                    )
                    self.assertEqual(
                        set(result["profiles"]),
                        {"scooby", "vincent", "jackie", "fiona"},
                    )
            req = {
                "requestContext": {"authorizer": {"claims": GOOD}},
                "queryStringParameters": {"format": "history"},
            }
            for name in ("stranger", "photo#scooby", "person#vincent", "john"):
                ev = dict(req, pathParameters={"name": name}, body=json.dumps(sample()))
                self.assertEqual(get.handler(ev, None)["statusCode"], 404)
                self.assertEqual(post.handler(ev, None)["statusCode"], 404)
            ev = dict(req, pathParameters={"name": "jackie"}, body=json.dumps(sample()))
            with patch.object(post, "SCOOBY_TABLE", self.t):
                self.assertEqual(post.handler(ev, None)["statusCode"], 200)
            self.assertEqual(
                len(json.loads(get.handler(ev, None)["body"])["records"]), 1
            )
            self.assertEqual(json.loads(records.history(self.t)["body"])["records"], [])

    def test_photo_lifecycle(self):
        from base64 import b64encode

        image = b64encode(b"\xff\xd8\xff" + b"a" * 15000 + b"\xff\xd9").decode()
        add = sample(photo=image)
        saved = self.perform(add)
        self.assertTrue(saved["hasPhoto"])
        self.assertEqual(saved, self.perform(add))
        self.assertNotIn(image, records.history(self.t)["body"])
        self.assertEqual(
            json.loads(records.photo(self.t, "scooby", STAMP)["body"])["photo"], image
        )
        self.assertEqual(records.photo(self.t, "jackie", STAMP)["statusCode"], 404)
        self.assertTrue(
            self.perform(sample(action="edit", id=STAMP, version=1, note="home"))[
                "hasPhoto"
            ]
        )
        self.perform(sample(action="delete", id=STAMP, version=2))
        self.assertTrue(
            self.perform(sample(action="restore", id=STAMP, version=3))["hasPhoto"]
        )
        self.assertFalse(
            self.perform(sample(action="edit", id=STAMP, version=4, photo=None))[
                "hasPhoto"
            ]
        )
        self.assertEqual(records.photo(self.t, "scooby", STAMP)["statusCode"], 404)

    def test_pair(self):
        pair = {"person": "jackie", "combined": "178.3", "human": "145.9"}
        a = sample(weight="32.4", pair=pair, photo="/9j/2Q==", note="walk")
        self.assertEqual(self.perform(a), self.perform(a))
        other = json.loads(records.history(self.t, "jackie")["body"])["records"][0]
        self.assertEqual(
            (other["weight"], other["hasPhoto"], other["note"]), ("145.9", False, "")
        )
        self.assertEqual(self.t.scan()["Count"], 3)
        self.perform(sample(weight="32.5", pair=pair), 400)
        self.perform(sample(pair=dict(pair, person="someone")), 400)
        self.perform(sample(pair=dict(pair, combined="100")), 400)

    def test_pair_conflicts_roll_back_all_items(self):
        self.perform(sample())
        body = sample(
            weight="140",
            pair={"person": "vincent", "human": "140", "combined": "176"},
            photo="/9j/2Q==",
        )
        self.assertEqual(records.change(self.t, body, "vincent")["statusCode"], 409)
        self.assertEqual(self.t.scan()["Count"], 1)
        self.assertEqual(records.change(self.t, body, "fiona")["statusCode"], 400)
        body["at"] = "2026-01-02T00:00:00Z"
        self.assertEqual(records.change(self.t, body, "vincent")["statusCode"], 200)
        self.assertEqual(self.t.scan()["Count"], 4)

    def test_photo_validation(self):
        for photo in ["not a jpeg", "ABCD", "a" * 327684, {}]:
            self.perform(sample(photo=photo), 400)
        self.assertEqual(self.t.scan()["Count"], 0)

    def test_enrich_original_reading_without_changing_identity_or_weight(self):
        from decimal import Decimal

        precise = Decimal("31.800000000000004")
        self.t.put_item(Item={"name": "scooby", "datetime": STAMP, "weight": precise})
        edit = sample(
            action="edit",
            id=STAMP,
            version=0,
            photo="/9j/2Q==",
            note="Before breakfast",
        )
        del edit["weight"]
        enriched = self.perform(edit)
        self.assertEqual(enriched["weight"], str(precise))
        self.assertEqual(enriched["at"], STAMP + "Z")
        self.assertEqual(enriched["id"], STAMP)
        self.assertTrue(enriched["hasPhoto"])
        self.assertEqual(enriched["note"], "Before breakfast")
        followup = sample(action="edit", id=STAMP, version=1, note="After a walk")
        del followup["weight"]
        saved = self.perform(followup)
        self.assertTrue(saved["hasPhoto"])
        self.assertEqual(saved["weight"], str(precise))
        self.assertEqual(saved["note"], "After a walk")
        self.assertEqual(self.t.scan()["Count"], 2)

    def gallery_request(
        self, body=None, profile="scooby", status=200, fmt="gallery", **params
    ):
        event = {
            "requestContext": {"authorizer": {"claims": GOOD}},
            "pathParameters": {"name": profile},
            "queryStringParameters": {"format": fmt, **params},
        }
        if body is not None:
            with patch.object(post, "SCOOBY_TABLE", self.t):
                response = post.handler(dict(event, body=json.dumps(body)), None)
        else:
            response = get.handler(event, None)
        self.assertEqual(response["statusCode"], status, response["body"][:160])
        if status == 200:
            self.assertIn("no-store", response["headers"]["Cache-Control"])
        return json.loads(response["body"])

    def test_milestones_are_private_versioned_and_independent(self):
        add = {
            "action": "addMilestone",
            "requestId": str(uuid4()),
            "title": " Beach ",
            "kind": "other",
            "day": "2024-02-29",
            "note": " Hello ",
        }
        event = self.gallery_request(add)["milestone"]
        self.assertEqual(self.gallery_request(add)["milestone"], event)
        self.assertEqual(event["note"], "Hello")
        self.assertNotIn("milestones", self.gallery_request(fmt="history"))

        def history(name="scooby"):
            return self.gallery_request(
                profile=name, fmt="history", pets="1", details="1"
            )

        self.assertEqual(history()["milestones"], [event])
        self.assertEqual(history("jackie")["milestones"], [])
        self.assertEqual(history()["records"], [])
        self.gallery_request(self.picture(day=event["day"]))
        edit = self.modify(
            event, "editMilestone", day="2024-03-01", kind="vet", title="Check-up"
        )
        self.gallery_request(edit, "jackie", status=409)
        updated = self.gallery_request(edit)["milestone"]
        self.assertEqual(updated["version"], 2)
        self.assertEqual(updated["day"], "2024-03-01")
        self.gallery_request(self.modify(event, "deleteMilestone"), status=409)
        deleted = self.gallery_request(self.modify(updated, "deleteMilestone"))[
            "milestone"
        ]
        self.assertTrue(deleted["deleted"])
        self.gallery_request(self.modify(deleted, "deleteMilestone"), status=409)
        restored = self.gallery_request(self.modify(deleted, "restoreMilestone"))[
            "milestone"
        ]
        self.assertFalse(restored["deleted"])
        self.assertEqual(history()["images"][0]["day"], event["day"])

    def test_milestone_viewer_and_racing_writes(self):
        from botocore.exceptions import ClientError

        body = {
            "action": "addMilestone",
            "day": "2025-01-01",
            "kind": "other",
            "title": "Walk",
            "requestId": str(uuid4()),
        }
        with patch.dict(os.environ, SCOOBY_PROFILES="{}"):
            self.gallery_request(body, status=403)
            self.assertNotIn(
                "milestones", self.gallery_request(fmt="history", pets="1", details="1")
            )
        with patch.object(self.t, "put_item") as put:
            put.side_effect = ClientError(
                {"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem"
            )
            self.gallery_request(body, status=409)
            put.side_effect = ClientError(
                {"Error": {"Code": "InternalServerError"}}, "PutItem"
            )
            with self.assertRaises(ClientError):
                self.gallery_request(body)
        event = self.gallery_request(body)["milestone"]
        self.gallery_request(self.modify(event, "deleteMilestone"))
        self.gallery_request(body, status=409)

    def test_milestone_query_follows_pages_and_sorts_by_calendar_date(self):
        from helpers import milestones

        fields = {
            "title": "Walk",
            "version": 1,
            "deleted": False,
            "note": "",
            "kind": "other",
        }
        pages = [
            {
                "Items": [{**fields, "day": "2024-01-01", "datetime": "a"}],
                "LastEvaluatedKey": {"datetime": "a"},
            },
            {"Items": [{**fields, "day": "2025-01-01", "datetime": "b"}]},
        ]
        with patch.object(self.t, "query", side_effect=pages) as query:
            rows = milestones.listing(self.t, "scooby")
            self.assertEqual([r["id"] for r in rows], ["b", "a"])
            self.assertEqual(
                query.call_args.kwargs["ExclusiveStartKey"], {"datetime": "a"}
            )

    def test_family_presence_uses_authenticated_member_and_expires(self):
        from helpers import walks

        session = {
            "action": "walkState",
            "session": str(uuid4()),
            "phase": "start",
            "viewer": "fiona",
            "route": [[1, 2]],
        }
        status = lambda: self.gallery_request(fmt="walk-status")["active"]
        with (
            patch.object(walks, "notify") as notify,
            patch.object(walks.time, "time", return_value=1800000000),
        ):
            self.gallery_request(session, "jackie", status=400)
            self.gallery_request({**session, "phase": "lost"}, status=400)
            with patch.dict(os.environ, SCOOBY_PROFILES="{}"):
                self.gallery_request(session, status=403)
                self.gallery_request(fmt="walk-status", status=403)
            self.assertTrue(self.gallery_request(session)["shared"])
            self.assertTrue(self.gallery_request(session)["shared"])
            self.assertEqual(notify.call_count, 1)
            self.assertEqual(
                status(),
                [
                    {
                        "person": "vincent",
                        "paused": False,
                        "started": 1800000000,
                        "remaining": 105,
                    }
                ],
            )
            self.gallery_request({**session, "session": str(uuid4())}, status=409)
            self.gallery_request({**session, "phase": "paused"})
            self.assertTrue(status()[0]["paused"])
            with patch.dict(os.environ, SCOOBY_PROFILES='{"member":"jackie"}'):
                self.gallery_request({**session, "session": str(uuid4())})
                self.assertEqual(len(status()), 2)
            for _ in range(2):
                self.assertFalse(
                    self.gallery_request({**session, "phase": "stop"})["shared"]
                )
            self.assertEqual(notify.call_count, 3)
            self.assertFalse(
                self.gallery_request({**session, "phase": "moving"})["shared"]
            )
            self.assertEqual(len(status()), 1)
        with patch.object(walks.time, "time", return_value=1800000106):
            self.assertEqual(status(), [])

    def test_reconnect_preserves_original_time_without_replaying_alerts(self):
        from helpers import walks

        session = {"action": "walkState", "session": str(uuid4()), "phase": "start"}
        with (
            patch.object(walks, "notify") as notify,
            patch.object(walks.time, "time", return_value=1800000000) as clock,
        ):
            self.gallery_request(session)
            self.gallery_request({**session, "phase": "paused"})
            clock.return_value += 120
            self.assertTrue(self.gallery_request(session)["shared"])
            active = self.gallery_request(fmt="walk-status")["active"]
            self.assertEqual(active[0]["started"], 1800000000)
            self.assertTrue(active[0]["paused"])
            self.gallery_request({**session, "phase": "cancel"})
            self.assertFalse(self.gallery_request(session)["shared"])
            notify.assert_called_once()

    @patch.dict(os.environ, WALK_DELIVERY="test-check")
    @patch("helpers.walks.boto3.client")
    def test_walk_notification_dispatch_is_async_and_failure_is_nonfatal(self, client):
        from botocore.exceptions import EndpointConnectionError
        from helpers import walks

        token = str(uuid4())
        walks.notify("scooby", "vincent", token, "start", 123)
        client.assert_called_once_with("lambda")
        invoke = client.return_value.invoke
        args = invoke.call_args.kwargs
        self.assertEqual(args["FunctionName"], "test-check")
        self.assertEqual(args["InvocationType"], "Event")
        self.assertEqual(
            json.loads(args["Payload"]),
            {
                "action": "walk",
                "profile": "scooby",
                "walker": "vincent",
                "token": token,
                "phase": "start",
                "issued": 123,
            },
        )
        invoke.side_effect = EndpointConnectionError(endpoint_url="https://example.org")
        with patch.object(walks, "log_issue") as log:
            walks.notify("scooby", "vincent", token, "stop", 456)
            log.assert_called_once()

    def test_route_visibility_pause_validation_and_removal(self):
        trail = [[[100, 200], [107, 230]], [[4, 6], [7, 9]]]
        base = dict(
            action="addCare",
            requestId=str(uuid4()),
            kind="exercise",
            day="2026-12-18",
            startTime="09:04",
            seconds=90,
            movingSeconds=70,
            meters=110,
            distanceSource="gps",
            title="Walk",
            saveRoute=True,
            route=trail,
            splits=dict(
                second=0, meters=[50, None, 60], active=[60, 0, 30], elapsed=390
            ),
        )
        for bad in [
            dict(movingSeconds=-1),
            dict(movingSeconds=100),
            dict(movingSeconds=True),
            dict(route=[[[0, 0], [10, 18000001]]]),
            dict(route=[[[0, 0]]]),
            dict(route=[[[0, 0], [0, 1]]] * 501),
            dict(route=[[["a", 1], [2, 0]]]),
            dict(splits={**base["splits"], "active": [61, 0, 29]}),
            dict(splits={**base["splits"], "active": [60, 0, 31]}),
            dict(splits={**base["splits"], "elapsed": 89}),
        ]:
            self.gallery_request({**base, **bad}, status=400)
        row = self.gallery_request(base)["care"]
        self.assertTrue(row["hasRoute"])
        self.assertEqual(row["splits"], base["splits"])
        self.assertEqual(row["movingSeconds"], 70)
        self.assertNotIn("route", row)
        history = self.gallery_request(fmt="history", pets="1", details="1")
        self.assertNotIn("route", history["care"][0])
        read = dict(action="exerciseRoute", id=row["id"], version=1)
        self.gallery_request(read, profile="vincent", status=400)
        self.gallery_request({**read, "id": "bad"}, status=400)
        with patch.dict(os.environ, SCOOBY_PROFILES='{"member":"fiona"}'):
            self.assertEqual(self.gallery_request(read)["route"], trail)
        edited = self.gallery_request(
            dict(row, action="editCare", note="retained", requestId=str(uuid4()))
        )["care"]
        self.gallery_request(read, status=404)
        self.assertTrue(edited["hasRoute"])
        cleared = self.gallery_request(
            dict(edited, action="editCare", removeRoute=True, requestId=str(uuid4()))
        )["care"]
        self.assertNotIn("hasRoute", cleared)
        self.gallery_request({**read, "version": 3}, status=404)

    def test_distinct_daily_walk_goal_with_old_client_update(self):
        action = dict(
            action="setActivityGoals",
            version=0,
            hundredths=0,
            minutes=0,
            requestId=str(uuid4()),
        )
        for n in [True, 100, -1, 1.1]:
            self.gallery_request({**action, "walks": n}, status=400)
        self.assertEqual(
            self.gallery_request({**action, "walks": 3})["activityGoals"]["walks"], 3
        )
        updated = self.gallery_request(
            dict(action, version=1, minutes=10, requestId=str(uuid4()))
        )
        self.assertEqual(updated["activityGoals"]["walks"], 3)
        clear = self.gallery_request(
            dict(action, version=2, walks=0, requestId=str(uuid4()))
        )
        self.assertNotIn("walks", clear["activityGoals"])

    def test_walk_push_is_independent_and_scoped(self):
        from base64 import urlsafe_b64encode

        target = dict(
            endpoint="https://web.push.apple.com/abc",
            keys={
                "p256dh": urlsafe_b64encode(b"\x04" + b"a" * 64).decode().rstrip("="),
                "auth": urlsafe_b64encode(b"b" * 16).decode().rstrip("="),
            },
        )

        def call(action):
            return self.gallery_request({**target, "action": action})["enabled"]

        self.assertTrue(call("enableWalkPush"))
        self.assertTrue(call("walkPushStatus"))
        self.assertFalse(call("pushStatus"))
        self.assertTrue(call("enablePush"))
        with patch.dict(os.environ, SCOOBY_PROFILES='{"member":"fiona"}'):
            self.assertFalse(call("walkPushStatus"))
        self.assertFalse(call("disableWalkPush"))
        self.assertTrue(call("pushStatus"))
        self.assertFalse(call("walkPushStatus"))

    def test_clock_splits(self):
        base = {
            "action": "addCare",
            "kind": "exercise",
            "day": "2026-12-18",
            "seconds": 420,
            "startTime": "23:58",
            "meters": 132,
            "distanceSource": "partial",
            "requestId": str(uuid4()),
            "title": "Walk",
        }
        valid = {"second": 15, "meters": [32, None, 100]}
        for bad in [
            {"second": 60},
            {"second": False},
            {"meters": [32, 100]},
            {"meters": [32, -1, 101]},
            {"meters": [32, None, 99]},
            {"meters": [32, True, 99]},
        ]:
            self.gallery_request(dict(base, splits=valid | bad), status=400)
        saved = self.gallery_request(
            dict(base, splits=dict(valid, coordinates=[1, 2]))
        )["care"]
        self.assertEqual(saved["splits"], valid)
        updated = self.gallery_request(
            dict(base, **self.modify(saved, "editCare"), note="Lunch")
        )["care"]
        self.assertEqual(updated["splits"], valid)
        changed = self.gallery_request(
            dict(base, **self.modify(updated, "editCare"), seconds=99)
        )["care"]
        self.assertNotIn("splits", changed)
        second = self.gallery_request(
            dict(
                base,
                requestId=str(uuid4()),
                meters=None,
                distanceSource="none",
                splits={"second": 15, "meters": [None] * 3},
            )
        )["care"]
        self.assertNotEqual(second["id"], saved["id"])
        self.assertEqual(
            len(self.gallery_request(fmt="history", pets="1", details="1")["care"]), 2
        )

    def test_care_is_separate_versioned_and_pet_only(self):
        add = {
            "action": "addCare",
            "kind": "exercise",
            "day": "2026-12-18",
            "seconds": 1888,
            "meters": 2044,
            "distanceSource": "partial",
            "requestId": str(uuid4()),
            "title": "Walk",
            "latitude": 18,
            "route": [12, 13],
        }
        self.gallery_request(add, "vincent", status=400)
        e = self.gallery_request(add)["care"]
        self.assertEqual(self.gallery_request(add)["care"], e)
        self.assertNotIn("route", e)
        self.assertNotIn("latitude", e)
        result = self.gallery_request(fmt="history", pets="1", details="1")
        self.assertEqual(result["care"], [e])
        self.assertEqual(result["records"] + result["milestones"], [])
        self.assertNotIn("care", self.gallery_request(fmt="history"))
        self.assertNotIn(
            "care",
            self.gallery_request(
                profile="vincent", fmt="history", pets="1", details="1"
            ),
        )
        change = self.modify(
            e,
            "editCare",
            kind="medication",
            title="Example",
            day=e["day"],
            active=True,
            dosage="Test",
            due=e["day"],
            repeatDays=7,
        )
        updated = self.gallery_request(change)["care"]
        self.assertNotIn("meters", updated)
        self.assertTrue(updated["active"])
        self.assertEqual(updated["repeatDays"], 7)
        self.gallery_request(self.modify(e, "deleteCare"), status=409)
        self.gallery_request(self.modify(updated, "deleteMilestone"), status=409)
        removed = self.gallery_request(self.modify(updated, "deleteCare"))["care"]
        self.assertTrue(removed["deleted"])
        self.assertFalse(
            self.gallery_request(self.modify(removed, "restoreCare"))["care"]["deleted"]
        )
        with patch.dict(os.environ, SCOOBY_PROFILES="{}"):
            self.gallery_request(add, status=403)
            self.gallery_request({"action": "pushStatus"}, status=403)

    def test_shared_activity_goals_are_pet_only_versioned_and_independent(self):
        def history(profile="scooby"):
            return self.gallery_request(
                profile=profile, fmt="history", pets="1", details="1"
            )

        default = {"version": 0, "hundredths": 0, "minutes": 0}
        self.assertEqual(history()["activityGoals"], default)
        self.assertNotIn("activityGoals", history("vincent"))
        self.assertNotIn("activityGoals", self.gallery_request(fmt="history"))
        add = {
            **default,
            "action": "setActivityGoals",
            "hundredths": 275,
            "minutes": 45,
            "requestId": str(uuid4()),
        }
        self.gallery_request(add, "jackie", status=400)
        self.gallery_request(add, "unknown", status=404)
        with patch.dict(os.environ, SCOOBY_PROFILES="{}"):
            self.gallery_request(add, status=403)
        for field, value in [
            ("hundredths", True),
            ("minutes", 1.2),
            ("minutes", 1441),
            ("version", -1),
            ("hundredths", -1),
            ("requestId", "bad"),
        ]:
            self.gallery_request({**add, field: value}, status=400)
        expected = {"hundredths": 275, "minutes": 45, "version": 1}
        for _ in range(2):
            self.assertEqual(self.gallery_request(add)["activityGoals"], expected)
        self.assertEqual(history()["activityGoals"], expected)
        self.assertEqual(history()["care"], [])
        self.gallery_request({**add, "requestId": str(uuid4())}, status=409)
        clear = {**add, **default, "version": 1, "requestId": str(uuid4())}
        self.assertEqual(
            self.gallery_request(clear)["activityGoals"], {**default, "version": 2}
        )
        self.gallery_request(add, status=409)
        self.assertEqual(history()["activityGoals"], {**default, "version": 2})

    def test_timeline_keeps_the_original_logger_and_validates_the_participant(self):
        walk = {
            "action": "addCare",
            "kind": "exercise",
            "title": "Walk",
            "day": "2026-12-17",
            "startTime": "08:04",
            "withPerson": "jackie",
            "loggedBy": "fiona",
            "seconds": 123,
            "distanceSource": "none",
            "requestId": str(uuid4()),
        }
        for bad in (
            {"startTime": "24:00"},
            {"startTime": "08:60"},
            {"withPerson": "scooby"},
            {"withPerson": "stranger"},
            {"startTime": None},
        ):
            self.gallery_request(walk | bad, status=400)
        entry = self.gallery_request(walk)["care"]
        self.assertEqual(entry["loggedBy"], "vincent")
        self.assertEqual(entry["withPerson"], "jackie")
        self.assertEqual(entry["startTime"], "08:04")
        with patch.dict(GOOD, sub="other"):
            legacy = self.modify(
                entry,
                "editCare",
                title="Morning walk",
                kind="exercise",
                day=entry["day"],
                seconds=150,
                distanceSource="none",
            )
            edited = self.gallery_request(legacy)["care"]
            self.assertEqual(edited["withPerson"], "jackie")
            self.assertEqual(edited["startTime"], "08:04")
            cleared = self.gallery_request(
                legacy | self.modify(edited, "editCare", withPerson="", startTime="")
            )["care"]
            self.assertNotIn("withPerson", cleared)
            self.assertNotIn("startTime", cleared)
            deleted = self.gallery_request(self.modify(cleared, "deleteCare"))["care"]
            restored = self.gallery_request(self.modify(deleted, "restoreCare"))["care"]
            self.assertEqual(restored["loggedBy"], "vincent")
            self.assertEqual(
                self.gallery_request(walk | {"requestId": str(uuid4())})["care"][
                    "loggedBy"
                ],
                "jackie",
            )

    def test_timeline_uses_pet_side_of_pairs_and_server_attribution(self):
        pair = sample(
            weight="140",
            pair={"person": "vincent", "human": "140", "combined": "175"},
            loggedBy="fiona",
        )
        self.assertNotIn("loggedBy", self.gallery_request(pair, "vincent")["record"])
        history = self.gallery_request(fmt="history", pets="1", details="1")
        self.assertEqual(history["records"][0]["loggedBy"], "vincent")
        with patch.dict(GOOD, sub="other"):
            self.gallery_request(
                sample(
                    at="2026-01-02T00:00:00Z",
                    galleryPhoto=self.picture(loggedBy="vincent"),
                )
            )
            self.gallery_request(self.picture(loggedBy="vincent"))
            self.gallery_request(
                {
                    "action": "addMilestone",
                    "day": "2026-01-01",
                    "title": "Beach",
                    "kind": "other",
                    "loggedBy": "vincent",
                    "requestId": str(uuid4()),
                }
            )
        data = self.gallery_request(fmt="history", pets="1", details="1")
        self.assertEqual(len(data["images"]), 2)
        self.assertEqual(
            {i["loggedBy"] for i in data["images"] + data["milestones"]}, {"jackie"}
        )
        self.assertEqual(
            {i["loggedBy"] for i in data["records"]}, {"vincent", "jackie"}
        )

    def test_care_validation(self):
        body = {
            "action": "addCare",
            "kind": "exercise",
            "day": "2026-12-18",
            "seconds": 123,
            "meters": None,
            "distanceSource": "none",
            "requestId": str(uuid4()),
            "title": "Walk",
        }
        for changes in [
            {"title": " "},
            {"kind": "weight"},
            {"day": "bad"},
            {"seconds": False},
            {"meters": 1},
            {"seconds": 0},
            {"meters": -1, "distanceSource": "gps"},
            {"repeatDays": 1},
            {"due": "yesterday"},
            {"kind": "medication", "active": 1},
            {"kind": "medication", "active": False, "dosage": "a" * 121},
        ]:
            self.gallery_request({**body, **changes}, status=400)
        self.assertIsNone(self.gallery_request(body)["care"]["meters"])

    def test_device_notifications_are_private_and_revocable(self):
        from base64 import urlsafe_b64encode

        endpoint = "https://web.push.apple.com/example"
        keys = {
            "p256dh": urlsafe_b64encode(b"\x04" + b"a" * 64).decode().rstrip("="),
            "auth": urlsafe_b64encode(b"b" * 16).decode().rstrip("="),
        }
        record = {"action": "enablePush", "endpoint": endpoint, "keys": keys}
        for invalid in (
            "https://other.invalid/x",
            "https://web.push.apple.com.bad.test/p",
            "http://web.push.apple.com/a",
            None,
        ):
            self.gallery_request({**record, "endpoint": invalid}, status=400)
        for bad in (
            {},
            {"auth": "x", "p256dh": "z" * 22},
            {"auth": "!", "p256dh": keys["p256dh"]},
        ):
            self.gallery_request({**record, "keys": bad}, status=400)
        status = {"action": "pushStatus", "endpoint": endpoint}
        self.assertFalse(self.gallery_request(status)["enabled"])
        self.assertTrue(self.gallery_request(record)["enabled"])
        self.assertTrue(self.gallery_request(status)["enabled"])
        self.assertNotIn(
            endpoint, str(self.gallery_request(fmt="history", pets="1", details="1"))
        )
        self.assertFalse(
            self.gallery_request({**record, "action": "disablePush"})["enabled"]
        )
        self.assertFalse(self.gallery_request(status)["enabled"])

    def test_milestone_validation(self):
        add = {
            "action": "addMilestone",
            "requestId": str(uuid4()),
            "title": "Visit",
            "kind": "vet",
            "day": "2024-03-15",
        }
        for key, value in (
            ("requestId", None),
            ("day", "2023-02-29"),
            ("kind", []),
            ("title", " "),
            ("title", "a" * 81),
            ("note", "a" * 501),
        ):
            self.gallery_request({**add, key: value}, status=400)
        event = self.gallery_request(add)["milestone"]
        self.gallery_request(
            self.modify(event, "deleteMilestone", version=True), status=400
        )

    def picture(self, **kwargs):
        return dict(
            {
                "action": "addPhoto",
                "day": "2025-03-12",
                "caption": "Beach",
                "captured": "2025-03-11T23:59:15-07:00",
                "requestId": str(uuid4()),
                "jpeg": "/9j/2Q==",
                "thumb": "/9j/Af/Z",
            },
            **kwargs,
        )

    def modify(self, row, action, **kw):
        return {
            "id": row["id"],
            "version": row["version"],
            "action": action,
            "requestId": str(uuid4()),
            **kw,
        }

    def test_private_originals(self):
        import base64
        import hashlib
        from urllib.parse import parse_qs, urlsplit

        bucket = "scooby-test-archive"
        s3 = boto3.client("s3")
        s3.create_bucket(
            Bucket=bucket, CreateBucketConfiguration={"LocationConstraint": "us-west-2"}
        )
        os.environ["SCOOBY_ORIGINALS"] = bucket
        raw = b"original image"
        digest = hashlib.sha256(raw)
        original = {
            "filename": "Scooby #1.jpg",
            "sha256": digest.hexdigest(),
            "size": len(raw),
        }
        for change in [
            {"filename": "../a"},
            {"filename": "bad\nname"},
            {"size": True},
            {"size": 33554433},
            {"size": 0},
            {"sha256": "XYZ"},
        ]:
            self.gallery_request(
                dict(original | change, action="uploadOriginal"), status=400
            )
        plan = self.gallery_request(dict(original, action="uploadOriginal"))
        path = urlsplit(plan["url"])
        self.assertEqual(path.hostname, bucket + ".s3.us-west-2.amazonaws.com")
        self.assertEqual(
            parse_qs(path.query)["X-Amz-SignedHeaders"],
            ["content-length;content-type;host;if-none-match;x-amz-checksum-sha256"],
        )
        self.assertEqual(plan["checksum"], base64.b64encode(digest.digest()).decode())
        self.gallery_request(self.picture(original=original), status=400)
        s3.put_object(
            Bucket=bucket,
            Key=path.path[1:],
            Body=raw,
            ChecksumAlgorithm="SHA256",
            ChecksumSHA256=plan["checksum"],
        )
        self.gallery_request(self.picture(original={**original, "size": 1}), status=400)
        self.gallery_request(
            self.picture(original=original), profile="jackie", status=400
        )
        self.gallery_request(fmt="original", id="bad", status=400)
        photo = self.gallery_request(
            self.picture(original=original, medium="/9j/Av/Z")
        )["image"]
        self.assertEqual(photo["original"], original)

        def link(p, status=200):
            return self.gallery_request(
                fmt="original", id=p["id"], version=str(p["version"]), status=status
            )

        self.assertIn("response-content-disposition", link(photo)["url"])
        self.assertEqual(
            self.gallery_request(fmt="gallery-photo", id=photo["id"], medium="1")[
                "photo"
            ],
            "/9j/Av/Z",
        )
        self.gallery_request(
            self.modify(photo, "attachOriginal", original=original), status=409
        )
        gone = self.gallery_request(self.modify(photo, "deletePhoto"))["image"]
        link(photo, 404)
        link(gone, 404)
        back = self.gallery_request(self.modify(gone, "restorePhoto"))["image"]
        link(back)
        swapped = self.gallery_request(
            self.modify(
                back,
                "editPhoto",
                day=back["day"],
                caption="B",
                jpeg="/9j/2Q==",
                thumb="/9j/Af/Z",
            )
        )["image"]
        link(swapped, 404)
        restore = self.modify(swapped, "attachOriginal", original=original)
        updated = self.gallery_request(restore)["image"]
        self.assertEqual(self.gallery_request(restore)["image"], updated)
        self.assertEqual(updated["caption"], "B")
        self.assertEqual(updated["day"], back["day"])
        self.assertEqual(updated["original"], original)
        self.assertEqual(self.gallery_request(fmt="gallery")["images"], [updated])
        self.perform(sample(galleryPhoto=self.picture(original=original)))
        self.assertEqual(len(self.gallery_request(fmt="gallery")["images"]), 2)

    def test_backfill_preview(self):
        row = self.gallery_request(self.picture())["image"]

        def fetch():
            return self.gallery_request(fmt="gallery-photo", id=row["id"], medium="1")

        self.assertTrue(fetch()["needsMedium"])
        data = self.modify(row, "cacheMedium", medium="/9j/Av/Z")
        for v in (0, True, 2):
            self.gallery_request(dict(data, version=v), status=409)
        self.gallery_request(data)
        self.assertEqual(fetch(), {"photo": "/9j/Av/Z"})
        self.gallery_request(data, status=409)
        self.assertEqual(self.gallery_request(fmt="gallery")["images"], [row])

    def test_album_without_readings_and_retries(self):
        a = self.picture()
        result = self.gallery_request(a)
        self.assertEqual(self.gallery_request(a), result)
        self.gallery_request(self.picture(captured=""))
        page = self.gallery_request(fmt="history")
        self.assertEqual(len(page["images"]), 2)
        self.assertEqual(page["records"], [])
        self.assertNotIn("jpeg", json.dumps(page))
        self.assertEqual(self.gallery_request(profile="jackie")["images"], [])
        for small, field in [("1", "thumb"), ("0", "jpeg")]:
            self.assertEqual(
                self.gallery_request(
                    fmt="gallery-photo", id=a["requestId"], small=small
                )["photo"],
                a[field],
            )
        self.gallery_request(
            profile="vincent", fmt="gallery-photo", id=a["requestId"], status=404
        )
        self.gallery_request(a, "stranger", status=404)
        self.gallery_request(fmt="gallery-photo", id="invalid", status=400)

    def test_album_star_move_caption_and_replacement(self):
        for i in range(2):
            self.gallery_request(self.picture())
        one, two = self.gallery_request()["images"]
        self.gallery_request(self.modify(one, "favoritePhoto", favorite=True))
        self.gallery_request(self.modify(two, "favoritePhoto", favorite=True))
        one, two = self.gallery_request()["images"]
        self.assertFalse(one["favorite"])
        self.assertTrue(two["favorite"])
        move = self.modify(two, "editPhoto", day="2024-02-29", caption="Sunset")
        changed = self.gallery_request(move)["image"]
        self.assertEqual(changed["captured"], two["captured"])
        self.assertEqual(changed["caption"], "Sunset")
        self.assertFalse(any(r["favorite"] for r in self.gallery_request()["images"]))
        self.gallery_request(self.modify(two, "deletePhoto"), status=409)
        self.gallery_request(
            self.modify(
                changed,
                "editPhoto",
                day=two["day"],
                caption="New",
                jpeg="/9j/Af/Z",
                thumb="/9j/2Q==",
                captured="",
            )
        )
        self.assertFalse(any(r["favorite"] for r in self.gallery_request()["images"]))
        self.assertEqual(
            self.gallery_request(fmt="gallery-photo", id=changed["id"])["photo"],
            "/9j/Af/Z",
        )

    def test_album_removal_and_restore(self):
        a = self.gallery_request(self.picture())["image"]
        star = self.gallery_request(self.modify(a, "favoritePhoto", favorite=True))[
            "image"
        ]
        unstar = self.gallery_request(
            self.modify(star, "favoritePhoto", favorite=False)
        )["image"]
        removed = self.gallery_request(self.modify(unstar, "deletePhoto"))["image"]
        self.assertTrue(removed["deleted"])
        self.gallery_request(
            self.modify(removed, "favoritePhoto", favorite=True), status=409
        )
        self.assertFalse(
            self.gallery_request(self.modify(removed, "restorePhoto"))["image"][
                "deleted"
            ]
        )

    def test_album_validation(self):
        for payload in [
            {"jpeg": "x"},
            {"thumb": "oops"},
            {"thumb": "A" * 25000},
            {"day": "2026-02-29"},
            {"day": "1900-13-32"},
            {"caption": "x" * 501},
            {"captured": "2025-01-01T27:00:00"},
        ]:
            self.gallery_request(self.picture(**payload), status=400)
        self.assertEqual(self.t.scan()["Count"], 0)

    def test_images_survive_independent_weight_edits(self):
        change = sample(galleryPhoto=self.picture())
        reading = self.perform(change)
        self.assertEqual(self.perform(change), reading)
        self.perform(sample(galleryPhoto=self.picture()), 409)
        self.perform(sample(action="delete", id=reading["id"], version=1))
        self.assertEqual(len(self.gallery_request()["images"]), 1)
        self.assertEqual(self.t.scan()["Count"], 3)

    def new_pet(self, name="Mochi", token=None, status=200):
        return self.gallery_request(
            {"action": "addPet", "name": name, "requestId": token or str(uuid4())},
            "pets",
            status,
        ).get("pet")

    def page(self, profile="me"):
        return self.gallery_request(profile=profile, fmt="history", pets="1")

    def test_shared_pet_details_and_avatar_only_for_requested_profile(self):
        pet = self.new_pet()["id"]
        body = {
            "action": "editPet",
            "id": pet,
            "requestId": str(uuid4()),
            "version": 0,
            "name": "Poppy",
            "breed": "Mixed",
            "birthday": "2020-02-29",
            "adopted": "2021-06-01",
            "avatar": self.picture()["thumb"],
        }
        saved = self.gallery_request(body, "pets")["pet"]
        self.assertEqual(saved["version"], 1)
        self.assertEqual(self.gallery_request(body, "pets")["pet"], saved)
        self.assertEqual(
            self.gallery_request(profile=pet, fmt="history", pets="1", details="1")[
                "petDetails"
            ][pet],
            saved,
        )
        self.assertNotIn(
            "avatar",
            self.gallery_request(profile="me", fmt="history", pets="1", details="1")[
                "petDetails"
            ][pet],
        )
        self.assertNotIn("petDetails", self.page(pet))
        self.assertEqual(self.page(pet)["pets"][pet], "Poppy")
        self.new_pet("Mochi")
        self.new_pet("POPPY", status=409)
        self.gallery_request(dict(body, requestId=str(uuid4())), "pets", 409)
        self.gallery_request(
            dict(body, version=1, name="mochi", requestId=str(uuid4())), "pets", 409
        )
        self.assertEqual(self.page(pet)["pets"][pet], "Poppy")

    def test_archive_restore_and_rename_original_pet_keeps_measurements(self):
        self.gallery_request(sample())
        self.gallery_request(self.picture())
        before = self.page("scooby")
        for i, (action, display) in enumerate(
            [
                ("editPet", "Buddy"),
                ("archivePet", "Buddy"),
                ("restorePet", "Buddy"),
                ("editPet", "Scooby"),
            ]
        ):
            body = {
                "action": action,
                "id": "scooby",
                "version": i,
                "requestId": str(uuid4()),
                "name": display,
            }
            self.gallery_request(body, "pets")
            history = self.gallery_request(
                profile="scooby", fmt="history", pets="1", details="1"
            )
            self.assertEqual(history["pets"]["scooby"], "Scooby")
            info = history["petDetails"]["scooby"]
            self.assertEqual(info["archived"], action == "archivePet")
            self.assertEqual(info["name"], display)
            for key in ("records", "images"):
                self.assertEqual(before[key], history[key])
            if i == 1:
                self.new_pet("Buddy", status=409)
                self.gallery_request(
                    dict(body, version=2, requestId=str(uuid4())), "pets", 409
                )
        self.new_pet("Buddy")

    def test_reject_invalid_pet_details(self):
        pet = self.new_pet()["id"]
        body = {
            "action": "editPet",
            "id": pet,
            "version": 0,
            "requestId": str(uuid4()),
            "name": "Mochi",
        }
        for bad in [
            {"version": False},
            {"id": "vincent"},
            {"name": "Scooby"},
            {"name": "Jackie"},
            {"birthday": "2023-02-29"},
            {"adopted": "2099-01-01"},
            {"birthday": "2024-01-01", "adopted": "2023-01-01"},
            {"avatar": "nope"},
            {"breed": "a" * 81},
            {"breed": []},
            {"requestId": "bad"},
        ]:
            self.gallery_request(dict(body, **bad), "pets", 400)
        self.gallery_request(dict(body, id="pet-" + str(uuid4())), "pets", 404)
        self.gallery_request(dict(body, action="restorePet"), "pets", 409)
        self.assertEqual(self.page(pet)["pets"][pet], "Mochi")

    def test_multi_pet_creation_is_idempotent_and_shared(self):
        token = str(uuid4())
        one = self.new_pet("  Mochi   Moon ", token)
        self.assertEqual(one, {"id": "pet-" + token, "name": "Mochi Moon"})
        self.assertEqual(one, self.new_pet("Mochi Moon", token))
        self.new_pet("Another", token, status=409)
        self.new_pet("mOchi moon", status=409)
        two = self.new_pet("小雪球")
        expected = {"scooby": "Scooby", one["id"]: "Mochi Moon", two["id"]: "小雪球"}
        self.assertEqual(self.t.scan()["Count"], 4)
        for human in ["vincent", "jackie", "fiona"]:
            with patch.dict(os.environ, SCOOBY_PROFILES=json.dumps({"member": human})):
                data = self.page()
                self.assertEqual(data["viewer"], human)
                self.assertEqual(data["profile"], human)
                self.assertEqual(data["pets"], expected)
                self.assertEqual(
                    set(data["profiles"]), {*expected, "vincent", "fiona", "jackie"}
                )
        # Installed v6 clients only understand the original four IDs.
        old = self.gallery_request(fmt="history")
        self.assertNotIn("pets", old)
        self.assertEqual(len(old["profiles"]), 4)
        self.assertEqual(self.page(two["id"])["records"], [])

    def test_pet_names_and_bad_create_requests(self):
        for value in [
            None,
            False,
            [],
            {},
            "",
            "  ",
            "🐕",
            "a" * 33,
            "a\nb",
            "x\u202ec",
            "foo\u0000",
        ]:
            self.new_pet(value, status=400)
        for value in ["SCOOBY", " Vincent ", "JACKIE", "Fiona", "Ｍｅ", "Add Pet"]:
            self.new_pet(value, status=409)
        self.new_pet("Mochi", "bad-token", 400)
        self.gallery_request(sample(), "pets", 400)
        self.gallery_request(
            {"action": "addPet", "name": "Test", "requestId": str(uuid4())},
            "jackie",
            400,
        )
        self.assertEqual(self.t.scan()["Count"], 0)

    def test_pet_access_needs_authorized_mapped_identity(self):
        pet = self.new_pet()["id"]
        for sub, code in [("not-a-member", 403), ("member", 404)]:
            with (
                patch.dict(os.environ, SCOOBY_PROFILES="{}"),
                patch.object(post, "SCOOBY_TABLE", self.t),
            ):
                event = {
                    "requestContext": {"authorizer": {"claims": dict(GOOD, sub=sub)}},
                    "pathParameters": {"name": pet},
                    "queryStringParameters": {"format": "history", "pets": "1"},
                    "body": json.dumps(sample()),
                }
                self.assertEqual(get.handler(event, None)["statusCode"], code)
                self.assertEqual(post.handler(event, None)["statusCode"], 403)
                event.update(
                    pathParameters={"name": "pets"},
                    body=json.dumps(
                        {
                            "action": "addPet",
                            "name": "Not allowed",
                            "requestId": str(uuid4()),
                        }
                    ),
                )
                self.assertEqual(post.handler(event, None)["statusCode"], 403)
        self.assertEqual(self.t.scan()["Count"], 2)

    def test_no_orphan_pet_writes_and_no_raw_partition_access(self):
        pet = self.new_pet()["id"]
        for target in [
            "pet-" + str(uuid4()),
            pet.upper(),
            "pet#" + pet[4:],
            "registry#pets",
            "pets/other",
            "pet-invalid",
            "album#" + pet,
            "image#" + pet,
        ]:
            for fmt in ("history", "gallery", "photo", "gallery-photo"):
                self.gallery_request(profile=target, fmt=fmt, status=404)
            self.gallery_request(sample(), target, 404)
            self.gallery_request(self.picture(), target, 404)
        self.assertEqual(self.t.scan()["Count"], 2)

    def test_pet_only_and_identical_times_across_profiles(self):
        pets = [self.new_pet(n)["id"] for n in ("Mochi", "Crumpet")]
        for i, profile in enumerate(["scooby", *pets]):
            req = sample(
                weight=str(i + 1),
                note=profile,
                galleryPhoto=self.picture(caption=profile),
            )
            self.assertEqual(
                self.gallery_request(req, profile), self.gallery_request(req, profile)
            )
        for i, profile in enumerate(["scooby", *pets]):
            data = self.page(profile)
            self.assertEqual(len(data["records"]), 1)
            self.assertEqual(data["records"][0]["weight"], str(i + 1))
            self.assertEqual(data["images"][0]["caption"], profile)
        for person in ("vincent", "jackie", "fiona"):
            self.assertEqual(self.page(person)["records"], [])
        self.gallery_request(
            profile=pets[1],
            fmt="gallery-photo",
            id=self.page(pets[0])["images"][0]["id"],
            status=404,
        )

    def test_pet_pair_each_person_from_either_direction(self):
        pet = self.new_pet()["id"]
        for i, person in enumerate(["vincent", "jackie", "fiona"]):
            for j, primary in enumerate([pet, person]):
                pair = {
                    "person": person,
                    "pet": pet,
                    "human": "123.456",
                    "combined": "130.007",
                }
                src = sample(
                    weight="6.551" if primary == pet else pair["human"],
                    pair=pair,
                    at=f"2026-01-0{i + 1}T1{j}:01:00Z",
                    note="Mochi test",
                    galleryPhoto=self.picture(),
                )
                saved = self.gallery_request(src, primary)
                self.assertEqual(self.gallery_request(src, primary), saved)
                for target, weight in [(person, "123.456"), (pet, "6.551")]:
                    row = self.page(target)["records"][0]
                    self.assertEqual(row["weight"], weight)
                    self.assertEqual(
                        row["note"], "Mochi test" if primary == target else ""
                    )
            self.assertEqual(len(self.page(person)["records"]), 2)
            self.assertEqual(len(self.page(person)["images"]), 1)
        self.assertEqual(len(self.page(pet)["records"]), 6)
        self.assertEqual(len(self.page(pet)["images"]), 3)
        self.assertEqual(self.page("scooby")["records"], [])

    def test_reject_forged_pet_pairs(self):
        pet = self.new_pet()["id"]
        pair = {"pet": pet, "person": "vincent", "combined": "156.125", "human": "150"}
        for primary, values in [
            ("scooby", pair),
            ("fiona", pair),
            ("vincent", dict(pair, pet="pet-" + str(uuid4()))),
            ("vincent", dict(pair, pet="fiona")),
            (pet, dict(pair, person=pet)),
            (pet, dict(pair, person="scooby")),
            (pet, dict(pair, pet="scooby")),
            (pet, dict(pair, combined="150")),
            (pet, dict(pair, combined="0.01")),
            (pet, dict(pair, human="0")),
            (pet, dict(pair, combined="170")),
            (pet, dict(pair, pet=[])),
        ]:
            self.gallery_request(
                sample(weight="150" if primary == "vincent" else "6.125", pair=values),
                primary,
                400,
            )
        self.assertEqual(self.t.scan()["Count"], 2)

    def test_conflicting_person_prevents_entire_pet_transaction(self):
        pet = self.new_pet()["id"]
        self.gallery_request(sample(weight="123"), "jackie")
        pair = {"person": "jackie", "pet": pet, "human": "126", "combined": "130"}
        req = sample(weight="4", pair=pair, galleryPhoto=self.picture())
        self.gallery_request(req, pet, 409)
        self.assertEqual(self.page(pet)["records"], [])
        self.assertEqual(self.page(pet)["images"], [])
        self.assertEqual(self.page("jackie")["records"][0]["weight"], "123")
        self.assertEqual(self.t.scan()["Count"], 3)

    def test_pet_edit_trash_restore_and_photo_lifecycle(self):
        pet = self.new_pet()["id"]
        row = self.gallery_request(sample(galleryPhoto=self.picture()), pet)["record"]
        edited = self.gallery_request(
            self.modify(row, "edit", at=row["at"], weight="12.2", note="Snack"), pet
        )["record"]
        self.gallery_request(self.modify(row, "delete"), pet, 409)
        removed = self.gallery_request(self.modify(edited, "delete"), pet)["record"]
        self.assertTrue(self.page(pet)["records"][0]["deleted"])
        photo = self.page(pet)["images"][0]
        starred = self.gallery_request(
            self.modify(photo, "favoritePhoto", favorite=True), pet
        )["image"]
        self.assertTrue(self.page(pet)["images"][0]["favorite"])
        self.gallery_request(self.modify(starred, "deletePhoto"), "scooby", 409)
        gone = self.gallery_request(self.modify(starred, "deletePhoto"), pet)["image"]
        self.gallery_request(self.modify(gone, "restorePhoto"), pet)
        recovered = self.gallery_request(self.modify(removed, "restore"), pet)["record"]
        self.assertEqual(
            (recovered["weight"], recovered["note"], recovered["deleted"]),
            ("12.2", "Snack", False),
        )
        self.assertFalse(self.page(pet)["images"][0]["deleted"])

    def test_bad_mutations_never_create_rows(self):
        for body in [
            sample(at=STAMP),
            sample(action="delete", id=STAMP, version=True),
            sample(action="edit", id=STAMP, version=-1),
            sample(action="restore", id="invalid", version=0),
            sample(action="delete", photo=None),
            sample(action="edit", pair={}),
            sample(photo="/9j/2Q==", galleryPhoto=self.picture()),
        ]:
            with self.subTest(body=body):
                self.perform(body, 400)
        for bad in [
            {"day": "1899-12-30"},
            {"captured": "yesterday"},
            {"requestId": uuid4().hex},
        ]:
            self.gallery_request(self.picture(**bad), status=400)
        self.assertEqual(self.t.scan()["Count"], 0)

    def test_retried_caption_edit_and_malformed_favorite(self):
        photo = self.gallery_request(self.picture())["image"]
        for params in [
            {"favorite": "false"},
            {"favorite": True, "version": 0},
            {"favorite": None},
        ]:
            self.gallery_request(
                self.modify(photo, "favoritePhoto", **params), status=400
            )
        body = self.modify(photo, "editPhoto", day=photo["day"], caption="Caption only")
        first = self.gallery_request(body)
        self.assertEqual(first, self.gallery_request(body))
        self.assertEqual(self.page("scooby")["images"], [first["image"]])
        self.assertEqual(first["image"]["version"], 2)

    def test_stale_unfavorite_cannot_clear_someone_elses_favorite(self):
        first, second = [
            self.gallery_request(self.picture())["image"] for _ in range(2)
        ]
        old = self.gallery_request(self.modify(first, "favoritePhoto", favorite=True))[
            "image"
        ]
        self.gallery_request(self.modify(second, "favoritePhoto", favorite=True))
        self.gallery_request(
            self.modify(old, "favoritePhoto", favorite=False), status=409
        )
        self.assertEqual(
            [p["id"] for p in self.page("scooby")["images"] if p["favorite"]],
            [second["id"]],
        )

    def test_read_routes_require_supported_format_and_id(self):
        self.gallery_request(profile="vincent", fmt="invalid", status=400)
        self.gallery_request(fmt="photo", id="bad", status=400)
        self.gallery_request(fmt="photo", id=STAMP, status=404)
        self.gallery_request(fmt="gallery-photo", id=str(uuid4()), status=404)
        self.gallery_request(profile="pets", body=[], status=400)
        event = {
            "requestContext": {"authorizer": {"claims": GOOD}},
            "pathParameters": {"name": "jackie"},
        }
        self.assertEqual(post.handler(event, None)["statusCode"], 400)

    def test_query_all_pages_including_favorite_pointer_and_pet_registry(self):
        from helpers import album, profiles

        for name in ["Mochi", "Crumpet"]:
            self.new_pet(name)
        for i in range(3):
            self.perform(sample(at=f"2026-01-0{i + 1}T00:00:00Z"))
            self.gallery_request(self.picture())
        first = self.page("scooby")["images"][0]
        self.gallery_request(self.modify(first, "favoritePhoto", favorite=True))
        expected = self.page("scooby")
        query = self.t.query
        with patch.object(
            self.t, "query", side_effect=lambda **kw: query(Limit=1, **kw)
        ):
            self.assertEqual(profiles.pets(self.t), expected["pets"])
            self.assertEqual(album.listing(self.t, "scooby"), expected["images"])
            self.assertEqual(
                json.loads(records.history(self.t)["body"])["records"],
                expected["records"],
            )

    def test_retryable_transaction_cancellations_are_not_reported_as_saved(self):
        from botocore.exceptions import ClientError

        targets = [
            ("pets", {"action": "addPet", "name": "Mochi", "requestId": str(uuid4())}),
            ("scooby", self.picture()),
            ("scooby", sample(galleryPhoto=self.picture())),
        ]
        for profile, body in targets:
            failure = ClientError(
                {
                    "Error": {"Code": "TransactionCanceledException"},
                    "CancellationReasons": [{"Code": "TransactionConflict"}],
                },
                "TransactWriteItems",
            )
            with (
                self.subTest(profile=profile),
                patch.object(
                    self.t.meta.client, "transact_write_items", side_effect=failure
                ),
            ):
                self.gallery_request(body, profile, 503)
            unexpected = ClientError(
                {"Error": {"Code": "InternalServerError"}}, "TransactWriteItems"
            )
            with (
                patch.object(
                    self.t.meta.client, "transact_write_items", side_effect=unexpected
                ),
                self.assertRaises(ClientError),
            ):
                self.gallery_request(body, profile)
        self.assertEqual(self.t.scan()["Count"], 0)
        for profile, body in targets:
            self.gallery_request(body, profile)
        self.assertEqual(len(self.page("scooby")["records"]), 1)
        self.assertEqual(len(self.page("scooby")["images"]), 2)
