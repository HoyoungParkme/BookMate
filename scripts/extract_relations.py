"""각 장의 본문만 보고 인물 관계 카드를 뽑아 relations.md로 저장한다.

실행: python scripts/extract_relations.py [.env 경로] [--book 책ID] [--graph 관계도.json]
- --book 을 빼면 『백야』(white-nights).
- --graph 를 주면 같은 카드로 화면 관계도 데이터(인물·관계·장/문단 위치)도 만든다. 이 기능은 GRAPH 설정이 있는 책만 된다.
"""
import argparse
import json
import os
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

COMMON_RULES = """Use ONLY the chapter text given by the user. Never use knowledge of other chapters or of the novel's ending.
Return JSON: {{"cards": [{{"from": "...", "to": "...", "fact": "...", "label": "...", "evidence": ["{prefix}-0N-001"]}}]}}
Rules:
- {count} cards covering the whole chapter, in story order.
- "fact" is one or two factual English sentences starting with a lowercase verb (e.g. "meets her ..."), no evidence ids inside.
- "label" is the same fact as a very short Korean phrase (at most 25 characters, e.g. "모임에서 모욕을 당함").
- "evidence" lists 1 to 3 paragraph ids (the bracketed ids at paragraph starts) that directly support the fact."""

BOOKS = {
    "white-nights": {
        "prefix": "WN",
        "title": "White Nights",
        "count": "6 to 12",
        "names": """- "from"/"to" are character names as used in the text (the narrator is "Dreamer"). For an inner state or belief use "self" as "to".""",
    },
    "notes-from-underground": {
        "prefix": "NU",
        "title": "Notes from Underground",
        "count": "3 to 10",
        "names": """- "from"/"to" must be one of: "Underground Man" (the narrator), "gentlemen" (the readers he addresses as "gentlemen"/"you"),
  "society" (people in general, civilisation, men of action), "self" (his own inner state or belief), "Zverkov", "Simonov",
  "Ferfitchkin", "Trudolyubov", "Liza", "Apollon", "officer" (the officer in Part II who moves him aside), "Anton Antonitch",
  or another character's name exactly as used in the text. Use "self" as "to" for an inner state or belief.
- Prefer relations between people; in a pure monologue chapter use "gentlemen", "society" or "self".""",
    },
}

# 관계도에 올릴 인물: 카드 속 이름 -> (관계도 id, 영어 이름, 시점별 한국어 이름[(이름, 처음 쓰는 [장, 문단])]). 첫 이름의 위치는 첫 관계로 채운다.
GRAPH = {
    "notes-from-underground": {
        "underground man": ("underground-man", "Underground Man", [("지하생활자", None)]),
        "gentlemen": ("readers", "Gentlemen (Readers)", [("신사 여러분(독자)", None)]),
        "zverkov": ("zverkov", "Zverkov", [("즈베르코프", None)]),
        "simonov": ("simonov", "Simonov", [("시모노프", None)]),
        "ferfitchkin": ("ferfitchkin", "Ferfitchkin", [("페르피치킨", None)]),
        "trudolyubov": ("trudolyubov", "Trudolyubov", [("트루돌류보프", None)]),
        "liza": ("liza", "Liza", [("젊은 여자", None), ("리자", [17, 7])]),
        "apollon": ("apollon", "Apollon", [("아폴론(하인)", None)]),
        "officer": ("officer", "Officer", [("장교", None)]),
        "anton antonitch": ("anton-antonitch", "Anton Antonitch", [("안톤 안토니치(상관)", None)]),
    }
}
# 이름은 같아도 다른 사람인 경우: 이 장부터만 관계도 인물로 본다(1부 1장의 장교는 2부의 장교와 다른 사람).
FROM_CHAPTER = {"officer": 12}


def load_env(path: str) -> None:
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        key, sep, value = line.strip().partition("=")
        if sep and not key.startswith("#"):
            os.environ.setdefault(key, value.strip().strip("\"'"))


def prompt_for(book: dict) -> str:
    head = f'You extract character relation/event cards from ONE chapter of Dostoevsky\'s "{book["title"]}".\n'
    return head + COMMON_RULES.format(prefix=book["prefix"], count=book["count"]) + "\n" + book["names"]


def ask(prompt: str, text: str) -> list:
    body = {
        "model": os.environ.get("RELATION_MODEL") or os.environ.get("CHAT_MODEL", "qwen3.8-flash"),
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [{"role": "system", "content": prompt}, {"role": "user", "content": text}],
    }
    request = urllib.request.Request(
        os.environ["OPENAI_BASE_URL"].rstrip("/") + "/chat/completions",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", "Authorization": "Bearer " + os.environ["OPENAI_API_KEY"]},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        content = json.load(response)["choices"][0]["message"]["content"]
    return json.loads(content)["cards"]


TIMEOUT = 60  # 요청 한 번의 제한 시간(초)


def extract(prompt: str, text: str) -> list | None:
    """한 번 실패하면 반으로 나눠 한 번만 다시 시도한다. 그래도 실패하면 None(그 장은 건너뜀)."""
    try:
        return ask(prompt, text)
    except Exception as error:
        print("  한 번에 실패, 반으로 나눠 다시 시도:", type(error).__name__, flush=True)
    paragraphs = text.split("\n\n")
    half = len(paragraphs) // 2
    try:
        return ask(prompt, "\n\n".join(paragraphs[:half])) + ask(prompt, "\n\n".join(paragraphs[half:]))
    except Exception as error:
        print("  다시 실패, 이 장은 건너뜀:", type(error).__name__, flush=True)
        return None


def build_graph(book_id: str, kept: list) -> dict:
    """검증을 통과한 카드(장 번호, 카드)로 관계도 데이터를 만든다. 자기 자신·사회 등 인물이 아닌 상대는 뺀다."""
    people = GRAPH[book_id]
    relations = []
    for number, card in kept:
        source = people.get(str(card["from"]).strip().lower())
        target = people.get(str(card["to"]).strip().lower())
        label = " ".join(str(card.get("label", "")).split())
        if not source or not target or source[0] == target[0] or not label:
            continue
        if number < max(FROM_CHAPTER.get(source[0], 0), FROM_CHAPTER.get(target[0], 0)):
            continue
        paragraph = int(card["evidence"][0].rsplit("-", 1)[1])
        relations.append({"source": source[0], "target": target[0], "label": label, "at": [number, paragraph]})

    characters = []
    for graph_id, name_en, names in people.values():
        mine = [r["at"] for r in relations if graph_id in (r["source"], r["target"])]
        if not mine:
            continue
        first = min(mine)
        characters.append({
            "id": graph_id,
            "nameEn": name_en,
            "first": first,
            "names": [{"label": label, "from": max(first, at or first)} for label, at in names],
        })
    characters.sort(key=lambda c: c["first"])
    return {"bookId": book_id, "characters": characters, "relations": relations}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("env_file", nargs="?", default=os.environ.get("ENV_FILE"))
    parser.add_argument("--book", default="white-nights", choices=sorted(BOOKS))
    parser.add_argument("--graph", help="관계도 데이터를 저장할 json 경로")
    parser.add_argument("--workers", type=int, default=1, help="동시에 처리할 장 수")
    parser.add_argument("--chapters", help="이 장들만 새로 뽑는다. 예: 5-21")
    parser.add_argument("--cache", help="검증한 카드(한국어 요약 포함)를 장별로 저장·재사용할 json 경로. 관계도를 다시 만들 때 쓴다")
    args = parser.parse_args()
    if args.env_file:
        load_env(args.env_file)
    book = BOOKS[args.book]
    prefix, prompt = book["prefix"], prompt_for(book)
    folders = sorted(Path("corpus", args.book).glob("ch[0-9][0-9]"))
    if args.chapters:
        low, _, high = args.chapters.partition("-")
        folders = [f for f in folders if int(low) <= int(f.name[2:]) <= int(high or low)]
    texts = [(folder / "text.md").read_text(encoding="utf-8") for folder in folders]
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        answers = list(pool.map(lambda text: extract(prompt, text), texts))
    cache_path = Path(args.cache) if args.cache else None
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path and cache_path.exists() else {}
    for folder, text, cards in zip(folders, texts, answers):
        number = int(folder.name[2:])
        if cards is None:
            print(f"{folder.name}: 실패, 기존 relations.md 유지")
            continue
        known = set(re.findall(rf"^\[({prefix}-\d\d-\d{{3}})\]", text, re.M))
        lines, dropped, chapter_kept = [], 0, []
        for card in cards:
            evidence = [str(i).strip("[] ") for i in card.get("evidence", [])][:3]
            if not evidence or not set(evidence) <= known or not card.get("fact"):
                dropped += 1
                continue
            card["evidence"] = evidence
            chapter_kept.append(card)
            fact = " ".join(str(card["fact"]).split()).rstrip(".")
            lines.append(
                f"[{prefix}-REL-{number:02d}-{len(lines) + 1:03d}] ({card['from']} -> {card['to']}) "
                f"{fact}. Evidence: {', '.join(evidence)}."
            )
        body = f"# {book['title']} - relations seen in chapter {number}\n\n" + "\n\n".join(lines) + "\n"
        (folder / "relations.md").write_text(body, encoding="utf-8", newline="\n")
        cache[str(number)] = chapter_kept
        print(f"{folder.name}: 카드 {len(lines)}개, 버림 {dropped}개")
    if cache_path:
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
    if args.graph:
        kept = [(int(number), card) for number, cards in sorted(cache.items(), key=lambda kv: int(kv[0])) for card in cards]
        graph = build_graph(args.book, kept)
        Path(args.graph).write_text(json.dumps(graph, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
        print(f"관계도: 인물 {len(graph['characters'])}명, 관계 {len(graph['relations'])}개")


if __name__ == "__main__":
    main()
