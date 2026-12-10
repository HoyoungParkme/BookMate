"""대화 API 테스트. SQLite 메모리 DB 와 가짜 검색·LLM 어댑터로 pytest 가 실행한다."""
import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.domains.chat import router as chat_router
from app.domains.chat.ports import ExternalServiceError
from app.main import app

BOOK = {
    "id": "white-nights",
    "title": "백야",
    "chapters": [{"id": 1, "title": "첫째 밤"}, {"id": 2, "title": "둘째 밤"}, {"id": 3, "title": "셋째 밤"}],
    "characters": [{"id": "dreamer", "name": "몽상가"}],
}


class FakeSearch:
    def __init__(self):
        self.calls = []
        self.fail = False

    def search(self, query, book_id, chapters):
        if self.fail:
            raise ExternalServiceError("검색 실패")
        self.calls.append((query, book_id, chapters))
        return {
            "mode": "retrieve",
            "results": [
                {"chapter": 1, "title": "First Night", "summary": "", "excerpts": ["[WN-01-004] I met her. " + "x" * 900], "confidence": 0.9},
                {"chapter": 3, "title": "Third Night", "summary": "", "excerpts": ["[WN-03-001] spoiler"], "confidence": 0.8},
                {"chapter": None, "title": "?", "summary": "", "excerpts": ["no chapter"], "confidence": None},
            ],
            "trace": [{"step": "retrieve", "detail": "2 hits", "ms": 12}],
        }


class FakeLlm:
    def __init__(self):
        self.calls = []

    def complete(self, messages, json_mode=False, temperature=0.0):
        self.calls.append(messages)
        if not json_mode:
            return "dreamer meets Nastenka"
        return json.dumps(
            {"reply": "그날 밤 나는 그녀를 만났지요.", "interpretation": "AI 해석: 첫 만남의 설렘.", "evidenceIds": ["WN-01-004"], "status": "answered"}
        )


@pytest.fixture
def ctx():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    TestSession = sessionmaker(bind=engine, expire_on_commit=False)

    def override_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    search, llm = FakeSearch(), FakeLlm()
    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[chat_router.get_books] = lambda: [BOOK]
    app.dependency_overrides[chat_router.get_search] = lambda: search
    app.dependency_overrides[chat_router.get_llm] = lambda: llm
    yield TestClient(app), search, llm
    app.dependency_overrides.clear()


def ask(client, chapters, **extra):
    body = {"bookId": "white-nights", "characterId": "dreamer", "chapters": chapters, "question": "그녀를 어떻게 만났나요?", **extra}
    return client.post("/api/chat", json=body)


def test_health_and_books(ctx):
    client, _, _ = ctx
    assert client.get("/api/health").json() == {"status": "ok"}
    assert client.get("/api/books").json()[0]["id"] == "white-nights"


def test_empty_or_unknown_chapters_return_400(ctx):
    client, search, _ = ctx
    assert ask(client, []).status_code == 400
    assert ask(client, [1, 9]).status_code == 400
    assert search.calls == []


def test_chat_filters_evidence_and_persists_two_messages(ctx):
    client, search, llm = ctx
    response = ask(client, [2, 1])
    assert response.status_code == 200
    data = response.json()

    assert set(data) == {"sessionId", "reply", "interpretation", "evidence", "trace", "status"}
    assert data["status"] == "answered"
    assert search.calls == [("dreamer meets Nastenka", "white-nights", [1, 2])]
    assert data["trace"][0] == {"step": "query", "detail": "dreamer meets Nastenka"}
    assert data["trace"][1]["step"] == "retrieve"

    assert [item["chapter"] for item in data["evidence"]] == [1]  # 3장·장 없음은 걸러진다
    evidence = data["evidence"][0]
    assert evidence["chapterTitle"] == "첫째 밤"
    assert evidence["paragraphIds"] == ["[WN-01-004]"]
    assert len(evidence["excerpt"]) == 700
    assert "spoiler" not in llm.calls[-1][-1]["content"]

    messages = client.get(f"/api/sessions/{data['sessionId']}/messages").json()["messages"]
    assert [message["role"] for message in messages] == ["user", "character"]
    assert messages[1]["evidence"] == data["evidence"]
    assert messages[1]["status"] == "answered"


def test_session_is_kept_for_same_chapters_and_replaced_when_they_change(ctx):
    client, _, llm = ctx
    first = ask(client, [1, 2]).json()["sessionId"]
    same = ask(client, [2, 1], sessionId=first).json()["sessionId"]
    changed = ask(client, [1], sessionId=first).json()["sessionId"]
    unknown = ask(client, [1], sessionId="not-a-uuid").json()["sessionId"]

    assert same == first
    assert changed != first
    assert unknown not in (first, changed)
    assert len(client.get(f"/api/sessions/{first}/messages").json()["messages"]) == 4
    # 두 번째 질문에는 앞선 대화 2개가 기록으로 들어간다: system + 2 + 질문
    assert len(llm.calls[3]) == 4


def test_rag_off_skips_search(ctx):
    client, search, _ = ctx
    data = ask(client, [1], ragEnabled=False).json()
    assert search.calls == []
    assert data["evidence"] == []
    assert data["trace"] == [{"step": "rag", "detail": "off"}]


def test_search_failure_returns_502_and_saves_nothing(ctx):
    client, search, _ = ctx
    session_id = ask(client, [1]).json()["sessionId"]
    search.fail = True
    assert ask(client, [1], sessionId=session_id).status_code == 502
    assert len(client.get(f"/api/sessions/{session_id}/messages").json()["messages"]) == 2


def test_unknown_session_messages_return_404(ctx):
    client, _, _ = ctx
    assert client.get("/api/sessions/00000000-0000-0000-0000-000000000000/messages").status_code == 404
    assert client.get("/api/sessions/nope/messages").status_code == 404
