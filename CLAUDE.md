# BookMate 작업 규칙

| 항목 | 규칙 |
|---|---|
| 브랜치 전략 | 운영 배포 없음: `main` + 작업 브랜치(`feat/` `fix/` `exp/`), 기능 단위 squash 머지 |
| 작업 흐름 | 이슈(명세 작성) → 작업 브랜치(`feat/이슈번호-이름`) → PR(`Closes #번호`) → squash 머지 |
| 커밋 | main 직접 커밋 금지, 의미 단위 커밋, force push 금지 |
| 백엔드 | FastAPI, 도메인 아키텍처(`fastapi-domain-architecture` 스킬) |
| 프론트엔드 | React + TypeScript + Vite |
| DB | PostgreSQL |
| 검색 | AutoRAG 2.0(@autorag/librarian)을 서비스가 실행 중에 직접 호출 |
| LLM | OpenAI 호환 SDK. 키·주소·모델은 환경변수로만 주입 (나중에 Qwen으로 전환) |
| 실행 | WSL 안의 Docker Compose |
| 문서 | `doc-standards` 스킬: 1페이지, 표 중심, mermaid 1개 |
| 보안 | API 키는 `.env`에만. 저장소·영상·로그에 노출 금지 |
| 대회 규칙 | 서비스 코드는 2026-12-10 13:00 이후 커밋만. 기존 프로젝트 코드 재사용 금지(데이터만 재사용) |
