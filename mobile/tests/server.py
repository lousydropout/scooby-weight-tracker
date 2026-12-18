"""Loopback-only device QA using the same in-memory AWS fixtures as web/e2e."""

import json
import os
import sys
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from http.server import ThreadingHTTPServer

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
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "web/e2e"))
import server as web
from moto import mock_aws

cognito = web.FakeCognito()


class Device(web.Site):
    def do_GET(self):
        if self.path.startswith("/mock/"):
            return self.api()
        self.respond(404)

    def do_POST(self):
        if self.path.startswith("/mock/"):
            return self.api()
        if self.path != "/cognito":
            return self.respond(404)
        op = self.headers.get("X-Amz-Target", "").split(".")[-1]
        args = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        methods = {
            "InitiateAuth": cognito.initiate_auth,
            "RespondToAuthChallenge": cognito.respond_to_auth_challenge,
            "GetTokensFromRefreshToken": cognito.get_tokens_from_refresh_token,
            "RevokeToken": cognito.revoke_token,
        }
        try:
            result = methods[op](**args)
            self.respond(200, json.dumps(result or {}))
        except web.ClientError as e:
            self.respond(400, json.dumps({"__type": e.response["Error"]["Code"]}))


if __name__ == "__main__":
    with mock_aws():
        import get
        import post

        web.get, web.post = get, post
        web.reset()
        for tracker, weights in [
            (
                "scooby",
                [
                    26.1,
                    26.5,
                    26.3,
                    26.8,
                    26.7,
                    27.3,
                    27.1,
                    27.2,
                    27.6,
                    27.4,
                    27.8,
                    28.2,
                ],
            ),
            (
                "person#vincent",
                [
                    163.2,
                    161.8,
                    162.1,
                    161.3,
                    161.2,
                    160.7,
                    161.2,
                    160.5,
                    160.8,
                    159.9,
                    160.2,
                    159.6,
                ],
            ),
        ]:
            for i, weight in enumerate(weights):
                stamp = (
                    (
                        datetime.now(UTC)
                        - timedelta(days=(len(weights) - 1 - i) * 6, minutes=75)
                    )
                    .replace(tzinfo=None)
                    .isoformat(timespec="microseconds")
                )
                post.SCOOBY_TABLE.put_item(
                    Item={
                        "name": tracker,
                        "datetime": stamp,
                        "weight": Decimal(str(weight)),
                        "version": 1,
                        "note": {
                            11: "After our morning walk",
                            9: "Before breakfast",
                        }.get(i, ""),
                    }
                )
        with ThreadingHTTPServer(
            ("127.0.0.1", int(os.environ.get("SCOOBY_QA_PORT", "4282"))), Device
        ) as server:
            print(server.server_port, flush=True)
            server.serve_forever()
