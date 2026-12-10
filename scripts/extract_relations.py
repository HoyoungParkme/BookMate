"""『백야』 각 장의 본문만 보고 인물 관계 카드를 뽑아 relations.md로 저장한다. 실행: python scripts/extract_relations.py [.env 경로]"""
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

BOOK = Path("corpus/white-nights")
PROMPT = """You extract character relation/event cards from ONE chapter of Dostoevsky's "White Nights".
Use ONLY the chapter text given by the user. Never use knowledge of other chapters or of the novel's ending.
Return JSON: {"cards": [{"from": "...", "to": "...", "fact": "...", "evidence": ["WN-0N-001"]}]}
Rules:
- 6 to 12 cards covering the whole chapter, in story order.
- "from"/"to" are character names as used in the text (the narrator is "Dreamer"). For an inner state or belief use "self" as "to".
- "fact" is one or two factual English sentences starting with a lowercase verb (e.g. "meets her ..."), no evidence ids inside.
- "evidence" lists 1 to 3 paragraph ids (the bracketed ids at paragraph starts) that directly support the fact."""


def load_env(path: str) -> None:
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and not key.startswith("#"):
            os.environ.setdefault(key, value.strip().strip("\"'"))


def ask(text: str) -> list:
    body = {
        "model": os.environ.get("CHAT_MODEL", "qwen3.8-flash"),
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": PROMPT}, {"role": "user", "content": text}],
    }
    request = urllib.request.Request(
        os.environ["OPENAI_BASE_URL"].rstrip("/") + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
    )
    with urllib.request.urlopen(request, timeout=180) as response:
        content = json.load(response)["choices"][0]["message"]["content"]
    return json.loads(content)["cards"]


def extract(text: str) -> list:
    try:
        return ask(text)
    except Exception as error:  # 너무 길어 실패하면 반으로 나눠 한 번만 다시 시도한다
        print("  한 번에 실패, 반으로 나눠 다시 시도:", type(error).__name__)
        paragraphs = text.split("\n\n")
        half = len(paragraphs) // 2
        return ask("\n\n".join(paragraphs[:half])) + ask("\n\n".join(paragraphs[half:]))


def main() -> None:
    env_file = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("ENV_FILE")
    if env_file:
        load_env(env_file)
    for folder in sorted(BOOK.glob("ch[0-9][0-9]")):
        number = int(folder.name[2:])
        text = (folder / "text.md").read_text(encoding="utf-8")
        known = set(re.findall(r"^\[(WN-\d\d-\d{3})\]", text, re.M))
        lines, dropped = [], 0
        for card in extract(text):
            evidence = [str(i).strip("[] ") for i in card.get("evidence", [])][:3]
            if not evidence or not set(evidence) <= known:
                dropped += 1
                continue
            fact = " ".join(str(card["fact"]).split()).rstrip(".")
            lines.append(
                f"[WN-REL-{number:02d}-{len(lines) + 1:03d}] ({card['from']} -> {card['to']}) "
                f"{fact}. Evidence: {', '.join(evidence)}."
            )
        body = f"# White Nights - relations seen in chapter {number}\n\n" + "\n\n".join(lines) + "\n"
        (folder / "relations.md").write_text(body, encoding="utf-8", newline="\n")
        print(f"{folder.name}: 카드 {len(lines)}개, 버림 {dropped}개")


if __name__ == "__main__":
    main()
