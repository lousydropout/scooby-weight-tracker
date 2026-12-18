"""Mock credentials, synthetic rows and Moto only. No live AWS operations."""
import hashlib
import unittest
from copy import deepcopy
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock, patch

import boto3
from moto import mock_aws

from ops import restore_drill as recovery

ACCOUNT = "123456789012"
SOURCE = recovery.SOURCE
ARN = f"arn:aws:dynamodb:{recovery.REGION}:{ACCOUNT}:table/{SOURCE}"
FILE = b"synthetic original"
DIGEST = hashlib.sha256(FILE).hexdigest()
KEY = f"originals/scooby/{DIGEST}"


def example():
    rows = [
        ("scooby", "time", {"weight": {"N": "32"}}),
        ("person#vincent", "time", {"weight": {"N": "150"}}),
        ("album#scooby", "picture", {"original": {"M": {
            "sha256": {"S": DIGEST}, "size": {"N": str(len(FILE))}}}}),
        ("image#scooby", "picture", {"thumb": {"B": b"thumb"}, "jpeg": {"B": b"image"}}),
    ]
    return {(name, stamp): {"name": {"S": name}, "datetime": {"S": stamp}, **attrs}
            for name, stamp, attrs in rows}


@mock_aws
class RestoreData(unittest.TestCase):
    def setUp(self):
        self.db = boto3.client("dynamodb", region_name=recovery.REGION)
        self.s3 = boto3.client("s3", region_name=recovery.REGION)
        self.s3.create_bucket(Bucket=recovery.BUCKET,
                              CreateBucketConfiguration={"LocationConstraint": recovery.REGION})
        self.s3.put_object(Bucket=recovery.BUCKET, Key=KEY, Body=FILE)
        self.rows = example()

    def test_round_trip_backup_restores_binary_images_and_pair(self):
        self.db.create_table(
            TableName=SOURCE, BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in ("name", "datetime")],
            KeySchema=[{"AttributeName": "name", "KeyType": "HASH"},
                       {"AttributeName": "datetime", "KeyType": "RANGE"}])
        for row in self.rows.values():
            self.db.put_item(TableName=SOURCE, Item=row)
        backup = self.db.create_backup(TableName=SOURCE, BackupName="Synthetic")
        self.db.restore_table_from_backup(
            TargetTableName="Isolated", BackupArn=backup["BackupDetails"]["BackupArn"])
        restored = recovery.snapshot(self.db, "Isolated")
        self.assertEqual(recovery.verify(self.rows, restored, self.s3, ACCOUNT), (4, 1))

    def test_missing_pair_changed_pixels_and_orphaned_album_fail_closed(self):
        changed = deepcopy(self.rows)
        changed[("image#scooby", "picture")]["jpeg"]["B"] = b"other"
        with self.assertRaises(recovery.VerificationError):
            recovery.verify(self.rows, changed, self.s3, ACCOUNT)
        changed = deepcopy(self.rows)
        del changed[("person#vincent", "time")]
        with self.assertRaises(recovery.VerificationError):
            recovery.verify(self.rows, changed, self.s3, ACCOUNT)
        del self.rows[("image#scooby", "picture")]
        with self.assertRaises(recovery.VerificationError):
            recovery.verify(self.rows, self.rows, self.s3, ACCOUNT)

    def test_corrupted_objects_even_at_same_size(self):
        for data in [b"short", b"x" * len(FILE)]:
            self.s3.put_object(Bucket=recovery.BUCKET, Key=KEY, Body=data)
            with self.assertRaises(recovery.VerificationError):
                recovery.verify(self.rows, self.rows, self.s3, ACCOUNT)

    def test_key_scope(self):
        self.assertEqual(recovery.original_key("person#jackie", DIGEST), f"originals/jackie/{DIGEST}")
        uuid = "12345678-1234-1234-1234-123456789012"
        self.assertEqual(recovery.original_key("pet#" + uuid, DIGEST), f"originals/pet-{uuid}/{DIGEST}")
        for p, digest in [("other", DIGEST), ("scooby", "../bad")]:
            with self.assertRaises(recovery.VerificationError):
                recovery.original_key(p, digest)


class RestoreControls(unittest.TestCase):
    def setUp(self):
        self.db = Mock()
        self.source = dict(TableId="source", TableName=SOURCE, TableArn=ARN,
                           TableStatus="ACTIVE", DeletionProtectionEnabled=True)
        self.temp = {}
        def create(**kwargs):
            self.assertEqual(kwargs["SourceTableArn"], ARN)
            name = kwargs["TargetTableName"]
            self.assertTrue(name.startswith(recovery.PREFIX))
            self.temp.update(TableId="target", TableName=name, TableStatus="ACTIVE",
                             TableArn=ARN.removesuffix(SOURCE) + name,
                             RestoreSummary=dict(SourceTableArn=ARN, RestoreInProgress=False))
            return {"TableDescription": deepcopy(self.temp)}
        self.db.restore_table_to_point_in_time.side_effect = create
        self.db.describe_table.side_effect = lambda TableName: {
            "Table": self.source if TableName == SOURCE else self.temp}
        now = datetime.now(UTC)
        self.window = dict(PointInTimeRecoveryStatus="ENABLED", RecoveryPeriodInDays=35,
                           EarliestRestorableDateTime=now-timedelta(days=1),
                           LatestRestorableDateTime=now+timedelta(minutes=1))
        self.db.describe_continuous_backups.return_value = {
            "ContinuousBackupsDescription": {"PointInTimeRecoveryDescription": self.window}}
        self.pages = self.db.get_paginator.return_value
        self.row = example()[("scooby", "time")]
        self.pages.paginate.return_value = [{"Items": []}, {"Items": [self.row]}]

    def run_drill(self):
        return recovery.drill(self.db, Mock(), ACCOUNT, "source")

    def test_scans_all_pages_and_deletes_only_owned_copy(self):
        self.assertEqual(self.run_drill(), (1, 0))
        self.db.delete_table.assert_called_once_with(TableName=self.temp["TableName"])
        self.db.get_waiter.assert_called_with("table_not_exists")
        self.assertEqual(self.db.describe_continuous_backups.call_count, 3)

    def test_wrong_source_and_disabled_protection_prevent_restore(self):
        for attr, value in [("TableId", "wrong"), ("DeletionProtectionEnabled", False)]:
            with patch.dict(self.source, {attr: value}), self.assertRaises(recovery.VerificationError):
                self.run_drill()
        with patch.dict(self.window, RecoveryPeriodInDays=1), self.assertRaises(recovery.VerificationError):
            self.run_drill()
        self.db.restore_table_to_point_in_time.assert_not_called()
        self.db.delete_table.assert_not_called()

    def test_failure_during_comparison_still_cleans_up(self):
        page = self.pages.paginate.return_value
        self.pages.paginate.side_effect = [page, page, RuntimeError("scan failure")]
        with self.assertRaisesRegex(RuntimeError, "scan failure"):
            self.run_drill()
        self.db.delete_table.assert_called_once_with(TableName=self.temp["TableName"])

    def test_identity_change_before_cleanup_prevents_delete(self):
        def scan(**kwargs):
            if kwargs["TableName"] != SOURCE:
                self.temp["TableId"] = "replaced"
            return [{"Items": [self.row]}]
        self.pages.paginate.side_effect = scan
        with self.assertRaises(recovery.VerificationError):
            self.run_drill()
        self.db.delete_table.assert_not_called()

    def test_moving_reference_aborts_before_restore(self):
        self.pages.paginate.side_effect = [self.pages.paginate.return_value,
                                          [{"Items": [example()[("person#vincent", "time")]]}]]
        with self.assertRaisesRegex(recovery.VerificationError, "Data changed"):
            self.run_drill()
        self.db.restore_table_to_point_in_time.assert_not_called()
