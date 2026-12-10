# BookMate RFP (개발 요구사항 정의서)

**3줄 요약**

1. 팀원이 같은 기준으로 개발하도록 기술 구성, 데이터, API, 완료 기준을 정한 문서입니다.
2. 백엔드가 질문마다 AutoRAG Agent를 직접 호출하고, 그 근거로 LLM이 답합니다.
3. 전체가 WSL 안의 Docker Compose 한 번으로 실행됩니다.

```mermaid
flowchart LR
    FE[frontend<br>React + TypeScript] --> BE[backend<br>FastAPI]
    BE --> AR[autorag<br>Node + AutoRAG Agent]
    AR --> CP[(corpus<br>장별 원문)]
    BE --> LLM[LLM API<br>OpenAI 호환]
    BE --> DB[(db<br>PostgreSQL)]
```

## 개요

| 항목 | 내용 |
|---|---|
| 프로젝트명 | BookMate |
| 트랙 | 자유 아이디어 |
| 개발 시간 | 2026-12-10 13:00~17:40 |
| 대상 작품 | 『백야』(Project Gutenberg 영어 공개 번역). 여유 시 『지하로부터의 수기』 |
| 제출물 | 공개 저장소, 3분 이하 영상, 제출 폼 |

## 기술 요구사항

| ID | 영역 | 요구사항 | 완료 기준 |
|---|---|---|---|
| T1 | 백엔드 | FastAPI, 도메인별 폴더 구조 | `/api/chat` 동작 |
| T2 | 프론트엔드 | React + TypeScript + Vite. 가운데 대화, 오른쪽에 장 선택 목록 | 선택·대화·근거·로그 화면 |
| T3 | DB | PostgreSQL에 대화와 검색 로그 저장 | 재실행 후에도 기록 유지 |
| T4 | 검색 | AutoRAG 2.0 Agent를 실행 중 직접 호출(`searchDocuments`) | 새 질문에 실시간 검색 결과 반환 |
| T5 | 범위 제어 | 장마다 폴더를 나누고, 고른 장 폴더만 `scope`로 검색. 결과도 고른 장인지 한 번 더 확인 | 고르지 않은 장 문단이 결과에 0건 |
| T6 | LLM | OpenAI 호환 SDK, 주소·키·모델은 환경변수 | 값만 바꿔 Qwen으로 전환 |
| T7 | 실행 | WSL 안 Docker Compose | `docker compose up` 한 번으로 실행 |
| T8 | 보안 | 키는 `.env`에만, 서버에서만 사용 | 저장소·영상·화면에 키 없음 |

AutoRAG는 TypeScript라서 FastAPI가 직접 불러올 수 없습니다. 그래서 `autorag` 컨테이너(Node)가 Agent를 감싸고, 백엔드가 HTTP로 호출합니다. Agent는 한 번에 검색 하나만 처리하므로 요청을 차례로 처리합니다.

## 데이터 요구사항

| ID | 데이터 | 저장 위치 | 구성 |
|---|---|---|---|
| D1 | 원문 | `corpus/{작품}/ch{장}/text.md` | 장마다 폴더 하나 |
| D2 | 인물 설정 | `backend` 설정 파일 | 성격, 가치관, 말투 |
| D3 | 대화 | PostgreSQL `sessions`, `messages` | 세션(작품, 인물, 고른 장 목록), 질문, 답변 |
| D4 | 근거·로그 | PostgreSQL `traces` | 검색어, 근거 문단, 소요 시간 |
| D5 | 평가 질문 | `eval/questions.json` | 질문, 정답, 허용 근거 |

## API 명세

| 기능 | 메서드 | 경로 | 요청 | 응답 | 에러 |
|---|---|---|---|---|---|
| 작품 목록 | GET | `/api/books` | 없음 | 작품, 장, 인물 목록 | 500 |
| 인물 대화 | POST | `/api/chat` | `bookId`, `characterId`, `chapters[]`(고른 장), `question`, `sessionId`, `ragEnabled` | `reply`, `interpretation`, `evidence[]`, `trace[]`, `status` | 400 장 미선택·잘못된 장, 502 검색·모델 실패 |
| 대화 기록 | GET | `/api/sessions/{id}/messages` | 없음 | 메시지 목록 | 404 |

`status`는 `answered`(답변함), `insufficient_evidence`(근거 부족), `out_of_scope`(고른 범위 밖) 중 하나입니다.

## 심사 기준 대응

| 기준 | 배점 | 대응 |
|---|---|---|
| 문제 정의·실용성 | 40 | 고전 포기 문제, 스포일러 없는 해설 |
| 완성도·시연 | 40 | 핵심 기능 2개가 끝까지 동작 |
| 기술 설계 설명 | 20 | 장 선택으로 검색 범위를 제어하는 구조 |
| Qwen API | +10 | 제출 전 Qwen으로 전환, 영상에 호출 장면 |
| AutoRAG Agent | +10 | 서비스가 직접 호출, 영상에 검색 로그 |
