"""외부 시스템(AutoRAG 검색, LLM) 포트. service 가 의존하고 adapters 가 구현한다."""
from collections.abc import Iterator
from typing import Protocol


class ExternalServiceError(Exception):
    """검색 서비스나 LLM 호출이 실패했을 때 어댑터가 던진다."""


class SearchPort(Protocol):
    def search(self, queries: list[str], book_id: str, chapters: list[int], deep: bool) -> dict:
        """선택한 장 범위 안에서 검색한다. deep 이면 AutoRAG Agent 가 반복 탐색한다.

        Returns:
            {"mode": fast|deep, "results": [{chapter, excerpt, score, foundBy}], "trace": [{step, detail, ...}]}
        """
        ...


class LlmPort(Protocol):
    def complete(self, messages: list[dict], json_mode: bool = False, temperature: float = 0.0) -> str:
        """채팅 메시지를 보내고 응답 본문 텍스트를 돌려준다."""
        ...

    def stream(self, messages: list[dict], json_mode: bool = False, temperature: float = 0.0) -> Iterator[str]:
        """채팅 메시지를 보내고 응답 본문 텍스트를 조각 단위로 흘려보낸다."""
        ...


class IndexPort(Protocol):
    def status(self) -> dict:
        """색인 상태를 돌려준다: {"ready": bool, "indexError": str}."""
        ...

    def refresh(self) -> dict:
        """말뭉치 폴더를 다시 색인한다: {"ready": bool, "books": [str], "ms": int, "trace": [{step, detail, ms}]}."""
        ...
