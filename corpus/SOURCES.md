# 원문 출처

| 작품 | 번역 | 출처 | 이용 조건 |
|---|---|---|---|
| White Nights (백야) | Constance Garnett 영어 번역(1918) | Project Gutenberg eBook #36034 "White Nights and Other Stories" | 미국 기준 퍼블릭 도메인. 원문 앞뒤의 안내문은 제외하고 본문만 사용 |
| Notes from Underground (지하로부터의 수기) | 위와 같음 | 위와 같은 파일의 두 번째 작품. `corpus-extra/notes-from-underground/`에 21개 장으로 저장(시연 때 `corpus/`로 복사) | 위와 같음. 각주 1개와 2부 머리 시는 제외 |

문단 앞의 `[WN-장-문단]`, `[NU-장-문단]` 번호는 근거 표시를 위해 BookMate가 붙인 것이다. `scripts/fetch_corpus.py`로 다시 만들 수 있다.

| 파일 | 설명 |
|---|---|
| `corpus/white-nights/chNN/relations.md` | LLM이 그 장 본문만 보고 뽑은 인물 관계 요약 카드(원문 아님). 카드마다 근거 문단 번호(Evidence)가 붙어 있고, `scripts/extract_relations.py`로 다시 만들 수 있다 |
