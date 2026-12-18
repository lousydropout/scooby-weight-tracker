"""Private immutable files. The browser cannot choose a bucket or object key."""

import base64
import os
import re
from urllib.parse import quote

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

from helpers.access import reply


def storage():
    return boto3.client(
        "s3",
        region_name="us-west-2",
        config=Config(signature_version="s3v4", s3={"addressing_style": "virtual"}),
    )


def params(profile, digest):
    if not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError
    return {
        "Bucket": os.environ["SCOOBY_ORIGINALS"],
        "Key": f"originals/{profile}/{digest}",
    }


def checksum(digest):
    return base64.b64encode(bytes.fromhex(digest)).decode()


def details(value):
    name, size = value["filename"], value["size"]
    if (
        type(size) is not int
        or not 1 <= size <= 32 * 1024**2
        or not isinstance(name, str)
        or not 1 <= len(name) <= 255
        or re.search(r"[\x00-\x1f\x7f/\\]", name)
        or name in (".", "..")
    ):
        raise ValueError
    return {"filename": name, "size": size, "sha256": value["sha256"]}


def verified(profile, value):
    info = details(value)
    digest = info["sha256"]
    try:
        head = storage().head_object(**params(profile, digest), ChecksumMode="ENABLED")
    except ClientError as error:
        raise ValueError from error
    if head["ContentLength"] != info["size"] or head.get("ChecksumSHA256") != checksum(
        digest
    ):
        raise ValueError
    return info


def upload(profile, body):
    try:
        info = details(body)
        digest = info["sha256"]
        signed = storage().generate_presigned_url(
            "put_object",
            Params={
                **params(profile, digest),
                "ContentLength": info["size"],
                "ContentType": "application/octet-stream",
                "IfNoneMatch": "*",
                "ChecksumSHA256": checksum(digest),
            },
            ExpiresIn=300,
        )
        return reply(200, {"url": signed, "checksum": checksum(digest)})
    except (TypeError, ValueError, KeyError):
        return reply(400, {"message": "Check the original filename and file size."})


def download(profile, row, version):
    if (
        not row
        or "removedAt" in row
        or "original" not in row
        or str(row["version"]) != version
    ):
        return reply(404, {"message": "Original unavailable. Refresh photos."})
    info = row["original"]
    signed = storage().generate_presigned_url(
        "get_object",
        Params={
            **params(profile, info["sha256"]),
            "ResponseContentDisposition": "attachment; filename*=UTF-8''"
            + quote(info["filename"], safe=""),
            "ResponseContentType": "application/octet-stream",
            "ResponseCacheControl": "private, no-store",
        },
        ExpiresIn=120,
    )
    return reply(200, {"url": signed})
