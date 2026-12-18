"""Serve the built PWA on loopback. Only Cognito and AWS infrastructure are simulated."""

import json
import os
import sys
from contextlib import suppress
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlsplit
from uuid import uuid4

import boto3
from botocore.exceptions import ClientError
from moto import mock_aws

ROOT = Path(__file__).resolve().parents[1]
HOST = "127.0.0.1"
PORT = 4281
ORIGIN = f"http://{HOST}:{PORT}"
sys.path.insert(0, str(ROOT.parent / "src"))


class FakeCognito:
    def initiate_auth(self, **kwargs):
        return {"Session": "local-challenge", "ChallengeName": "EMAIL_OTP"}

    def respond_to_auth_challenge(self, ChallengeResponses, **kwargs):
        if ChallengeResponses["EMAIL_OTP_CODE"] != "123456":
            raise ClientError({"Error": {"Code": "CodeMismatchException"}}, "verify")
        return {
            "AuthenticationResult": {
                "AccessToken": "test-access",
                "RefreshToken": "test-refresh",
                "ExpiresIn": 900,
            }
        }

    def get_tokens_from_refresh_token(self, RefreshToken, **kwargs):
        if RefreshToken != "test-refresh":
            raise ClientError({"Error": {"Code": "NotAuthorizedException"}}, "refresh")
        return self.respond_to_auth_challenge({"EMAIL_OTP_CODE": "123456"})

    def revoke_token(self, **kwargs):
        pass


def reset():
    # A fresh, randomly named Moto table, with no destructive operations.
    table = boto3.resource("dynamodb").create_table(
        TableName="ScoobyTest-" + str(uuid4()),
        KeySchema=[
            {"AttributeName": "name", "KeyType": "HASH"},
            {"AttributeName": "datetime", "KeyType": "RANGE"},
        ],
        AttributeDefinitions=[
            {"AttributeName": key, "AttributeType": "S"} for key in ("name", "datetime")
        ],
        BillingMode="PAY_PER_REQUEST",
    )
    get.TABLE_NAME = table.name
    post.SCOOBY_TABLE = table


class Site(SimpleHTTPRequestHandler):
    def respond(self, code, body="{}", headers=None):
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        cookie = (headers or {}).get("Set-Cookie")
        if cookie:
            # The test server is HTTP only. Keep the production cookie assertions in test_sessions.py.
            self.send_header("Set-Cookie", cookie.replace("Secure; ", ""))
        self.end_headers()
        # Navigating away from a photo can cancel a thumbnail request.
        with suppress(BrokenPipeError, ConnectionResetError):
            self.wfile.write(body.encode())

    def api(self):
        url = urlsplit(self.path)
        name = url.path.split("/")[-1]
        event = {
            "pathParameters": {"name": name},
            "queryStringParameters": dict(parse_qsl(url.query)),
            "headers": dict(self.headers),
            "body": self.rfile.read(
                int(self.headers.get("Content-Length", 0))
            ).decode(),
        }
        if url.path == "/mock/auth/session" and self.command == "POST":
            event.update(path="/auth/session")
        elif self.headers.get("Authorization") == "Bearer test-access":
            event["requestContext"] = {
                "authorizer": {
                    "jwt": {
                        "claims": {
                            "sub": "test-member",
                            "token_use": "access",
                            "client_id": "test-client",
                            "iss": "https://cognito-idp.us-west-2.amazonaws.com/test-pool",
                        }
                    }
                }
            }
        else:
            return self.respond(401)
        result = (get if self.command == "GET" else post).handler(event, None)
        self.respond(result["statusCode"], result["body"], result.get("headers"))

    def do_POST(self):
        if self.path == "/__test/reset" and self.headers.get("X-Test-Reset") == "1":
            reset()
            return self.respond(200)
        if self.path.startswith("/mock/"):
            return self.api()
        self.respond(404)

    def do_GET(self):
        if self.path == "/__test/ready":
            return self.respond(200)
        if self.path.startswith("/mock/"):
            return self.api()
        return super().do_GET()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    for name in list(os.environ):
        if name.startswith("AWS_"):
            del os.environ[name]
    os.environ.update(
        AWS_DEFAULT_REGION="us-west-2",
        AWS_ACCESS_KEY_ID="testing",
        AWS_SECRET_ACCESS_KEY="testing",
        AWS_EC2_METADATA_DISABLED="true",
        SCOOBY_POOL="test-pool",
        SCOOBY_CLIENT="test-client",
        SCOOBY_SUBS="test-member",
        SCOOBY_PROFILES=json.dumps({"test-member": "vincent"}),
    )
    with mock_aws():
        import get
        import post
        from helpers import access

        access.ORIGINS = {ORIGIN}
        access.COOKIE = "scooby-local"
        access._idp = FakeCognito()
        reset()
        dist = ROOT / ".e2e-dist"
        scripts = b"".join(p.read_bytes() for p in (dist / "assets").glob("*.js"))
        if b"/mock" not in scripts or b"weights-api.doingcloudstuff.com" in scripts:
            raise RuntimeError("Refusing to serve a build connected to the live API.")
        ThreadingHTTPServer(
            (HOST, PORT), partial(Site, directory=str(dist))
        ).serve_forever()
