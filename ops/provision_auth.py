"""Create a private, invitation-only Cognito pool. No emails are sent during setup."""

import argparse
import json
from pathlib import Path

import boto3

args = argparse.ArgumentParser()
args.add_argument(
    "members", type=Path, help="Private JSON array of approved email addresses"
)
args.add_argument("state", type=Path, help="Private file to keep pool and client IDs")
args.add_argument("--account", required=True)
opts = args.parse_args()
region = "us-west-2"
session = boto3.Session(profile_name="default", region_name=region)
if session.client("sts").get_caller_identity()["Account"] != opts.account:
    raise SystemExit("Unexpected account")
members = [v.lower().strip() for v in json.loads(opts.members.read_text())]
assert (
    members
    and all(x.count("@") == 1 for x in members)
    and len(set(members)) == len(members)
)
c = session.client("cognito-idp")
state = json.loads(opts.state.read_text()) if opts.state.exists() else {}


def save():
    opts.state.write_text(json.dumps(state, indent=2))
    opts.state.chmod(0o600)


if not state:
    name = "scooby-private"
    if any(x["Name"] == name for x in c.list_user_pools(MaxResults=60)["UserPools"]):
        raise SystemExit(
            "Pool already exists. Recover its state file before continuing."
        )
    pool = c.create_user_pool(
        PoolName=name,
        UserPoolTier="ESSENTIALS",
        UsernameAttributes=["email"],
        UsernameConfiguration={"CaseSensitive": False},
        AutoVerifiedAttributes=["email"],
        MfaConfiguration="OFF",
        EmailConfiguration={"EmailSendingAccount": "COGNITO_DEFAULT"},
        Policies={
            "SignInPolicy": {"AllowedFirstAuthFactors": ["PASSWORD", "EMAIL_OTP"]}
        },
        AdminCreateUserConfig={"AllowAdminCreateUserOnly": True},
        AccountRecoverySetting={
            "RecoveryMechanisms": [{"Priority": 1, "Name": "admin_only"}]
        },
        UserPoolTags={"Application": "scooby"},
    )["UserPool"]
    state["pool"] = pool["Id"]
    save()
pool = state["pool"]
if not state.get("client"):
    res = c.create_user_pool_client(
        UserPoolId=pool,
        ClientName="scooby-pwa",
        GenerateSecret=False,
        ExplicitAuthFlows=["ALLOW_USER_AUTH"],
        AuthSessionValidity=5,
        AccessTokenValidity=15,
        IdTokenValidity=15,
        RefreshTokenValidity=60,
        TokenValidityUnits={
            "AccessToken": "minutes",
            "IdToken": "minutes",
            "RefreshToken": "days",
        },
        RefreshTokenRotation={"Feature": "ENABLED", "RetryGracePeriodSeconds": 30},
        EnableTokenRevocation=True,
        PreventUserExistenceErrors="ENABLED",
        ReadAttributes=["email", "email_verified"],
        WriteAttributes=["name"],
    )["UserPoolClient"]
    state["client"] = res["ClientId"]
    save()
subjects = []
for email in members:
    try:
        user = c.admin_get_user(UserPoolId=pool, Username=email)
    except c.exceptions.UserNotFoundException:
        c.admin_create_user(
            UserPoolId=pool,
            Username=email,
            MessageAction="SUPPRESS",
            UserAttributes=[{"Name": "email", "Value": email}],
        )
        user = c.admin_get_user(UserPoolId=pool, Username=email)
    attrs = {x["Name"]: x["Value"] for x in user["UserAttributes"]}
    assert (
        user["Enabled"]
        and attrs["email"] == email
        and user["UserStatus"] == "CONFIRMED"
    )
    subjects.append(attrs["sub"])
state["subs"] = subjects
save()
print(len(subjects), "confirmed accounts, public signup disabled")
