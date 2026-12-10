import type { Book } from "../types";

interface Props {
  book: Book;
  /** 읽은 마지막 장. 아직 안 골랐으면 null */
  readTo: number | null;
  onPick: (chapterId: number) => void;
}

// 표지 색. 장 순서대로 돌려 쓴다 (밤 → 새벽으로 밝아지는 순서).
const COVERS = ["#2d4a63", "#3f6f8f", "#a4432a", "#c9762f", "#d9c56a", "#6b7f5a", "#7a4b6d"];

/** 장을 선반에 세운 책으로 보여 주는 선택기. 누른 책까지가 읽은 범위가 된다. App 에서 쓴다. */
export default function ChapterShelf({ book, readTo, onPick }: Props) {
  return (
    <section className="shelf" aria-label="읽은 범위 고르기">
      <header className="shelf-head">
        <p className="shelf-title">
          {book.title}
          <span>{book.chapters.length}권으로 나눈 한 편의 이야기</span>
        </p>
        <p className="shelf-meta">
          {book.author}
          <span>{readTo == null ? "읽은 곳의 책을 고르세요" : "밝은 책까지만 기억합니다"}</span>
        </p>
      </header>
      <div className="shelf-row">
        {book.chapters.map((chapter, index) => {
          const read = readTo != null && chapter.id <= readTo;
          const current = chapter.id === readTo;
          return (
            <button
              key={chapter.id}
              type="button"
              className={`volume${read ? " is-read" : ""}${current ? " is-current" : ""}`}
              style={{ ["--cover" as string]: COVERS[index % COVERS.length] }}
              aria-pressed={current}
              aria-label={`${chapter.title}까지 읽음`}
              onClick={() => onPick(chapter.id)}
            >
              <span className="volume-no">{String(index + 1).padStart(2, "0")}</span>
              <span className="volume-title">{chapter.title}</span>
              <span className="volume-en">{chapter.titleEn}</span>
              <span className="volume-count">{chapter.paragraphs}문단</span>
            </button>
          );
        })}
      </div>
      <div className="shelf-board" aria-hidden="true" />
    </section>
  );
}
