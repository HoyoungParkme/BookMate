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
  return (
    <section className="landing" aria-label="이어 읽기">
      <div className="landing-card">
        <div className="landing-cover" style={{ ["--cover" as string]: look.cover }} aria-hidden="true">
          <span className="landing-cover-title">{book.title}</span>
          {look.titleEn && <span className="landing-cover-en">{look.titleEn}</span>}
        </div>
        <div className="landing-body">
          <p className="landing-meta">
            {[book.author, look.year || null, `${book.chapters.length}장`].filter(Boolean).join(" · ")}
          </p>
          <h2 className="landing-title" id="landing-progress">
            어디까지 읽었나요?
          </h2>
          <p className="landing-sub">
            고른 장까지만 인물이 기억하고, AutoRAG도 그 장 안의 원문에서만 근거를 찾아요.
          </p>
          <div className="landing-chips" role="radiogroup" aria-labelledby="landing-progress">
            {book.chapters.map((c) => {
              const current = c.id === readTo;
              const read = readTo != null && c.id < readTo;
              return (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={current}
                  className={`landing-chip${current ? " is-current" : ""}${read ? " is-read" : ""}`}
                  title={`${c.paragraphs}문단`}
                  onClick={() => onPickChapter(c.id)}
                >
                  {c.title}
                </button>
              );
            })}
          </div>
          {others.length > 0 && (
            <p className="landing-others">
              다른 책
              {others.map((b) => (
                <button key={b.id} type="button" className="landing-other" onClick={() => onPick(b.id)}>
                  <span className="landing-other-dot" style={{ background: bookLook(b.id).cover }} aria-hidden="true" />
                  {b.title}
                </button>
              ))}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
