"""『백야』 영어 공개 번역을 내려받아 장마다 폴더로 나눈다. 저장소 루트에서 실행한다."""
import json
import re
import urllib.request
from pathlib import Path

URL = "https://www.gutenberg.org/cache/epub/36034/pg36034.txt"
OUT = Path("corpus/white-nights")
CHAPTERS = [
    ("FIRST NIGHT", "첫째 밤"),
    ("SECOND NIGHT", "둘째 밤"),
    ("THIRD NIGHT", "셋째 밤"),
    ("FOURTH NIGHT", "넷째 밤"),
    ("MORNING", "아침"),
]


def main() -> None:
    req = urllib.request.Request(URL, headers={"User-Agent": "bookmate-hackathon"})
    lines = urllib.request.urlopen(req, timeout=60).read().decode("utf-8-sig").splitlines()
    starts = [next(i for i, line in enumerate(lines) if line.strip() == en) for en, _ in CHAPTERS]
    end = next(i for i in range(starts[-1], len(lines)) if lines[i].strip().startswith("NOTES FROM UNDERGROUND"))
    bounds = starts + [end]
    chapters = []
    for n, (en, ko) in enumerate(CHAPTERS, start=1):
        body = "\n".join(lines[bounds[n - 1] + 1 : bounds[n]])
        paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", body)]
        paragraphs = [p for p in paragraphs if p]
        text = [f"# White Nights - {en.title()} (chapter {n})", ""]
        for k, p in enumerate(paragraphs, start=1):
            text += [f"[WN-{n:02d}-{k:03d}] {p}", ""]
        folder = OUT / f"ch{n:02d}"
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "text.md").write_text("\n".join(text), encoding="utf-8")
        chapters.append({"id": n, "title": ko, "titleEn": en.title(), "paragraphs": len(paragraphs)})
    book = {
        "id": "white-nights",
        "title": "백야",
        "author": "표도르 도스토옙스키",
        "chapters": chapters,
        "characters": [{"id": "dreamer", "name": "몽상가"}],
    }
    (OUT / "book.json").write_text(json.dumps(book, ensure_ascii=False, indent=2), encoding="utf-8")
    print(chapters)


if __name__ == "__main__":
    main()
