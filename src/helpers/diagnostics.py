import json


def log_issue(context, event: str, error: Exception | None = None) -> None:
    """Log only diagnostic fields, never request headers, payloads or table rows."""
    entry = {
        "level": "ERROR" if error else "WARN",
        "event": event,
        "requestId": getattr(context, "aws_request_id", None),
    }
    if error:
        entry["errorType"] = type(error).__name__
    print(json.dumps(entry))
