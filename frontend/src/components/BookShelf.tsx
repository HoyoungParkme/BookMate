import { bookLook } from "../content";
import type { Book } from "../types";

interface Props {
  books: Book[];
  bookId: string | null;
  onPick: (bookId: string) => void;
}

/** 서재의 책을 선반에 세워 보여 주는 책 고르기. 장(읽은 범위)은 왼쪽 목록에서 고른다. App 에서 쓴다. */
export default function BookShelf({ books, bookId, onPick }: Props) {
  return (
    <section className="shelf" aria-label="읽을 책 고르기">
      <header className="shelf-head">
        <p className="shelf-title">
          서재
          <span>책 {books.length}권 · 원문에서만 답하는 인물들</span>
        </p>
        <p className="shelf-meta">
          AutoRAG 색인
          <span>책을 고른 뒤 왼쪽에서 읽은 곳을 고르세요</span>
        </p>
      </header>
      <div className="shelf-row">
        {books.map((book) => {
          const look = bookLook(book.id);
          const current = book.id === bookId;
          return (
            <button
              key={book.id}
              type="button"
              className={`volume${current ? " is-read is-current" : ""}`}
              style={{ ["--cover" as string]: look.cover }}
              aria-pressed={current}
              aria-label={`${book.title} 고르기`}
              onClick={() => onPick(book.id)}
            >
              <span className="volume-no">{look.year || ""}</span>
              <span className="volume-title">{book.title}</span>
              <span className="volume-en">{look.titleEn}</span>
              <span className="volume-count">
                {book.author} · {book.chapters.length}장
              </span>
            </button>
          );
        })}
      </div>
      <div className="shelf-board" aria-hidden="true" />
    </section>
  );
}
