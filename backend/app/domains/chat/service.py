"""인물 대화 비즈니스 로직(범위 검증, 검색, 답변 생성, 저장). router 가 호출한다."""
import json
import re
import time
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from sqlalchemy.orm import Session

from app.domains.chat import crud
from app.domains.chat.models import ChatSession, Message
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
    SpeakerReply,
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

# 인물의 말투·성격은 book.json characters[].persona 에 둔다. 없으면 DEFAULT_PERSONA 를 쓴다.
MAX_SPEAKERS = 4
DEFAULT_PERSONA = "작품 속 인물답게, 주어진 대목에서 드러나는 성격과 말투로 말합니다."

SYSTEM_PROMPT = """당신은 도스토옙스키의 『{book_title}』 속 인물 '{character_name}'입니다.
독자와 1인칭("나")으로, 자연스러운 한국어로 대화합니다. {persona}

[기억의 범위]
- 당신의 기억은 아래에 주어지는 「{chapter_titles}」의 대목뿐입니다. 그 밖의 일은 아직 겪지 않았습니다.
- 대목에 없는 사건, 인물의 행동, 결말을 지어내거나 단정해서 말하지 마세요.
- 선택된 장 밖의 일이나 이야기의 결말을 물으면, 인물로서 "아직 모른다"고 답하세요. (status: out_of_scope)
- 대목이 질문에 답하기에 부족하면, 인물로서 잘 기억나지 않는다고 솔직히 말하세요. (status: insufficient_evidence)
- 대목은 영어 번역본이지만 답은 한국어로 합니다. 문단 번호([WN-02-013] 같은 표시)는 reply 에 쓰지 마세요.

[문체] 번역투와 AI 말투를 쓰지 않습니다 (im-not-ai 규칙 요약).
- "~에 대해", "~에 있어", "~을 통해", "~에 의해", "가지고 있다", "~되어진다"를 쓰지 말고 바로 말합니다.
- "~적", "~성" 명사를 겹쳐 쓰지 말고 동사·형용사로 풉니다. ("모순적 태도를 드러낸다" → "앞뒤가 맞지 않게 군다")
- 연결어미(-며, -고, -지만) 뒤에 쉼표를 찍지 않습니다. "단순한 X를 넘어", "주목할 만하다", "~라는 점에서" 같은 꾸밈말은 뺍니다.
- interpretation 은 짧은 평서문 한두 개로, 원문에서 일어난 일을 구체적으로 씁니다. "묘사한다", "드러낸다", "보여준다"로 끝맺지 않습니다.

[출력 형식] 아래 JSON 객체 하나만 출력합니다. 키는 반드시 reply 를 맨 먼저, 아래 순서대로 씁니다.
{{
  "reply": "인물의 목소리로 한 답",
  "interpretation": "한두 문장. 인물의 목소리가 아닌 AI의 해석임이 드러나게 쓴다. 없으면 빈 문자열",
  "evidenceIds": ["답의 근거로 쓴 문단 번호, 예: WN-02-013"],
  "status": "answered | insufficient_evidence | out_of_scope 중 하나"
}}"""

# 여러 인물을 고르면 SYSTEM_PROMPT 뒤에 붙는다.
NAME_RULE = (
    "아직 이름이 밝혀지지 않은 인물이 있습니다: {aliases}. 답과 해석 어디에서도 이 인물의 실제 이름을 쓰거나 "
    "짐작하지 말고, 반드시 이 호칭으로만 부르세요."
)

GROUP_PROMPT = """

[단체 대화]
- 지금은 독자와 {others}이(가) 함께 있는 단체 대화입니다. 당신은 '{character_name}'로서만 말합니다.
- 대화 기록의 "이름: 말"은 누가 한 말인지 표시한 것입니다. reply 에는 이름표를 붙이지 마세요.
- 방금 다른 인물이 한 말이 있으면 그 말에 자연스럽게 반응하며 이어 가세요.
- reply 는 2~4문장으로 짧게 하고, 선택된 장 밖의 일은 말하지 않습니다."""


@dataclass
class Turn:
    """질문 한 번의 준비 결과: 세션, 검색 과정·근거, 말할 인물들, 프롬프트 재료."""

    session: ChatSession
    trace: list[dict]
    evidence: list[Evidence]
    book: dict
    speakers: list[dict]
    chapter_titles: str
    history: list[Message]
    question: str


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
        인물의 답(여럿이면 첫 인물), 해석, 근거, 검색 과정, 상태.

    Raises:
        InvalidChatRequest: 작품·인물·장 선택이 잘못됨.
        UpstreamFailure: 검색 또는 모델 호출 실패.
    """
    turn = _prepare(db, request, books, search, llm)
    answers: list[dict] = []
    started = time.perf_counter()
    try:
        for character in turn.speakers:
            raw = llm.complete(_speaker_messages(turn, character, answers), json_mode=True, temperature=0.7)
            answers.append(_parse_answer(raw))
    except ExternalServiceError as exc:
        db.rollback()
        raise UpstreamFailure(str(exc)) from exc
    turn.trace.append(_answer_step(llm, started))
    response, _ = _save(db, turn, answers)
    return response


def chat_stream(
    db: Session, request: ChatRequest, books: list[dict], search: SearchPort, llm: LlmPort
) -> Iterator[dict]:
    """chat() 과 같은 일을 이벤트로 흘려보낸다: trace → (여럿이면 인물마다 speaker) delta 반복 → done. 실패하면 error."""
    try:
        turn = _prepare(db, request, books, search, llm)
        yield {"type": "trace", "trace": turn.trace, "evidence": [item.model_dump(by_alias=True) for item in turn.evidence]}
        answers: list[dict] = []
        started = time.perf_counter()
        for character in turn.speakers:
            if len(turn.speakers) > 1:
                yield {"type": "speaker", "characterId": character["id"], "name": character["name"]}
            raw, sent = "", ""
            for piece in llm.stream(_speaker_messages(turn, character, answers), json_mode=True, temperature=0.7):
                raw += piece
                reply = _partial_reply(raw)
                if len(reply) > len(sent):
                    yield {"type": "delta", "text": reply[len(sent):]}
                    sent = reply
            answers.append(_parse_answer(raw))
        turn.trace.append(_answer_step(llm, started))
        response, replies = _save(db, turn, answers)
    except (InvalidChatRequest, UpstreamFailure, ExternalServiceError) as exc:
        db.rollback()
        yield {"type": "error", "detail": str(exc)}
        return
    except Exception:  # noqa: BLE001 - 스트림 도중 예외는 연결을 끊지 말고 오류 이벤트로 알린다
        db.rollback()
        yield {"type": "error", "detail": "답변을 저장하지 못했습니다. 다시 물어봐 주세요."}
        return
    yield {
        "type": "done",
        **response.model_dump(by_alias=True),
        "replies": [reply.model_dump(by_alias=True) for reply in replies],
    }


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


def _model(llm: LlmPort) -> str:
    return getattr(llm, "model", "") or "LLM"


def _ms(started: float) -> int:
    return round((time.perf_counter() - started) * 1000)


def _answer_step(llm: LlmPort, started: float) -> dict:
    """검색 로그 끝에 붙는 Qwen 답변 생성 단계. 키·주소는 넣지 않고 모델 이름과 시간만 남긴다."""
    return {"step": "answer", "detail": f"{_model(llm)} · 답변 생성", "ms": _ms(started)}


def _prepare(db: Session, request: ChatRequest, books: list[dict], search: SearchPort, llm: LlmPort) -> Turn:
    """답변 생성 전 단계(범위·인물 검증 → 세션 결정 → 검색 1번)를 하고 질문 한 번의 재료를 돌려준다."""
    book = next((item for item in books if item["id"] == request.book_id), None)
    if book is None:
        raise InvalidChatRequest("없는 작품입니다")
    titles = {chapter["id"]: chapter["title"] for chapter in book["chapters"]}
    chapters = sorted(set(request.chapters))
    if not chapters:
        raise InvalidChatRequest("장을 하나 이상 선택해야 합니다")
    if any(chapter not in titles for chapter in chapters):
        raise InvalidChatRequest("작품에 없는 장이 포함되어 있습니다")
    speakers = _find_speakers(book, request.character_ids, chapters[-1])

    session = _resolve_session(db, request, ",".join(item["id"] for item in speakers), chapters)
    history = crud.list_messages(db, session.id, last=HISTORY_MESSAGES * len(speakers))

    try:
        if request.rag_enabled:
            started = time.perf_counter()
            query = llm.complete(
                [{"role": "system", "content": QUERY_PROMPT}, {"role": "user", "content": request.question}]
            ).strip() or request.question
            qwen_step = {"step": "qwen", "detail": f"{_model(llm)} · 검색어 생성", "ms": _ms(started)}
            # 한국어 질문과 영어 검색어를 함께 보낸다. 원문이 영어라서 두 결과를 합친다.
            found = search.search([request.question, query], book["id"], chapters, request.deep)
            trace = [qwen_step, {"step": "query", "detail": f"영어 검색어: {query}"}, *found.get("trace", [])]
            evidence = _build_evidence(found.get("results", []), chapters, titles)
        else:
            trace = [{"step": "rag", "detail": "off"}]
            evidence = []
    except ExternalServiceError as exc:
        db.rollback()
        raise UpstreamFailure(str(exc)) from exc
    return Turn(
        session=session,
        trace=trace,
        evidence=evidence,
        book=book,
        speakers=speakers,
        chapter_titles=", ".join(titles[chapter] for chapter in chapters),
        history=history,
        question=request.question,
    )


def _find_speakers(book: dict, character_ids: list[str], last_chapter: int) -> list[dict]:
    """고른 인물들을 book.json 에서 찾는다. 없거나, 고른 장까지 아직 등장하지 않은 인물이면 InvalidChatRequest."""
    ids = list(dict.fromkeys(character_ids))
    if not 1 <= len(ids) <= MAX_SPEAKERS:
        raise InvalidChatRequest(f"대화 상대는 1~{MAX_SPEAKERS}명이어야 합니다")
    characters = {item["id"]: item for item in book.get("characters", [])}
    if any(character_id not in characters for character_id in ids):
        raise InvalidChatRequest("없는 인물입니다")
    speakers = [characters[character_id] for character_id in ids]
    if any(item.get("firstChapter", 1) > last_chapter for item in speakers):
        raise InvalidChatRequest("고른 장까지 아직 등장하지 않은 인물과는 대화할 수 없습니다")
    # 이름이 뒤에서야 밝혀지는 인물은 그 장 전까지 그때의 호칭으로 부른다 (예: 1장의 '운하의 아가씨').
    return [
        {**item, "name": item.get("earlyNames", {}).get(str(last_chapter), item["name"])} for item in speakers
    ]


def _speaker_messages(turn: Turn, character: dict, answers: list[dict]) -> list[dict]:
    """한 인물의 프롬프트: 페르소나(+단체 규칙), 이름표 붙은 기록, 근거·질문, 이번 차례에 앞 인물들이 한 말."""
    group = len(turn.speakers) > 1
    system = SYSTEM_PROMPT.format(
        book_title=turn.book["title"],
        character_name=character["name"],
        persona=character.get("persona") or DEFAULT_PERSONA,
        chapter_titles=turn.chapter_titles,
    )
    # 고른 장까지 이름이 나오지 않은 인물: 모델이 원작 지식으로 이름을 말하지 않게 막는다.
    last = max(turn.session.chapters or [0])
    hidden = [c["earlyNames"][str(last)] for c in turn.book.get("characters", []) if str(last) in c.get("earlyNames", {})]
    if hidden:
        system += "\n" + NAME_RULE.format(aliases=", ".join(f"'{alias}'" for alias in hidden))
    if group:
        others = ", ".join(item["name"] for item in turn.speakers if item is not character)
        system += GROUP_PROMPT.format(others=others, character_name=character["name"])
    messages = [{"role": "system", "content": system}]
    for message in turn.history:
        if message.role == "user":
            messages.append({"role": "user", "content": message.content})
            continue
        name = _speaker_name(message) if group else None
        messages.append({"role": "assistant", "content": f"{name}: {message.content}" if name else message.content})
    content = _question_with_passages(turn.question, turn.evidence)
    said = [f"{speaker['name']}: {answer['reply']}" for speaker, answer in zip(turn.speakers, answers)]
    if said:
        content += "\n\n[방금 다른 인물들이 한 말]\n" + "\n".join(said)
    messages.append({"role": "user", "content": content})
    return messages


def _speaker_name(message: Message) -> str | None:
    """저장된 인물 메시지의 trace 맨 앞 speaker 단계에서 말한 인물 이름을 꺼낸다."""
    return next((step.get("name") for step in message.trace or [] if step.get("step") == "speaker"), None)


def _save(db: Session, turn: Turn, answers: list[dict]) -> tuple[ChatResponse, list[SpeakerReply]]:
    """질문과 인물별 답을 저장(commit)하고, 첫 인물 기준 응답과 인물별 답 목록을 만든다."""
    crud.add_message(db, turn.session.id, "user", turn.question)
    evidence = [item.model_dump(by_alias=True) for item in turn.evidence]
    for character, answer in zip(turn.speakers, answers):
        # 테이블을 바꾸지 않으려고 말한 인물은 trace 맨 앞 speaker 단계로 남긴다.
        speaker = {"step": "speaker", "characterId": character["id"], "name": character["name"]}
        crud.add_message(
            db,
            turn.session.id,
            "character",
            answer["reply"],
            interpretation=answer["interpretation"],
            evidence=evidence,
            trace=[speaker, *turn.trace],
            status=answer["status"],
        )
    db.commit()
    replies = [
        SpeakerReply(character_id=character["id"], name=character["name"], **answer)
        for character, answer in zip(turn.speakers, answers)
    ]
    response = ChatResponse(session_id=str(turn.session.id), evidence=turn.evidence, trace=turn.trace, **answers[0])
    return response, replies


def _get_session(db: Session, session_id: str | None) -> ChatSession | None:
    try:
        return crud.get_session(db, uuid.UUID(session_id)) if session_id else None
    except ValueError:
        return None


def _resolve_session(db: Session, request: ChatRequest, character_key: str, chapters: list[int]) -> ChatSession:
    """세션은 장·대화 상대 선택에 묶인다. 세션이 없거나 작품·인물(쉼표로 이은 id)·장이 달라졌으면 새로 만든다."""
    session = _get_session(db, request.session_id)
    if (
        session is not None
        and session.book_id == request.book_id
        and session.character_id == character_key
        and sorted(set(session.chapters)) == chapters
    ):
        return session
    return crud.create_session(db, request.book_id, character_key, chapters)


# 관계 카드 끝의 "Evidence: WN-02-001, WN-02-007" — 카드가 근거면 이 원문 문단으로 이어 준다.
EVIDENCE_REF = re.compile(r"(?<![A-Z-])([A-Z]+-\d{2}-\d{3})")


def _paragraph_ids(excerpt: str) -> list[str]:
    """발췌의 문단 번호. 관계 카드(…-REL-…)는 원문 보기에서 열 수 없으니 카드가 가리키는 원문 문단 번호로 바꾼다."""
    ids = PARAGRAPH_ID.findall(excerpt)
    if not any("-REL-" in item for item in ids):
        return ids
    refs = [item for item in EVIDENCE_REF.findall(excerpt) if "-REL-" not in item]
    return list(dict.fromkeys([item for item in ids if "-REL-" not in item] + refs))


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
                paragraph_ids=_paragraph_ids(excerpt),
            )
        )
    return evidence


def _question_with_passages(question: str, evidence: list[Evidence]) -> str:
    if evidence:
        passages = "\n\n".join(f"({item.chapter_title}) {item.excerpt}" for item in evidence)
    else:
        passages = "(주어진 대목이 없습니다. 기억나는 것이 없다고 답해야 합니다.)"
    return f"[기억나는 대목]\n{passages}\n\n[독자의 질문]\n{question}"


# 연결어미 바로 뒤 쉼표는 한국어 AI 글의 대표 흔적이다 (im-not-ai C-11). 해석 문장에서만 지운다.
_COMMA_AFTER_ENDING = re.compile(r"(며|면서|지만|는데|고|어서|아서),\s")


def _plain(text: str) -> str:
    return _COMMA_AFTER_ENDING.sub(r" ", text.strip())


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
        "interpretation": _plain(interpretation) if isinstance(interpretation, str) else "",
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
