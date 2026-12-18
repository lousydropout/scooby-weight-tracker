"""Exercise Cognito failure paths through the session endpoint without network access."""

import base64
import io
import json
import os
import unittest
from contextlib import redirect_stdout
from unittest.mock import Mock, patch

from botocore.exceptions import ClientError, EndpointConnectionError

from helpers import access

ORIGIN = "https://scooby.doingcloudstuff.com"
HEADERS = {
    "Origin": ORIGIN,
    "Content-Type": "application/json; charset=utf-8",
    "X-Scooby": "1",
}
VERIFY = {
    "action": "verify",
    "session": "challenge",
    "email": "test@example.org",
    "code": "654321",
}
START = {"action": "start", "email": "test@example.org"}
COOKIE = {"Cookie": "unrelated=ignore; __Host-scooby=old-secret"}


def failure(code):
    return ClientError({"Error": {"Code": code, "Message": "private-error"}}, "SignIn")


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, SCOOBY_CLIENT="test-client"))
        self.idp = Mock()
        self.enterContext(patch.object(access, "_idp", self.idp))

    def call(self, body, expected, headers=None, encoded=False):
        event = {"headers": {**HEADERS, **(headers or {})}, "body": json.dumps(body)}
        if encoded:
            event.update(
                isBase64Encoded=True,
                body=base64.b64encode(event["body"].encode()).decode(),
            )
        result = access.session(event, None)
        self.assertEqual(result["statusCode"], expected)
        self.assertIn("no-store", result["headers"]["Cache-Control"])
        for value in ["private-error", "old-secret", "654321", "test@example.org"]:
            self.assertNotIn(value, result["body"])
        return result

    def test_only_approved_json_origins(self):
        for k, v in [
            ("Origin", ""),
            ("Origin", ORIGIN + ".invalid"),
            ("X-Scooby", ""),
            ("X-Scooby", "yes"),
            ("Content-Type", "text/plain"),
        ]:
            with self.subTest(header=k, value=v):
                self.call(START, 403, {k: v})
        self.assertEqual(self.idp.mock_calls, [])

    def test_reject_invalid_session_payloads_before_contacting_provider(self):
        for bad in [
            [],
            {},
            {"action": "unknown"},
            dict(START, email="nobody"),
            dict(START, email=None),
            dict(START, email="x" * 254 + "@y"),
            dict(VERIFY, code=1234),
            dict(VERIFY, code="123"),
            dict(VERIFY, code="x001"),
            dict(VERIFY, code="0" * 11),
            dict(VERIFY, session=None),
            dict(VERIFY, pad="x" * 12000),
        ]:
            with self.subTest(data=str(bad)[:60]):
                self.call(bad, 400)
        self.assertFalse(self.idp.mock_calls)

    def test_base64_request_normalizes_email_and_accepts_www(self):
        self.idp.initiate_auth.return_value = {
            "Session": "opaque",
            "ChallengeName": "EMAIL_OTP",
        }
        res = self.call(
            dict(START, email=" Test@EXAMPLE.ORG "),
            200,
            {"Origin": "https://www.scooby.doingcloudstuff.com"},
            encoded=True,
        )
        self.assertEqual(json.loads(res["body"]), {"session": "opaque"})
        self.assertEqual(
            self.idp.initiate_auth.call_args.kwargs["AuthParameters"]["USERNAME"],
            START["email"],
        )

    def test_unexpected_challenge_stops_sign_in(self):
        self.idp.initiate_auth.return_value = {"ChallengeName": "PASSWORD"}
        self.call(START, 401)

    def test_expired_invalid_or_unknown_user_gives_generic_response(self):
        messages = set()
        for code in [
            "CodeMismatchException",
            "ExpiredCodeException",
            "NotAuthorizedException",
            "UserNotFoundException",
            "InvalidParameterException",
        ]:
            with self.subTest(code=code):
                self.idp.respond_to_auth_challenge.side_effect = failure(code)
                res = self.call(VERIFY, 401)
                self.assertNotIn("Set-Cookie", res["headers"])
                messages.add(res["body"])
        self.assertEqual(len(messages), 1)

    def test_throttled_challenge_is_retryable(self):
        for code in [
            "TooManyRequestsException",
            "LimitExceededException",
            "TooManyFailedAttemptsException",
        ]:
            self.idp.initiate_auth.side_effect = failure(code)
            res = self.call(START, 429)
            self.assertNotIn("Set-Cookie", res["headers"])

    def test_refresh_requires_cookie(self):
        self.call({"action": "refresh"}, 401)
        self.assertFalse(self.idp.mock_calls)

    def test_reused_or_revoked_refresh_token_expires_cookie(self):
        for code in ["RefreshTokenReuseException", "NotAuthorizedException"]:
            self.idp.get_tokens_from_refresh_token.side_effect = failure(code)
            res = self.call({"action": "refresh"}, 401, COOKIE)
            self.assertIn("Max-Age=0", res["headers"]["Set-Cookie"])

    def test_refuse_partial_tokens(self):
        for auth in [{}, {"AccessToken": "partial"}, {"RefreshToken": "partial"}]:
            self.idp.respond_to_auth_challenge.return_value = {
                "AuthenticationResult": auth
            }
            res = self.call(VERIFY, 401)
            self.assertNotIn("partial", res["body"])
            self.assertIn("Max-Age=0", res["headers"]["Set-Cookie"])

    def test_logout_without_session_is_idempotent(self):
        res = self.call({"action": "logout"}, 200)
        self.assertIn("Max-Age=0", res["headers"]["Set-Cookie"])
        self.idp.revoke_token.assert_not_called()

    def test_logout_clears_cookie_on_revocation_failure(self):
        self.idp.revoke_token.side_effect = failure("NotAuthorizedException")
        res = self.call({"action": "logout"}, 200, COOKIE)
        cookie = res["headers"]["Set-Cookie"]
        for flag in ("HttpOnly", "SameSite=Strict", "Secure", "Path=/", "Max-Age=0"):
            self.assertIn(flag, cookie)
        self.idp.revoke_token.assert_called_once_with(
            ClientId="test-client", Token="old-secret"
        )

    def test_network_and_provider_failures_sanitize_diagnostics(self):
        for exception in [
            failure("InternalErrorException"),
            EndpointConnectionError(endpoint_url="private-error"),
        ]:
            self.idp.respond_to_auth_challenge.side_effect = exception
            with redirect_stdout(io.StringIO()) as logs:
                res = self.call(VERIFY, 503)
            self.assertNotIn("Set-Cookie", res["headers"])
            self.assertEqual(
                json.loads(logs.getvalue()),
                {
                    "event": "session_unavailable",
                    "level": "ERROR",
                    "errorType": type(exception).__name__,
                    "requestId": None,
                },
            )

    def test_client_reuse(self):
        with (
            patch.object(access, "_idp", None),
            patch.object(access.boto3, "client") as factory,
        ):
            self.assertIs(access.idp(), access.idp())
            factory.assert_called_once()
            self.assertEqual(factory.call_args.args, ("cognito-idp",))
