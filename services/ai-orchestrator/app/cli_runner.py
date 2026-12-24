from __future__ import annotations

import json
import logging
import sys
from pathlib import Path
from typing import Any, Dict

# Ensure `app.*` imports resolve when executed directly as a script inside AI Studio container.
SERVICE_ROOT = Path(__file__).resolve().parent.parent
if str(SERVICE_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVICE_ROOT))

from app.config import load_config
from app.orchestrator.central_orchestrator import CentralOrchestrator, PipelineExecutionError
from app.schemas.agent_schemas import AnalysisInput

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(name)s] %(levelname)s: %(message)s",
    stream=sys.stderr,
)


def _write_ndjson(payload: Dict[str, Any]) -> None:
    sys.stdout.write(json.dumps(payload) + "\n")
    sys.stdout.flush()


def main() -> int:
    raw_input = sys.stdin.read().strip()
    if not raw_input:
        sys.stdout.write(json.dumps({"error": "Empty orchestrator input payload.", "statusCode": 400}))
        return 0

    stream_events = False
    try:
        payload = json.loads(raw_input)
        stream_events = bool(payload.get("streamEvents"))
        submission = AnalysisInput.from_dict(payload)
        cfg = load_config()
        orchestrator = CentralOrchestrator(cfg)

        if stream_events:
            report = orchestrator.run(submission, on_event=_write_ndjson)
            _write_ndjson({"type": "final_report", "report": report.to_contract_dict()})
        else:
            report = orchestrator.run(submission)
            sys.stdout.write(json.dumps(report.to_contract_dict()))
        return 0
    except PipelineExecutionError as exc:
        err_payload = {
            "error": str(exc),
            "statusCode": exc.status_code,
            "errorCode": exc.error_code,
            "requiresUpload": exc.requires_upload,
            "errorDetail": exc.error_detail,
            "agentExecutions": [rec.to_contract_dict() for rec in exc.executions],
        }
        if stream_events:
            _write_ndjson({"type": "error", **err_payload})
        else:
            sys.stdout.write(json.dumps(err_payload))
        return 0
    except Exception as exc:
        err_payload = {
            "error": f"Orchestrator error: {exc}",
            "statusCode": 500,
        }
        if stream_events:
            _write_ndjson({"type": "error", **err_payload})
        else:
            sys.stdout.write(json.dumps(err_payload))
        return 0


if __name__ == "__main__":
    raise SystemExit(main())
