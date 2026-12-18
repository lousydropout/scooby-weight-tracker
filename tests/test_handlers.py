"""Run with PYTHONPATH=src python -B -m unittest discover -s tests -v."""

import io
import json
import unittest
from contextlib import ExitStack, redirect_stdout
from datetime import datetime
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import Mock, patch

from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

# Both handlers initialize AWS clients at import time. Never resolve credentials.
with patch("boto3.client"), patch("boto3.resource"):
    import get
    import post


class HandlerTests(unittest.TestCase):
    def setUp(self):
        self.context = SimpleNamespace(aws_request_id="unit-test-id")
        self.event = {
            "pathParameters": {"name": "scooby"},
            "headers": {"authorization": "private-header"},
            "body": None,
        }
        self.table = Mock()
        self.client = Mock()
        self.logs = io.StringIO()
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(post, "SCOOBY_TABLE", self.table))
        stack.enter_context(patch.object(get, "client", self.client))
        stack.enter_context(redirect_stdout(self.logs))
        stack.enter_context(patch.object(get, "permitted", return_value=True))
        stack.enter_context(patch.object(post, "permitted", return_value=True))

    def assert_invalid(self, event):
        response = post.handler(event, self.context)
        self.assertEqual(response["statusCode"], 400)
        self.assertIn("weight", json.loads(response["body"])["message"])
        self.table.put_item.assert_not_called()

    def test_absent_query(self):
        self.assert_invalid(self.event)

    def test_null_or_missing_weight(self):
        for query in [None, {}, {"other": "1"}, {"weight": None}, ["invalid"]]:
            with self.subTest(query=query):
                self.assert_invalid(dict(self.event, queryStringParameters=query))

    def test_malformed_and_nonfinite_weights(self):
        for value in [
            "",
            " ",
            "not-a-number",
            "1_2",
            "1.2.3",
            "1kg",
            "NaN",
            "sNaN",
            "-NaN",
            "Inf",
            "Infinity",
            "-Infinity",
            4,
            True,
            [],
        ]:
            with self.subTest(value=value):
                self.assert_invalid(
                    dict(self.event, queryStringParameters={"weight": value})
                )

    def test_storage_limits(self):
        for value in ["1e126", "1e-131", "-1e126", "1e99999", "1e-99999", "3" * 39]:
            with self.subTest(value=value):
                self.assert_invalid(
                    dict(self.event, queryStringParameters={"weight": value})
                )

    def test_missing_name_does_not_write(self):
        result = post.handler({"queryStringParameters": {"weight": "10"}}, self.context)
        self.assertEqual(result["statusCode"], 400)
        self.table.put_item.assert_not_called()

    def test_valid_post_preserves_contract_and_precision(self):
        for raw in ["12.50", "0", "-1.25", "2e1", ".5", "1e-130", "9e125", "3" * 38]:
            with self.subTest(raw=raw):
                self.table.reset_mock()
                request = dict(self.event, queryStringParameters={"weight": raw})
                response = post.handler(request, self.context)
                self.assertEqual(response["statusCode"], 200)
                self.assertEqual(
                    response["headers"]["content-type"], "application/json"
                )
                body = json.loads(response["body"])
                self.assertEqual(
                    body,
                    {"name": "scooby", "weight": raw, "timestamp": body["timestamp"]},
                )
                self.assertIsNone(datetime.fromisoformat(body["timestamp"]).tzinfo)
                self.table.put_item.assert_called_once_with(
                    Item={
                        "name": "scooby",
                        "weight": Decimal(raw),
                        "datetime": body["timestamp"],
                    }
                )
                item = self.table.put_item.call_args.kwargs["Item"]
                self.assertIsInstance(item["weight"], Decimal)
                TypeSerializer().serialize(item)
        self.assertEqual(self.logs.getvalue(), "")

    def test_rejection_logs_only_diagnostic_fields(self):
        self.assert_invalid(
            dict(self.event, queryStringParameters={"weight": "private-value"})
        )
        self.assertEqual(
            json.loads(self.logs.getvalue()),
            {"level": "WARN", "requestId": "unit-test-id", "event": "invalid_weight"},
        )

    def test_database_failure_remains_a_failure(self):
        error = ClientError(
            {"Error": {"Code": "InternalServerError", "Message": "private-details"}},
            "PutItem",
        )
        self.table.put_item.side_effect = error
        with self.assertRaises(ClientError):
            post.handler(
                dict(self.event, queryStringParameters={"weight": "12"}), self.context
            )
        self.assertEqual(
            json.loads(self.logs.getvalue()),
            {
                "level": "ERROR",
                "requestId": "unit-test-id",
                "event": "weight_write_failed",
                "errorType": "ClientError",
            },
        )

    def test_get_parameters_and_response(self):
        self.client.execute_statement.return_value = {
            "Items": [
                {"datetime": {"S": "2026-12-14T05:00:00"}, "weight": {"N": "10.50"}}
            ]
        }
        params = {
            "from": "2026-12-01",
            "to": "2026-12-31",
            "inclusive": "false",
            "timezone_offset": "8",
        }
        event = dict(self.event, queryStringParameters=params)
        response = get.handler(event, self.context)
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(
            json.loads(response["body"]),
            {"results": [["2026-12-13T21:00:00", "10.50"]]},
        )
        args = self.client.execute_statement.call_args.kwargs
        self.assertIn("datetime > ?", args["Statement"])
        self.assertNotIn("scooby", args["Statement"])
        self.assertEqual(
            args["Parameters"],
            [{"S": "scooby"}, {"S": params["from"]}, {"S": params["to"]}],
        )
        self.assertEqual(self.logs.getvalue(), "")

    def test_get_default_inclusive(self):
        self.client.execute_statement.return_value = {"Items": []}
        response = get.handler(
            dict(self.event, queryStringParameters=None), self.context
        )
        self.assertEqual(json.loads(response["body"]), {"results": []})
        self.assertIn(
            "datetime >= ?", self.client.execute_statement.call_args.kwargs["Statement"]
        )

    def test_bad_get_parameter_does_not_read(self):
        for field in ("timezone_offset", "limit"):
            event = dict(self.event, queryStringParameters={field: "bad"})
            self.assertEqual(get.handler(event, self.context)["statusCode"], 400)
        self.client.execute_statement.assert_not_called()

    def test_get_failure_is_logged_without_data(self):
        self.client.execute_statement.side_effect = ClientError(
            {"Error": {"Code": "InternalServerError", "Message": "private-details"}},
            "ExecuteStatement",
        )
        with self.assertRaises(ClientError):
            get.handler(self.event, self.context)
        entry = json.loads(self.logs.getvalue())
        self.assertEqual(entry["event"], "weight_read_failed")
        self.assertNotIn("private", self.logs.getvalue())
