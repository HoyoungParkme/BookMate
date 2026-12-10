"""대화 HTTP 엔드포인트(/api 아래). main 이 include 한다."""
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.domains.chat import service
from app.domains.chat.adapters.autorag import AutoRagIndex, AutoRagSearch
from app.domains.chat.adapters.llm import OpenAiLlm
from app.domains.chat.ports import IndexPort, LlmPort, SearchPort
from app.domains.chat.schemas import (
    ChapterResponse,
    ChatRequest,
    ChatResponse,
    IndexStatus,
    MessagesResponse,
    RefreshResponse,
)

router = APIRouter()


def get_books() -> list[dict]:
    return service.load_books(settings.corpus_dir)


def get_search() -> SearchPort:
    return AutoRagSearch(settings.autorag_url)


def get_index() -> IndexPort:
    return AutoRagIndex(settings.autorag_url)


def get_llm() -> LlmPort:
    return OpenAiLlm(settings.openai_api_key, settings.openai_base_url, settings.chat_model, settings.llm_extra_body)


@router.get("/health")
def health() -> dict:
    return {"status": "ok"}


@router.get("/books")
def list_books(books: list[dict] = Depends(get_books)) -> list[dict]:
    return books


@router.post("/books/refresh", response_model=RefreshResponse)
def refresh_books(index: IndexPort = Depends(get_index)):
    """corpus 폴더를 다시 색인한다. 몇 분 걸릴 수 있다."""
    try:
        return service.refresh_books(index, settings.corpus_dir)
    except service.UpstreamFailure as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/index/status", response_model=IndexStatus)
def index_status(index: IndexPort = Depends(get_index)):
    return service.index_status(index)


@router.get("/books/{book_id}/chapters/{chapter_id}", response_model=ChapterResponse)
def get_chapter(book_id: str, chapter_id: int, chapters: str = "", books: list[dict] = Depends(get_books)):
    """장 원문. chapters 쿼리(예: 1,2)는 독자가 고른 장이며, 그 밖의 장은 403."""
    selected = [int(part) for part in chapters.split(",") if part.strip().isdigit()]
    try:
        return service.get_chapter(settings.corpus_dir, books, book_id, chapter_id, selected)
    except service.ChapterNotFound as exc:
        raise HTTPException(status_code=404, detail="없는 작품 또는 장입니다") from exc
    except service.ChapterNotAllowed as exc:
        raise HTTPException(status_code=403, detail="아직 고르지 않은 장의 원문은 열 수 없습니다") from exc


@router.post("/chat", response_model=ChatResponse)
def chat(
    request: ChatRequest,
    db: Session = Depends(get_db),
    books: list[dict] = Depends(get_books),
    search: SearchPort = Depends(get_search),
    llm: LlmPort = Depends(get_llm),
):
    try:
        return service.chat(db, request, books, search, llm)
    except service.InvalidChatRequest as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except service.UpstreamFailure as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/chat/stream")
def chat_stream(
    request: ChatRequest,
    db: Session = Depends(get_db),
    books: list[dict] = Depends(get_books),
    search: SearchPort = Depends(get_search),
    llm: LlmPort = Depends(get_llm),
):
    """답변을 SSE 로 흘려보낸다. 이벤트 순서: trace → (단체면 인물마다 speaker) delta 반복 → done (실패하면 error)."""

    def events():
        # 의존성 정리 시점과 무관하게, 스트림이 끝날 때 세션을 닫는다.
        try:
            for event in service.chat_stream(db, request, books, search, llm):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        finally:
            db.close()

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/sessions/{session_id}/messages", response_model=MessagesResponse)
def get_messages(session_id: str, db: Session = Depends(get_db)):
    try:
        return service.get_messages(db, session_id)
    except service.SessionNotFound as exc:
        raise HTTPException(status_code=404, detail="없는 세션입니다") from exc
