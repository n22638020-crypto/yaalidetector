from __future__ import annotations

import logging
import time
from abc import ABC, abstractmethod
from typing import Any, Dict, Generic, Tuple, TypeVar

from app.schemas.agent_schemas import AgentExecutionRecord
from app.services.gemini_client import GeminiClientError, GeminiRestClient

logger = logging.getLogger("yali.agents")

TInput = TypeVar("TInput")
TOutput = TypeVar("TOutput")


class BaseVerificationAgent(ABC, Generic[TInput, TOutput]):
    """Base abstraction for every Yali Detector specialized agent."""

    agent_name: str = "BASE_AGENT"
    sequence_order: int = 0

    def __init__(
        self,
        gemini_client: GeminiRestClient,
        max_retries: int = 1,
        retry_backoff_seconds: float = 0.8,
    ):
        self.gemini_client = gemini_client
        self.max_retries = max(0, max_retries)
        self.retry_backoff_seconds = retry_backoff_seconds

    @abstractmethod
    def run_once(self, agent_input: TInput) -> TOutput:
        """Execute a single pass of the agent."""

    @abstractmethod
    def summarize_input(self, agent_input: TInput) -> Dict[str, Any]:
        """Return safe, non-secret summary dictionary for audit telemetry."""

    @abstractmethod
    def serialize_output(self, output: TOutput) -> Dict[str, Any]:
        """Serialize structured output for DB logging."""

    def execute(self, agent_input: TInput) -> Tuple[TOutput, AgentExecutionRecord]:
        started = time.monotonic()
        retries = 0
        last_error: Exception | None = None
        safe_input = self.summarize_input(agent_input)

        for attempt in range(self.max_retries + 1):
            try:
                result = self.run_once(agent_input)
                latency_ms = int((time.monotonic() - started) * 1000)
                record = AgentExecutionRecord(
                    agent_name=self.agent_name,
                    sequence_order=self.sequence_order,
                    status="RETRIED" if retries > 0 else "OK",
                    latency_ms=latency_ms,
                    retry_count=retries,
                    input_payload=safe_input,
                    output_payload=self.serialize_output(result),
                )
                logger.info(
                    "Agent %s (#%d) completed in %dms (retries=%d)",
                    self.agent_name,
                    self.sequence_order,
                    latency_ms,
                    retries,
                )
                return result, record
            except GeminiClientError as exc:
                last_error = exc
                if not exc.retryable or attempt >= self.max_retries:
                    break
                retries += 1
                time.sleep(self.retry_backoff_seconds * retries)
            except Exception as exc:
                last_error = exc
                if attempt >= self.max_retries:
                    break
                retries += 1
                time.sleep(self.retry_backoff_seconds * retries)

        latency_ms = int((time.monotonic() - started) * 1000)
        error_msg = str(last_error) if last_error else "Unknown agent execution failure."
        failed_record = AgentExecutionRecord(
            agent_name=self.agent_name,
            sequence_order=self.sequence_order,
            status="FAILED",
            latency_ms=latency_ms,
            retry_count=retries,
            input_payload=safe_input,
            output_payload=None,
            error_message=error_msg,
        )
        logger.error("Agent %s failed after %dms: %s", self.agent_name, latency_ms, error_msg)
        raise AgentExecutionException(error_msg, failed_record) from last_error


class AgentExecutionException(RuntimeError):
    def __init__(self, message: str, record: AgentExecutionRecord):
        super().__init__(message)
        self.record = record
