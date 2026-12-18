"""Verify a point-in-time recovery in isolation. Never switch production traffic."""
import argparse
import hashlib
import re
import time
from contextlib import closing
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import boto3

REGION = "us-west-2"
SOURCE = "ScoobyTable"
BUCKET = "scooby-originals-doingcloudstuff-us-west-2"
PREFIX = "ScoobyRestoreCheck-"


class VerificationError(RuntimeError):
    pass


def require(condition, message):
    if not condition:
        raise VerificationError(message)


def snapshot(db, table):
    rows = {}
    for page in db.get_paginator("scan").paginate(TableName=table, ConsistentRead=True):
        for item in page["Items"]:
            key = item["name"]["S"], item["datetime"]["S"]
            require(key not in rows, "Inconsistent scan. Repeat in a quiet window.")
            rows[key] = item
    require(rows, "Empty reference or restore.")
    return rows


def original_key(partition, digest):
    if partition == "scooby":
        profile = partition
    elif re.fullmatch("person#(vincent|jackie|fiona)", partition):
        profile = partition.split("#")[1]
    elif re.fullmatch("pet#[0-9a-f-]{36}", partition):
        profile = partition.replace("#", "-")
    else:
        raise VerificationError("Unknown album profile.")
    require(re.fullmatch("[a-f0-9]{64}", digest), "Invalid original reference.")
    return f"originals/{profile}/{digest}"


def verify(reference, restored, storage, account):
    # Raw DynamoDB attributes include version markers, deleted items, paired
    # readings, JPEGs and thumbnails. Do not log values on a mismatch.
    require(reference and reference == restored, "Restored keys or values differ.")
    checked = set()
    for (name, stamp), row in restored.items():
        if not name.startswith("album#"):
            continue
        partition = name.removeprefix("album#")
        image = restored.get(("image#" + partition, stamp), {})
        require(all(image.get(k, {}).get("B") for k in ("jpeg", "thumb")),
                "Missing album image or thumbnail.")
        if "original" not in row:
            continue
        original = row["original"]["M"]
        digest = original["sha256"]["S"]
        key = original_key(partition, digest)
        size = int(original["size"]["N"])
        if (key, size) in checked:
            continue
        blob = storage.get_object(Bucket=BUCKET, Key=key, ExpectedBucketOwner=account)
        with closing(blob["Body"]) as body:
            require(blob["ContentLength"] == size and size > 0, "Original size mismatch.")
            require(hashlib.file_digest(body, "sha256").hexdigest() == digest,
                    "Original content mismatch.")
        checked.add((key, size))
    return len(restored), len(checked)


def protected(db, arn, source_id):
    table = db.describe_table(TableName=SOURCE)["Table"]
    require(table["TableArn"] == arn and table["TableId"] == source_id
            and table["TableStatus"] == "ACTIVE" and table["DeletionProtectionEnabled"],
            "Production identity or deletion protection changed.")
    status = db.describe_continuous_backups(TableName=SOURCE)
    recovery = status["ContinuousBackupsDescription"]["PointInTimeRecoveryDescription"]
    require(recovery["PointInTimeRecoveryStatus"] == "ENABLED"
            and recovery["RecoveryPeriodInDays"] == 35, "Recovery protection changed.")
    return recovery


def drill(db, storage, account, source_id):
    arn = f"arn:aws:dynamodb:{REGION}:{account}:table/{SOURCE}"
    protected(db, arn, source_id)
    reference = snapshot(db, SOURCE)
    # Strongly consistent scans do not provide snapshot isolation. Bracket a
    # fixed restore time with two scans, rejecting a moving baseline.
    point = datetime.now(UTC).replace(microsecond=0) + timedelta(seconds=2)
    for _ in range(90):
        window = protected(db, arn, source_id)
        if window["EarliestRestorableDateTime"] <= point <= window["LatestRestorableDateTime"]:
            break
        time.sleep(10)
    else:
        raise VerificationError("Restore point unavailable. No restore started.")
    require(snapshot(db, SOURCE) == reference, "Data changed. Retry in a quiet window.")
    target = PREFIX + uuid4().hex
    print("Isolated target", target, flush=True)
    created = db.restore_table_to_point_in_time(
        SourceTableArn=arn, TargetTableName=target, RestoreDateTime=point,
        BillingModeOverride="PAY_PER_REQUEST"
    )["TableDescription"]
    target_arn = arn.removesuffix(SOURCE) + target
    target_id = created["TableId"]
    require(created["TableArn"] == target_arn and target_id and target_id != source_id,
            "Unexpected restore identity. Inspect manually.")
    db.get_waiter("table_exists").wait(TableName=target, WaiterConfig={"Delay": 10, "MaxAttempts": 180})

    def check_target():
        current = db.describe_table(TableName=target)["Table"]
        summary = current.get("RestoreSummary", {})
        require(current["TableName"] == target != SOURCE and current["TableStatus"] == "ACTIVE"
                and current["TableArn"] == target_arn and current["TableId"] == target_id
                and summary.get("SourceTableArn") == arn and summary.get("RestoreInProgress") is False,
                "Cannot verify temporary table ownership. Inspect manually.")

    check_target()
    try:
        return verify(reference, snapshot(db, target), storage, account)
    finally:
        check_target()
        db.delete_table(TableName=target)
        db.get_waiter("table_not_exists").wait(TableName=target, WaiterConfig={"Delay": 5, "MaxAttempts": 120})
        protected(db, arn, source_id)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live-drill", required=True, action="store_true")
    parser.add_argument("--expected-account", required=True)
    parser.add_argument("--source-table-id", required=True)
    args = parser.parse_args()
    session = boto3.Session(profile_name="default", region_name=REGION)
    account = session.client("sts").get_caller_identity()["Account"]
    require(account == args.expected_account, "Wrong AWS account.")
    resource = session.client("cloudformation").describe_stack_resource(
        StackName="ScoobyApi", LogicalResourceId="Weights"
    )["StackResourceDetail"]
    require(resource["PhysicalResourceId"] == SOURCE, "Stack table mismatch.")
    rows, files = drill(session.client("dynamodb"), session.client("s3"), account, args.source_table_id)
    print(f"Verified {rows} rows and {files} distinct originals. Temporary table removed.")


if __name__ == "__main__":
    main()
