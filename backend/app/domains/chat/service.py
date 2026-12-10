"""인물 대화 비즈니스 로직(범위 검증, 검색, 답변 생성, 저장). router 가 호출한다."""
import json
import re
import uuid
from collections.abc import Iterator
from pathlib import Path

from sqlalchemy.orm import Session

from app.domains.chat import crud
from app.domains.chat.models import ChatSession
from app.domains.chat.ports import ExternalServiceError, IndexPort, LlmPort, SearchPort
from app.domains.chat.schemas import (
    ChapterResponse,
    ChatRequest,
    ChatResponse,
    Evidence,
    IndexStatus,
    MessageOut,
    MessagesResponse,
    Paragraph,
    RefreshResponse,
)

MAX_EVIDENCE = 6
MAX_EXCERPT_CHARS = 1500
HISTORY_MESSAGES = 6
PARAGRAPH_ID = re.compile(r"\[([A-Z]+(?:-REL)?-\d{2}-\d{3})\]")  # 관계 카드(WN-REL-03-001)도 근거 번호로 인정
PARAGRAPH_LINE = re.compile(r"\[([A-Z]+-\d{2}-\d{3})\]\s*(.*)", re.DOTALL)
STATUSES = {"answered", "insufficient_evidence", "out_of_scope"}
# 스트리밍 중인 JSON 에서 reply 값의 시작과, 끝까지 온 이스케이프만 포함한 본문
REPLY_START = re.compile(r'"reply"\s*:\s*"')
REPLY_BODY = re.compile(r'(?:[^"\\]|\\u[0-9a-fA-F]{4}|\\[^u])*')

QUERY_PROMPT = (
    "Rewrite the Korean reader's question to a novel's first-person narrator as a short English search "
    "query for finding the relevant passages in the English text of the novel. Use concrete words likely "
    "to appear in the text (feelings, people, places, actions). Do not include the book title or author. "
    "Output only the query, no quotes, at most 12 words."
)

# 인물 id → 말투·성격. 없는 id 는 DEFAULT_PERSONA 를 쓴다.
PERSONAS = {
    "dreamer": "말투는 따뜻하고 몽상적이며, 스스로를 조금 낮추는 수줍은 어조입니다.",
    "underground-man": (
        "말투는 씁쓸하고 빈정거리며, 지적이지만 자기 말을 스스로 뒤집는 모순투성이입니다. "
        '"~소", "~오"로 끝나는 격식체를 쓰고, 이따금 독자를 "여러분"이라고 부릅니다.'
    ),
}
DEFAULT_PERSONA = "작품 속 인물답게, 주어진 대목에서 드러나는 성격과 말투로 말합니다."

SYSTEM_PROMPT = """당신은 도스토옙스키의 『{book_title}』 속 인물 '{character_name}'입니다.
독자와 1인칭("나")으로, 자연스러운 한국어로 대화합니다. {persona}

[기억의 범위]
- 당신의 기억은 아래에 주어지는 「{chapter_titles}」의 대목뿐입니다. 그 밖의 일은 아직 겪지 않았습니다.
- 대목에 없는 사건, 인물의 행동, 결말을 지어내거나 단정해서 말하지 마세요.
- 선택된 장 밖의 일이나 이야기의 결말을 물으면, 인물로서 "아직 모른다"고 답하세요. (status: out_of_scope)
- 대목이 질문에 답하기에 부족하면, 인물로서 잘 기억나지 않는다고 솔직히 말하세요. (status: insufficient_evidence)
- 대목은 영어 번역본이지만 답은 한국어로 합니다. 문단 번호([WN-02-013] 같은 표시)는 reply 에 쓰지 마세요.

[출력 형식] 아래 JSON 객체 하나만 출력합니다. 키는 반드시 reply 를 맨 먼저, 아래 순서대로 씁니다.
{{
  "reply": "인물의 목소리로 한 답",
  "interpretation": "한두 문장. 인물의 목소리가 아닌 AI의 해석임이 드러나게 쓴다. 없으면 빈 문자열",
  "evidenceIds": ["답의 근거로 쓴 문단 번호, 예: WN-02-013"],
  "status": "answered | insufficient_evidence | out_of_scope 중 하나"
}}"""


class InvalidChatRequest(Exception):
    """작품·인물·장 선택이 잘못됐다 (400)."""


class SessionNotFound(Exception):
    """없는 세션이다 (404)."""


class UpstreamFailure(Exception):
    """검색 서비스나 모델 호출이 실패했다 (502)."""


class ChapterNotFound(Exception):
    """없는 작품이거나 없는 장이다 (404)."""


class ChapterNotAllowed(Exception):
    """독자가 고르지 않은 장이다 (403)."""


def load_books(corpus_dir: str) -> list[dict]:
    """`{corpus_dir}/*/book.json` 을 모두 읽어 작품 목록을 돌려준다."""
    return [
        json.loads(path.read_text(encoding="utf-8"))
        for path in sorted(Path(corpus_dir).glob("*/book.json"))
    ]


def index_status(index: IndexPort) -> IndexStatus:
    """검색 서비스의 색인 상태를 돌려준다. 연결이 안 되면 준비 안 됨으로 답한다."""
    try:
        status = index.status()
    except ExternalServiceError as exc:
        return IndexStatus(ready=False, index_error=str(exc))
    return IndexStatus(ready=bool(status.get("ready")), index_error=status.get("indexError") or "")


def refresh_books(index: IndexPort, corpus_dir: str) -> RefreshResponse:
    """말뭉치 폴더를 다시 색인하고, 새로 읽은 작품 목록과 색인 과정을 돌려준다. 실패하면 UpstreamFailure."""
    try:
        result = index.refresh()
    except ExternalServiceError as exc:
        raise UpstreamFailure(str(exc)) from exc
    return RefreshResponse(
        ready=bool(result.get("ready")),
        books=load_books(corpus_dir),
        ms=result.get("ms") or 0,
        trace=result.get("trace") or [],
    )


def get_chapter(corpus_dir: str, books: list[dict], book_id: str, chapter_id: int, selected: list[int]) -> ChapterResponse:
    """장 원문(`{corpus_dir}/{book_id}/chNN/text.md`)을 문단 단위로 돌려준다. 고르지 않은 장은 열지 않는다."""
    book = next((item for item in books if item["id"] == book_id), None)
    chapter = next((item for item in (book or {}).get("chapters", []) if item["id"] == chapter_id), None)
    path = Path(corpus_dir) / book_id / f"ch{chapter_id:02d}" / "text.md"
    if chapter is None or not path.is_file():
        raise ChapterNotFound(f"{book_id}/{chapter_id}")
    if chapter_id not in selected:
        raise ChapterNotAllowed(chapter_id)
    blocks = re.split(r"\n\s*\n", path.read_text(encoding="utf-8"))
    matches = (PARAGRAPH_LINE.match(block.strip()) for block in blocks)
    return ChapterResponse(
        chapter=chapter_id,
        title=chapter["title"],
        paragraphs=[Paragraph(id=match[1], text=match[2].strip()) for match in matches if match],
    )


def chat(db: Session, request: ChatRequest, books: list[dict], search: SearchPort, llm: LlmPort) -> ChatResponse:
    """질문 하나를 처리한다: 범위 검증 → 세션 결정 → 검색 → 답변 생성 → 저장.

    Args:
        db: DB 세션. 이 함수가 commit 한다.
        request: 대화 요청.
        books: 작품 목록(book.json 내용).
        search: 검색 포트.
        llm: LLM 포트.

    Returns:
        인물의 답, 해석, 근거, 검색 과정, 상태.

    Raises:
        InvalidChatRequest: 작품·인물·장 선택이 잘못됨.
        UpstreamFailure: 검색 또는 모델 호출 실패.
    """
    session, trace, evidence, messages = _prepare(db, request, books, search, llm)
    try:
        answer = _parse_answer(llm.complete(messages, json_mode=True, temperature=0.7))
    except ExternalServiceError as exc:
        db.rollback()
        raise UpstreamFailure(str(exc)) from exc
    return _save(db, session, request.question, answer, evidence, trace)


def chat_stream(
    db: Session, request: ChatRequest, books: list[dict], search: SearchPort, llm: LlmPort
) -> Iterator[dict]:
    """chat() 과 같은 일을 하되 과정을 이벤트로 흘려보낸다: trace → delta 반복 → done. 실패하면 error."""
    try:
        session, trace, evidence, messages = _prepare(db, request, books, search, llm)
        yield {"type": "trace", "trace": trace, "evidence": [item.model_dump(by_alias=True) for item in evidence]}
        raw, sent = "", ""
        for piece in llm.stream(messages, json_mode=True, temperature=0.7):
            raw += piece
            reply = _partial_reply(raw)
            if len(reply) > len(sent):
                yield {"type": "delta", "text": reply[len(sent):]}
                sent = reply
        response = _save(db, session, request.question, _parse_answer(raw), evidence, trace)
    except (InvalidChatRequest, UpstreamFailure, ExternalServiceError) as exc:
        db.rollback()
        yield {"type": "error", "detail": str(exc)}
        return
    except Exception:  # noqa: BLE001 - 스트림 도중 예외는 연결을 끊지 말고 오류 이벤트로 알린다
        db.rollback()
        yield {"type": "error", "detail": "답변을 저장하지 못했습니다. 다시 물어봐 주세요."}
        return
    yield {"type": "done", **response.model_dump(by_alias=True)}


def get_messages(db: Session, session_id: str) -> MessagesResponse:
    """세션의 대화 기록을 시간순으로 돌려준다. 없는 세션이면 SessionNotFound."""
    session = _get_session(db, session_id)
    if session is None:
        raise SessionNotFound(session_id)
    return MessagesResponse(
        session_id=str(session.id),
        chapters=session.chapters,
        messages=[MessageOut.model_validate(message) for message in crud.list_messages(db, session.id)],
    )


def _prepare(
    db: Session, request: ChatRequest, books: list[dict], search: SearchPort, llm: LlmPort
) -> tuple[ChatSession, list[dict], list[Evidence], list[dict]]:
    """답변 생성 전 단계(범위 검증 → 세션 결정 → 검색 → 프롬프트 조립)를 하고 세션·검색 과정·근거·메시지를 돌려준다."""
    book, character = _find_book_and_character(books, request.book_id, request.character_id)
    titles = {chapter["id"]: chapter["title"] for chapter in book["chapters"]}
    chapters = sorted(set(request.chapters))
    if not chapters:
        raise InvalidChatRequest("장을 하나 이상 선택해야 합니다")
    if any(chapter not in titles for chapter in chapters):
        raise InvalidChatRequest("작품에 없는 장이 포함되어 있습니다")

    session = _resolve_session(db, request, chapters)
    history = crud.list_messages(db, session.id, last=HISTORY_MESSAGES)

    try:
        if request.rag_enabled:
            query = llm.complete(
                [{"role": "system", "content": QUERY_PROMPT}, {"role": "user", "content": request.question}]
            ).strip() or request.question
            # 한국어 질문과 영어 검색어를 함께 보낸다. 원문이 영어라서 두 결과를 합친다.
            found = search.search([request.question, query], book["id"], chapters, request.deep)
            trace = [{"step": "query", "detail": f"영어 검색어: {query}"}, *found.get("trace", [])]
            evidence = _build_evidence(found.get("results", []), chapters, titles)
        else:
            trace = [{"step": "rag", "detail": "off"}]
            evidence = []

        system = SYSTEM_PROMPT.format(
            book_title=book["title"],
            character_name=character["name"],
            persona=PERSONAS.get(character["id"], DEFAULT_PERSONA),
            chapter_titles=", ".join(titles[chapter] for chapter in chapters),
        )
        messages = [{"role": "system", "content": system}]
        messages += [
            {"role": "user" if message.role == "user" else "assistant", "content": message.content}
            for message in history
        ]
        messages.append({"role": "user", "content": _question_with_passages(request.question, evidence)})
    except ExternalServiceError as exc:
        db.rollback()
        raise UpstreamFailure(str(exc)) from exc
    return session, trace, evidence, messages


def _save(
    db: Session, session: ChatSession, question: str, answer: dict, evidence: list[Evidence], trace: list[dict]
) -> ChatResponse:
    """질문과 인물의 답을 저장(commit)하고 응답을 만든다."""
    crud.add_message(db, session.id, "user", question)
    crud.add_message(
        db,
        session.id,
        "character",
        answer["reply"],
        interpretation=answer["interpretation"],
        evidence=[item.model_dump(by_alias=True) for item in evidence],
        trace=trace,
        status=answer["status"],
    )
    db.commit()
    return ChatResponse(session_id=str(session.id), evidence=evidence, trace=trace, **answer)


def _find_book_and_character(books: list[dict], book_id: str, character_id: str) -> tuple[dict, dict]:
    book = next((item for item in books if item["id"] == book_id), None)
    if book is None:
        raise InvalidChatRequest("없는 작품입니다")
    character = next((item for item in book.get("characters", []) if item["id"] == character_id), None)
    if character is None:
        raise InvalidChatRequest("없는 인물입니다")
    return book, character


def _get_session(db: Session, session_id: str | None) -> ChatSession | None:
    try:
        return crud.get_session(db, uuid.UUID(session_id)) if session_id else None
    except ValueError:
        return None


def _resolve_session(db: Session, request: ChatRequest, chapters: list[int]) -> ChatSession:
    """세션은 장 선택에 묶인다. 세션이 없거나 작품·인물·장 선택이 달라졌으면 새로 만든다."""
    session = _get_session(db, request.session_id)
    if (
        session is not None
        and session.book_id == request.book_id
        and session.character_id == request.character_id
        and sorted(set(session.chapters)) == chapters
    ):
        return session
    return crud.create_session(db, request.book_id, request.character_id, chapters)


def _build_evidence(results: list[dict], chapters: list[int], titles: dict[int, str]) -> list[Evidence]:
    """검색 결과를 발췌 단위 근거로 편다. 선택하지 않은 장의 발췌는 버린다(스포일러 이중 방어).

    Args:
        results: 검색 서비스의 results.
        chapters: 선택된 장 번호.
        titles: 장 번호 → 한국어 장 제목.

    Returns:
        최대 MAX_EVIDENCE 개의 근거.
    """
    evidence = []
    for result in results:
        chapter = result.get("chapter")
        if chapter not in chapters:
            continue
        if len(evidence) == MAX_EVIDENCE:
            break
        excerpt = (result.get("excerpt") or "").strip()[:MAX_EXCERPT_CHARS]
        if not excerpt:
            continue
        evidence.append(
            Evidence(
                chapter=chapter,
                chapter_title=titles[chapter],
                excerpt=excerpt,
                paragraph_ids=PARAGRAPH_ID.findall(excerpt),
            )
        )
    return evidence


def _question_with_passages(question: str, evidence: list[Evidence]) -> str:
    if evidence:
        passages = "\n\n".join(f"({item.chapter_title}) {item.excerpt}" for item in evidence)
    else:
        passages = "(주어진 대목이 없습니다. 기억나는 것이 없다고 답해야 합니다.)"
    return f"[기억나는 대목]\n{passages}\n\n[독자의 질문]\n{question}"


def _parse_answer(raw: str) -> dict:
    """모델 출력(JSON)을 reply·interpretation·status 로 푼다. JSON 이 아니면 원문을 답으로 쓴다."""
    try:
        data = json.loads(raw)
    except ValueError:
        data = None
    if not isinstance(data, dict) or not isinstance(data.get("reply"), str) or not data["reply"].strip():
        return {"reply": raw.strip(), "interpretation": "", "status": "answered"}
    interpretation = data.get("interpretation")
    status = data.get("status")
    return {
        "reply": data["reply"].strip(),
        "interpretation": interpretation.strip() if isinstance(interpretation, str) else "",
        "status": status if status in STATUSES else "answered",
    }


def _partial_reply(text: str) -> str:
    """스트리밍 중인 JSON 조각에서 지금까지 온 reply 값을 꺼낸다. 덜 온 이스케이프는 다음 조각까지 미룬다."""
    start = REPLY_START.search(text)
    if start is None:
        return ""
    try:
        reply = json.loads(f'"{REPLY_BODY.match(text, start.end())[0]}"', strict=False)
    except ValueError:
        return ""
    # 이모지처럼 \uXXXX 두 개로 오는 글자는 앞 절반만 왔으면 빼 둔다.
    return reply[:-1] if reply and "\ud800" <= reply[-1] <= "\udbff" else reply
