"""AutoRAG 검색 서비스 HTTP 어댑터(SearchPort 구현). router 가 만들어 service 에 넘긴다."""
import httpx

from app.domains.chat.ports import ExternalServiceError


class AutoRagSearch:
    def __init__(self, base_url: str, timeout: float = 180.0):
        self._url = base_url.rstrip("/") + "/search"
        self._timeout = timeout  # 에이전트 검색은 120초까지 걸릴 수 있다

    def search(self, queries: list[str], book_id: str, chapters: list[int], deep: bool) -> dict:
        payload = {"queries": queries, "bookId": book_id, "chapters": chapters, "mode": "deep" if deep else "fast"}
        try:
            response = httpx.post(self._url, json=payload, timeout=self._timeout)
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as exc:
            raise ExternalServiceError(f"검색 서비스 오류 ({exc.response.status_code})") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise ExternalServiceError("검색 서비스에 연결하지 못했습니다") from exc


class AutoRagIndex:
    """AutoRAG 색인 상태·재색인 HTTP 어댑터(IndexPort 구현)."""

    def __init__(self, base_url: str):
        self._base = base_url.rstrip("/")

    def status(self) -> dict:
        try:
            response = httpx.get(self._base + "/health", timeout=5.0)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise ExternalServiceError("검색 서비스에 연결하지 못했습니다") from exc

    def refresh(self) -> dict:
        try:
            response = httpx.post(self._base + "/refresh", timeout=600.0)  # 재색인은 몇 분 걸릴 수 있다
            response.raise_for_status()
            return response.json()
        except httpx.HTTPStatusError as exc:
            raise ExternalServiceError(f"색인에 실패했습니다 ({exc.response.status_code})") from exc
        except (httpx.HTTPError, ValueError) as exc:
            raise ExternalServiceError("검색 서비스에 연결하지 못했습니다") from exc
