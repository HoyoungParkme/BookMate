"""대화 API 요청·응답 스키마(JSON 은 camelCase). router 와 service 가 사용한다."""
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class ChatRequest(CamelModel):
    book_id: str
    character_id: str
    chapters: list[int]
    question: str = Field(min_length=1)
    session_id: str | None = None
    rag_enabled: bool = True
    deep: bool = False  # True 면 AutoRAG Agent 가 반복 검색·원문 확인을 한다


class Evidence(CamelModel):
    chapter: int
    chapter_title: str
    excerpt: str
    paragraph_ids: list[str]


class ChatResponse(CamelModel):
    session_id: str
    reply: str
    interpretation: str
    evidence: list[Evidence]
    trace: list[dict]
    status: str


class Paragraph(CamelModel):
    id: str
    text: str


class ChapterResponse(CamelModel):
    chapter: int
    title: str
    paragraphs: list[Paragraph]


class MessageOut(CamelModel):
    id: int
    role: str
    content: str
    interpretation: str | None
    evidence: list[Evidence]
    trace: list[dict]
    status: str | None
    created_at: datetime


class MessagesResponse(CamelModel):
    session_id: str
    chapters: list[int]
    messages: list[MessageOut]


class IndexStatus(CamelModel):
    ready: bool
    index_error: str


class RefreshResponse(CamelModel):
    ready: bool
    books: list[dict]
    ms: int
    trace: list[dict]
