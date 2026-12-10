"""FastAPI 진입점. uvicorn 이 app 을 실행한다."""
import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.exc import OperationalError

from app.db import Base, engine
from app.domains.chat import models  # noqa: F401  (테이블 등록)
from app.domains.chat.router import router as chat_router

logger = logging.getLogger(__name__)


def create_tables(attempts: int = 10, delay: float = 2.0) -> None:
    """테이블을 만든다. DB 컨테이너가 아직 준비 중이면 잠시 기다렸다 다시 시도한다.

    Args:
        attempts: 최대 시도 횟수.
        delay: 시도 사이 대기 시간(초).
    """
    for attempt in range(1, attempts + 1):
        try:
            Base.metadata.create_all(engine)
            return
        except OperationalError:
            if attempt == attempts:
                raise
            logger.warning("DB 준비 대기 중 (%d/%d)", attempt, attempts)
            time.sleep(delay)


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()
    yield


app = FastAPI(title="BookMate", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    # localhost 와 127.0.0.1 어느 쪽으로 화면을 열어도 되게 한다.
    allow_origin_regex=r"http://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(chat_router, prefix="/api")
