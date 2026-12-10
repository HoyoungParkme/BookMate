import { bookLook } from "../content";
import type { Book } from "../types";

interface Props {
  books: Book[];
  bookId: string | null;
  onPick: (bookId: string) => void;
  /** 첫 화면(이어 읽기 카드)에서 고른 장. 대화 전 화면에서만 쓴다 */
  readTo?: number | null;
  /** 사이드바와 같은 장 고르기 핸들러(App 의 pickChapter) */
  onPickChapter?: (chapterId: number) => void;
  /** 대화가 시작되면 선반을 얇은 책등 줄로 접는다 */
  compact?: boolean;
}

/** 대화 전: 지금 책의 "이어 읽기" 카드(장 고르기 칩 + 다른 책). 대화 중: 얇은 책등 줄. App 에서 쓴다. */
export default function BookShelf({ books, bookId, onPick, readTo = null, onPickChapter = () => {}, compact = false }: Props) {
  if (compact) {
    return (
      <nav className="shelf-strip" aria-label="읽을 책 바꾸기">
        <span className="shelf-strip-label">서재</span>
        {books.map((book) => {
          const look = bookLook(book.id);
          const current = book.id === bookId;
          return (
            <button
              key={book.id}
              type="button"
              className={`spine${current ? " is-current" : ""}`}
              style={{ ["--cover" as string]: look.cover }}
              aria-pressed={current}
              title={current ? "지금 읽는 책" : `${book.title}로 바꾸기 (대화가 새로 시작됩니다)`}
              onClick={() => onPick(book.id)}
            >
              {book.title}
            </button>
          );
        })}
      </nav>
    );
  }
  const book = books.find((b) => b.id === bookId) ?? null;
  if (!book) return null;
  const look = bookLook(book.id);
  const others = books.filter((b) => b.id !== book.id);
  const picked = book.chapters.find((c) => c.id === readTo);
  return (
    <section className="openbook" aria-label="읽을 범위 고르기">
      {/* 왼쪽 면: 속표지 */}
      <div className="openbook-page openbook-left" style={{ ["--cover" as string]: look.cover }}>
        <span className="openbook-ribbon" aria-hidden="true" />
        <p className="openbook-author">{book.author}</p>
        <h2 className="openbook-title">{book.title}</h2>
        {look.titleEn && <p className="openbook-en">{look.titleEn}</p>}
        <p className="openbook-year">{look.year}</p>
        {others.length > 0 && (
          <p className="openbook-others">
            {others.map((b) => (
              <button key={b.id} type="button" onClick={() => onPick(b.id)}>
                다른 책 · {b.title} →
              </button>
            ))}
          </p>
        )}
      </div>
      {/* 오른쪽 면: 목차. 읽은 곳까지 누르면 그 장까지가 검색 범위가 된다 */}
      <div className="openbook-page openbook-right">
        <h3 className="openbook-toc-head" id="toc-head">
          목차 <small>읽은 곳까지 눌러 주세요</small>
        </h3>
        <ol
          className={`openbook-toc${book.chapters.length > 8 ? " is-long" : ""}`}
          role="radiogroup"
          aria-labelledby="toc-head"
        >
          {book.chapters.map((c) => {
            const current = c.id === readTo;
            const read = readTo != null && c.id < readTo;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={current}
                  className={`toc-row${current ? " is-current" : ""}${read ? " is-read" : ""}`}
                  onClick={() => onPickChapter(c.id)}
                >
                  <span className="toc-mark" aria-hidden="true">
                    {read || current ? "✓" : ""}
                  </span>
                  <span className="toc-title">{c.title}</span>
                  <span className="toc-dots" aria-hidden="true" />
                  <span className="toc-num">{c.paragraphs}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="openbook-foot">
          {picked ? `${picked.title}까지 읽었어요 · 아래에서 질문하세요` : "여기까지 읽은 인물과 대화합니다"}
        </p>
      </div>
    </section>
  );
}
