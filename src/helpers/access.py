"""Only API Gateway supplies authorizer claims. Fail closed on missing configuration."""

import base64
import json
import os
from http.cookies import SimpleCookie

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from helpers.diagnostics import log_issue

ORIGINS = {
    "https://scooby.doingcloudstuff.com",
    "https://www.scooby.doingcloudstuff.com",
}
COOKIE = "__Host-scooby"
_idp = None


def reply(status, data, cookie=None):
    headers = {"content-type": "application/json", "Cache-Control": "private, no-store"}
    if cookie is not None:
        ttl = 60 * 86400 if cookie else 0
        headers["Set-Cookie"] = (
            f"{COOKIE}={cookie}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age={ttl}"
        )
    return {
        "statusCode": status,
        "headers": headers,
        "body": json.dumps(data, separators=(",", ":")),
    }


def permitted(event):
    auth = (event.get("requestContext") or {}).get("authorizer") or {}
    claims = (auth.get("jwt") or auth).get("claims") or {}
    pool = os.environ.get("SCOOBY_POOL")
    client = os.environ.get("SCOOBY_CLIENT")
    return bool(
        pool
        and client
        and claims.get("token_use") == "access"
        and claims.get("client_id") == client
        and claims.get("iss") == f"https://cognito-idp.us-west-2.amazonaws.com/{pool}"
        and claims.get("sub") in os.environ.get("SCOOBY_SUBS", "").split(",")
        and claims.get("sub")
    )


def parse_body(event, limit=12000):
    raw = event.get("body") or ""
    if not isinstance(raw, str) or len(raw) > limit:
        raise ValueError
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw, validate=True)
    obj = json.loads(raw)
    if not isinstance(obj, dict):
        raise TypeError
    return obj


def idp():
    global _idp
    if _idp is None:
        _idp = boto3.client(
            "cognito-idp",
            region_name="us-west-2",
            config=Config(
                connect_timeout=2, read_timeout=5, retries={"total_max_attempts": 1}
            ),
        )
    return _idp


def session(event, context):
    headers = {k.lower(): v for k, v in (event.get("headers") or {}).items()}
    if (
        headers.get("origin") not in ORIGINS
        or headers.get("x-scooby") != "1"
        or headers.get("content-type", "").split(";")[0] != "application/json"
    ):
        return reply(403, {"message": "Use the Scooby app to sign in."})
    client = os.environ["SCOOBY_CLIENT"]
    action = None
    try:
        body = parse_body(event)
        action = body.get("action")
        if action in ("refresh", "logout"):
            cookie = SimpleCookie()
            cookie.load(headers.get("cookie", ""))
            token = cookie[COOKIE].value if COOKIE in cookie else None
            if action == "logout":
                if token:
                    idp().revoke_token(ClientId=client, Token=token)
                return reply(200, {}, cookie="")
            if not token:
                return reply(401, {"message": "Sign in to continue."})
            auth = (
                idp()
                .get_tokens_from_refresh_token(ClientId=client, RefreshToken=token)
                .get("AuthenticationResult", {})
            )
        elif action in ("start", "verify"):
            email = body.get("email")
            if not isinstance(email, str) or "@" not in email or len(email) > 254:
                raise ValueError
            email = email.strip().lower()
            if action == "start":
                challenge = idp().initiate_auth(
                    ClientId=client,
                    AuthFlow="USER_AUTH",
                    AuthParameters={
                        "USERNAME": email,
                        "PREFERRED_CHALLENGE": "EMAIL_OTP",
                    },
                )
                if challenge.get("ChallengeName") != "EMAIL_OTP":
                    return reply(
                        401,
                        {
                            "message": "Could not send a sign-in code. Check the email address."
                        },
                    )
                return reply(200, {"session": challenge["Session"]})
            code = body.get("code")
            if (
                not isinstance(code, str)
                or not code.isdigit()
                or not 4 <= len(code) <= 10
                or not isinstance(body.get("session"), str)
            ):
                raise ValueError
            result = idp().respond_to_auth_challenge(
                ClientId=client,
                ChallengeName="EMAIL_OTP",
                Session=body["session"],
                ChallengeResponses={"USERNAME": email, "EMAIL_OTP_CODE": code},
            )
            auth = result.get("AuthenticationResult", {})
        else:
            raise ValueError
        if not auth.get("AccessToken") or not auth.get("RefreshToken"):
            return reply(
                401, {"message": "Request a fresh code to sign in."}, cookie=""
            )
        return reply(
            200,
            {"token": auth["AccessToken"], "expiresIn": auth["ExpiresIn"]},
            cookie=auth["RefreshToken"],
        )
    except (ValueError, TypeError):
        return reply(400, {"message": "Check the sign-in details."})
    except (ClientError, BotoCoreError) as exc:
        code = (
            exc.response.get("Error", {}).get("Code")
            if isinstance(exc, ClientError)
            else None
        )
        if action == "logout":
            return reply(200, {}, cookie="")
        if code in (
            "TooManyRequestsException",
            "LimitExceededException",
            "TooManyFailedAttemptsException",
        ):
            return reply(
                429, {"message": "Please wait a few minutes before trying again."}
            )
        if code in (
            "CodeMismatchException",
            "ExpiredCodeException",
            "NotAuthorizedException",
            "UserNotFoundException",
            "InvalidParameterException",
            "RefreshTokenReuseException",
        ):
            return reply(
                401,
                {
                    "message": "Sign-in failed. Check your email or request another code."
                },
                cookie="" if action == "refresh" else None,
            )
        log_issue(context, "session_unavailable", exc)
        return reply(
            503, {"message": "Sign-in is temporarily unavailable. Try again shortly."}
        )
