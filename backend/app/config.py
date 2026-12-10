"""환경변수 설정. 앱 전체(main, db, chat 라우터)가 settings 를 가져다 쓴다."""
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    openai_api_key: str = ""
    openai_base_url: str = ""
    chat_model: str = "gpt-4o-mini"
    # 모델 호출에 덧붙일 JSON. Qwen 은 {"enable_thinking": false} 로 응답을 빠르게 한다.
    llm_extra_body: str = ""
    database_url: str = "postgresql+psycopg://bookmate:bookmate@db:5432/bookmate"
    autorag_url: str = "http://autorag:8787"
    corpus_dir: str = "/corpus"


settings = Settings()
