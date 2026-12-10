import { useEffect, useRef, useState } from "react";
import { fetchBooks, sendChat, MOCK } from "./api";
import type { Book, SourceTarget, ThreadItem, TraceStep } from "./types";
import ChapterPanel from "./components/ChapterPanel";
import ChatThread from "./components/ChatThread";
import LibraryPanel from "./components/LibraryPanel";
import SourceViewer from "./components/SourceViewer";
import TracePanel from "./components/TracePanel";

let nextId = 1;

export default function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState("");
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [pending, setPending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [ragEnabled, setRagEnabled] = useState(true);
  const [deep, setDeep] = useState(false);
  const [question, setQuestion] = useState("");
  const [source, setSource] = useState<SourceTarget | null>(null);
  // 범위가 바뀌면 세션을 새로 시작한다. 늦게 도착한 이전 세션 응답은 epoch 비교로 버린다.
  const sessionId = useRef<string | undefined>(undefined);
  const epoch = useRef(0);

  useEffect(() => {
    fetchBooks()
      .then(setBooks)
      .catch((e: Error) => setLoadError(e.message));
  }, []);

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  const book = books.find((b) => b.id === bookId) ?? books[0] ?? null;
  const character = book?.characters[0];
  const characterName = character?.name ?? "인물";

  /** 책을 바꾸면 장 선택·대화·세션을 비운다. */
  function selectBook(id: string) {
    setBookId(id);
    setSelected([]);
    epoch.current += 1;
    sessionId.current = undefined;
    setPending(false);
    setTrace([]);
    setSource(null);
    setThread([]);
  }

  function changeSelection(ids: number[]) {
    if (!book) return;
    const sorted = [...ids].sort((a, b) => a - b);
    setSelected(sorted);
    epoch.current += 1;
    sessionId.current = undefined;
    setPending(false);
    setTrace([]);
    setSource(null);
    const titles = book.chapters.filter((c) => sorted.includes(c.id)).map((c) => c.title);
    setThread(
      titles.length
        ? [{ kind: "notice", id: nextId++, text: `선택한 범위: ${titles.join(", ")} — 새 대화` }]
        : [],
    );
  }

  async function submit() {
    const q = question.trim();
    if (!book || !character || !q || pending || selected.length === 0) return;
    const myEpoch = epoch.current;
    setQuestion("");
    setThread((t) => [...t, { kind: "user", id: nextId++, text: q }]);
    setPending(true);
    try {
      const res = await sendChat({
        bookId: book.id,
        characterId: character.id,
        chapters: selected,
        question: q,
        sessionId: sessionId.current,
        ragEnabled,
        deep,
      });
      if (myEpoch !== epoch.current) return;
      sessionId.current = res.sessionId;
      setTrace(res.trace ?? []);
      setThread((t) => [...t, { kind: "reply", id: nextId++, data: res }]);
    } catch (e) {
      if (myEpoch !== epoch.current) return;
      setThread((t) => [...t, { kind: "error", id: nextId++, text: (e as Error).message }]);
    } finally {
      if (myEpoch === epoch.current) setPending(false);
    }
  }

  const noSelection = selected.length === 0;

  return (
    <div className="app">
      <header className="header">
        <h1 className="brand">BookMate</h1>
        {book && (
          <label className="header-book">
            <select className="book-select" value={book.id} onChange={(e) => selectBook(e.target.value)} aria-label="작품 선택">
              {books.map((b) => (
                <option key={b.id} value={b.id}>
                  『{b.title}』
                </option>
              ))}
            </select>{" "}
            <span className="muted">{book.author}</span>
          </label>
        )}
        {MOCK && <span className="badge">목 모드</span>}
        <p className="header-character">대화 상대: {characterName}</p>
      </header>

      <main className="chat">
        {loadError && <p className="error-box">책 정보를 불러오지 못했습니다: {loadError}</p>}
        <ChatThread items={thread} characterName={characterName} pending={pending} elapsed={elapsed} onOpenSource={setSource} />
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            className="composer-input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            disabled={noSelection || pending || !book}
            placeholder={noSelection ? "장을 먼저 골라 주세요" : `${characterName}에게 물어보세요`}
            aria-label="질문 입력"
          />
          <button className="btn-primary" type="submit" disabled={noSelection || pending || !question.trim()}>
            보내기
          </button>
        </form>
        {noSelection && <p className="composer-hint">장을 먼저 골라 주세요</p>}
      </main>

      <aside className="side">
        <LibraryPanel onBooks={setBooks} />
        <ChapterPanel
          chapters={book?.chapters ?? []}
          selected={selected}
          onChange={changeSelection}
          characterName={characterName}
        />
        <TracePanel
          trace={trace}
          pending={pending}
          elapsed={elapsed}
          ragEnabled={ragEnabled}
          onToggleRag={setRagEnabled}
          deep={deep}
          onToggleDeep={setDeep}
        />
      </aside>

      {book && source && (
        <SourceViewer bookId={book.id} selected={selected} target={source} onClose={() => setSource(null)} />
      )}
    </div>
  );
}
