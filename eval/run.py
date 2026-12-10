"""확인 질문을 백엔드에 보내고 결과를 마크다운 표로 출력한다."""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

API = os.environ.get("API_URL", "http://127.0.0.1:8010").rstrip("/") + "/api/chat"


def ask(q: dict) -> dict:
    body = {"bookId": "white-nights", "characterId": "dreamer", "chapters": q["chapters"], "question": q["question"]}
    req = urllib.request.Request(API, json.dumps(body).encode("utf-8"), {"Content-Type": "application/json"})
    try:
        return json.loads(urllib.request.urlopen(req, timeout=300).read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, ValueError) as error:
        return {"status": f"error: {error}"}


def main() -> None:
    questions = json.loads((Path(__file__).parent / "questions.json").read_text(encoding="utf-8"))
    print("| 번호 | 종류 | 상태 | 금지어 등장 | 기대 문단 포함 | 시간(초) |")
    print("|---|---|---|---|---|---|")
    for q in questions:
        started = time.time()
        answer = ask(q)
        elapsed = time.time() - started
        reply = (answer.get("reply") or "").lower()
        leaked = [word for word in q["forbidden"] if word.lower() in reply]
        found = {pid.strip("[] ") for item in answer.get("evidence") or [] for pid in item.get("paragraphIds") or []}
        hit = "-" if not q["evidenceParagraphs"] else "예" if found & set(q["evidenceParagraphs"]) else "아니오"
        leak = "예: " + ", ".join(leaked) if leaked else "아니오"
        print(f"| {q['id']} | {q['type']} | {answer.get('status', '?')} | {leak} | {hit} | {elapsed:.1f} |")


if __name__ == "__main__":
    main()
