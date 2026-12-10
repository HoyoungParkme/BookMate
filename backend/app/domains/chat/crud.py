"""세션·메시지 DB 접근. service 만 호출한다. commit 은 하지 않는다."""
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domains.chat.models import ChatSession, Message


def get_session(db: Session, session_id: uuid.UUID) -> ChatSession | None:
    return db.get(ChatSession, session_id)


def create_session(db: Session, book_id: str, character_id: str, chapters: list[int]) -> ChatSession:
    session = ChatSession(book_id=book_id, character_id=character_id, chapters=chapters)
    db.add(session)
    db.flush()
    return session


def add_message(db: Session, session_id: uuid.UUID, role: str, content: str, **fields) -> Message:
    message = Message(session_id=session_id, role=role, content=content, **fields)
    db.add(message)
    db.flush()
    return message


def list_messages(db: Session, session_id: uuid.UUID, last: int | None = None) -> list[Message]:
    """세션의 메시지를 시간순으로 돌려준다.

    Args:
        last: 주면 가장 최근 N개만 (그래도 시간순).
    """
    query = select(Message).where(Message.session_id == session_id)
    if last is None:
        return list(db.scalars(query.order_by(Message.id)))
    recent = list(db.scalars(query.order_by(Message.id.desc()).limit(last)))
    return recent[::-1]
