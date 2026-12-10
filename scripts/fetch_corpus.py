"""『백야』와 『지하로부터의 수기』 영어 공개 번역을 내려받아 장마다 폴더로 나눈다. 저장소 루트에서 실행한다."""
import json
import re
import urllib.request
from pathlib import Path

URL = "https://www.gutenberg.org/cache/epub/36034/pg36034.txt"
OUT = Path("corpus/white-nights")
OUT_NU = Path("corpus-extra/notes-from-underground")
CHAPTERS = [
    ("FIRST NIGHT", "첫째 밤"),
    ("SECOND NIGHT", "둘째 밤"),
    ("THIRD NIGHT", "셋째 밤"),
    ("FOURTH NIGHT", "넷째 밤"),
    ("MORNING", "아침"),
]
ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"]


def write_book(out: Path, code: str, name: str, meta: dict, characters: list, parts: list) -> None:
    """parts 는 (영어 제목, 한국어 제목, 본문 줄 목록)의 목록이다. 장 폴더와 book.json 을 쓴다."""
    chapters = []
    for n, (en, ko, body) in enumerate(parts, start=1):
        paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", "\n".join(body))]
        paragraphs = [p for p in paragraphs if p and not p.startswith("[Footnote")]
        text = [f"# {name} - {en} (chapter {n})", ""]
        for k, p in enumerate(paragraphs, start=1):
            text += [f"[{code}-{n:02d}-{k:03d}] {p}", ""]
        folder = out / f"ch{n:02d}"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "text.md").write_text("\n".join(text), encoding="utf-8")
        chapters.append({"id": n, "title": ko, "titleEn": en, "paragraphs": len(paragraphs)})
    book = {**meta, "author": "표도르 도스토옙스키", "chapters": chapters, "characters": characters}
    (out / "book.json").write_text(json.dumps(book, ensure_ascii=False, indent=2), encoding="utf-8")
    print(out, [c["paragraphs"] for c in chapters])


def main() -> None:
    req = urllib.request.Request(URL, headers={"User-Agent": "bookmate-hackathon"})
    lines = urllib.request.urlopen(req, timeout=60).read().decode("utf-8-sig").splitlines()
    starts = [next(i for i, line in enumerate(lines) if line.strip() == en) for en, _ in CHAPTERS]
    end = next(i for i in range(starts[-1], len(lines)) if lines[i].strip().startswith("NOTES FROM UNDERGROUND"))
    bounds = starts + [end]
    parts = [(en.title(), ko, lines[bounds[n] + 1 : bounds[n + 1]]) for n, (en, ko) in enumerate(CHAPTERS)]
    write_book(OUT, "WN", "White Nights", {"id": "white-nights", "title": "백야"}, [{"id": "dreamer", "name": "몽상가"}], parts)

    # 지하로부터의 수기: 백야 바로 뒤부터 "A FAINT HEART" 앞까지. 로마 숫자만 있는 줄이 장의 시작이다.
    nu_end = next(i for i in range(end, len(lines)) if lines[i] == "A FAINT HEART")
    part2 = next(i for i in range(end, nu_end) if lines[i].strip() == "PART II")
    heads = [i for i in range(end, nu_end) if lines[i] in ROMAN]
    parts = []
    for n, h in enumerate(heads):
        part, sec = (1, n + 1) if h < part2 else (2, n - 10)
        stop = min(x for x in heads + [part2, nu_end] if x > h)
        parts.append((f"Part {'I' * part}, Section {ROMAN[sec - 1]}", f"{part}부 {sec}장", lines[h + 1 : stop]))
    meta = {"id": "notes-from-underground", "title": "지하로부터의 수기"}
    write_book(OUT_NU, "NU", "Notes from Underground", meta, [{"id": "underground-man", "name": "지하생활자"}], parts)


if __name__ == "__main__":
    main()
