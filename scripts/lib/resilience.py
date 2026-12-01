"""Item 2 — Persisted Circuit Breaker and Median-Based Cross-Source Outlier Rejection."""
from __future__ import annotations

import json
import statistics
import time
from pathlib import Path
from typing import Any


class CircuitBreaker:
    """Per-source circuit breaker with JSON file persistence across GitHub Action runs."""

    def __init__(
        self,
        state_path: Path,
        *,
        failure_threshold: int = 3,
        cooldown_sec: int = 1800,
    ) -> None:
        self.state_path = state_path
        self.failure_threshold = failure_threshold
        self.cooldown_sec = cooldown_sec
        self.state: dict[str, dict[str, Any]] = self._load()

    def _load(self) -> dict[str, dict[str, Any]]:
        if self.state_path.exists():
            try:
                raw = json.loads(self.state_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    return raw
            except Exception:
                pass
        return {}

    def save(self) -> None:
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        self.state_path.write_text(json.dumps(self.state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    def allow_request(self, source: str, *, now: float | None = None) -> bool:
        now_ts = time.time() if now is None else now
        entry = self.state.get(source)
        if not entry or entry.get("state") == "closed":
            return True
        if entry.get("state") == "open":
            opened_at = float(entry.get("opened_at") or 0.0)
            if now_ts - opened_at >= self.cooldown_sec:
                entry["state"] = "half_open"
                self.save()
                return True
            return False
        # half_open allows single probe
        return True

    def record_success(self, source: str) -> None:
        self.state[source] = {"state": "closed", "failures": 0, "opened_at": None, "last_error": None}
        self.save()

    def record_failure(self, source: str, error: str, *, now: float | None = None) -> None:
        now_ts = time.time() if now is None else now
        entry = self.state.get(source, {"state": "closed", "failures": 0, "opened_at": None, "last_error": None})
        prev_state = entry.get("state", "closed")
        failures = int(entry.get("failures") or 0) + 1
        if prev_state == "half_open" or failures >= self.failure_threshold:
            self.state[source] = {
                "state": "open",
                "failures": failures,
                "opened_at": now_ts,
                "last_error": error[:200],
            }
        else:
            self.state[source] = {
                "state": "closed",
                "failures": failures,
                "opened_at": None,
                "last_error": error[:200],
            }
        self.save()

    def get_status(self, source: str) -> str:
        return str(self.state.get(source, {}).get("state", "closed"))


def median_consensus_price(
    quotes_by_source: dict[str, float],
    *,
    max_deviation_pct: float = 15.0,
) -> tuple[float | None, list[str], list[tuple[str, float]]]:
    """Compute median consensus price across sources, rejecting outliers deviating > max_deviation_pct from median."""
    valid = {src: float(p) for src, p in quotes_by_source.items() if p is not None and float(p) > 0}
    if not valid:
        return None, [], []
    if len(valid) == 1:
        src, price = next(iter(valid.items()))
        return price, [src], []

    raw_median = statistics.median(valid.values())
    accepted: dict[str, float] = {}
    rejected: list[tuple[str, float]] = []

    for src, price in valid.items():
        dev_pct = abs(price - raw_median) / raw_median * 100.0
        if dev_pct <= max_deviation_pct:
            accepted[src] = price
        else:
            rejected.append((src, price))

    if not accepted:
        # All deviated (e.g. 2 sources disagreeing wildly): return raw_median conservatively & report all
        return round(raw_median, 6), list(valid.keys()), []

    consensus = statistics.median(accepted.values())
    return round(consensus, 6), list(accepted.keys()), rejected
