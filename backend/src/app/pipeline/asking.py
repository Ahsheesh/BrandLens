"""Asking an AI one question after another for a check: pacing, cancelling and giving up early."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

from app.collection.retry import query_with_retry
from app.collection.types import QuotaExhausted, SamplingParams
from app.pipeline.runner import GIVE_UP_AFTER_CONSECUTIVE_FAILURES, _short_error

ProgressFn = Callable[[str, int, int], None]

MIN_ANSWERED_SHARE = 0.5  # below this a check is saved but marked partial


@dataclass(frozen=True)
class Ask:
    status: str  # shown while it waits
    text: str
    asker: Any  # what `query_with_retry` drives; sends the request through the request log


def ask_in_turn(asks: Sequence[Ask], progress: ProgressFn) -> tuple[list[tuple[int, Any]], int, str | None]:
    """(answers with the position of their question, failed requests, why it stopped before the
    last question or None). `progress` may raise to cancel; that is passed on."""
    answers: list[tuple[int, Any]] = []
    failed = in_a_row = 0
    for done, ask in enumerate(asks):
        status = [ask.status]

        def should_stop(status: list[str] = status, done: int = done) -> bool:
            progress(status[0], done, len(asks))  # raises when the check was cancelled
            return False

        def on_wait(_seconds: float, reason: str, status: list[str] = status, ask: Ask = ask) -> None:
            status[0] = f"{ask.status} ({reason})"

        try:
            answer = query_with_retry(ask.asker, ask.text, SamplingParams(), should_stop=should_stop, on_wait=on_wait)
        except Exception as exc:
            if getattr(exc, "discard_answers", False):  # cancelled
                raise
            failed += 1
            in_a_row += 1
            if isinstance(exc, QuotaExhausted) or in_a_row >= GIVE_UP_AFTER_CONSECUTIVE_FAILURES:
                return answers, failed, _short_error(exc)
            continue
        in_a_row = 0
        answers.append((done, answer))
    return answers, failed, None
