import type { ReactNode } from "react";
import { bookLook } from "../content";
import type { GraphView } from "../graph";
import type { Book } from "../types";

interface Props {
  books: Book[];
  book: Book | null;
  readTo: number | null;
  loading: boolean;
  onPickBook: (id: string) => void;
  onPickChapter: (id: number) => void;
  graph: GraphView | null;
  graphAvailable: boolean;
  onOpenGraph: () => void;
  library?: ReactNode;
}

/** 왼쪽: 읽고 있는 책과 "어디까지 읽었나요?" 선택 */
export default function Sidebar(props: Props) {
  const { books, book, readTo, loading, onPickBook, onPickChapter, graph, graphAvailable, onOpenGraph } = props;
  const chapters = book?.chapters ?? [];
  const remaining = readTo == null ? 0 : chapters.filter((c) => c.id > readTo).length;

  return (
    <aside className="sidebar" aria-label="읽기 범위">
      <section className="side-block">
        <h2 className="side-label">읽고 있는 책</h2>
        <div className="book-list">
          {loading && <div className="book-card skeleton" aria-hidden="true" />}
          {books.map((b) => {
            const look = bookLook(b.id);
            const active = b.id === book?.id;
            return (
              <button
                key={b.id}
                type="button"
                className={`book-card${active ? " is-active" : ""}`}
                aria-pressed={active}
                onClick={() => onPickBook(b.id)}
              >
                <span className="book-cover" style={{ background: look.cover }} aria-hidden="true" />
                <span className="book-text">
                  <span className="book-title">{b.title}</span>
                  <span className="book-meta">
                    {[look.titleEn, look.year || null].filter(Boolean).join(" · ") || b.author}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="side-block">
        <h2 className="side-label" id="progress-label">
          어디까지 읽었나요?
        </h2>
        <div className="chapter-list" role="radiogroup" aria-labelledby="progress-label">
          {chapters.map((c) => {
            const read = readTo != null && c.id <= readTo;
            const current = c.id === readTo;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={current}
                className={`chapter${current ? " is-current" : ""}${read ? " is-read" : ""}`}
                onClick={() => onPickChapter(c.id)}
              >
                <span className="chapter-dot" aria-hidden="true" />
                <span className="chapter-title">{c.title}</span>
                <span className="chapter-count">{c.paragraphs}문단</span>
              </button>
            );
          })}
        </div>
        <p className={`scope-note${readTo == null ? " is-empty" : ""}`}>
          {readTo == null
            ? "읽은 곳까지 고르면, 인물은 그 부분까지만 기억하고 답해요."
            : remaining > 0
              ? `뒤의 ${remaining}개 장은 답변 근거에서 빠집니다. 결말을 물어도 미리 알려 주지 않아요.`
              : "끝까지 읽으셨네요. 모든 장에서 근거를 찾습니다."}
        </p>
      </section>

      {graphAvailable && (
        <button type="button" className="graph-link" onClick={onOpenGraph}>
          <strong>인물 관계도</strong>
          <span>
            {graph && readTo != null
              ? `${chapters.find((c) => c.id === readTo)?.title}까지 ${graph.people.length}명 · 관계 ${graph.relations.length}개`
              : "읽은 곳까지 나온 인물과 관계를 봐요"}
          </span>
        </button>
      )}

      {props.library}
    </aside>
  );
}
