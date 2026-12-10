import { useEffect, useMemo, useRef, useState } from "react";
import { fetchBooks, sendChatStream } from "./api";
import { bookLook, josa } from "./content";
import type { Book, SourceTarget, ThreadItem } from "./types";
import Sidebar from "./components/Sidebar";
import LibraryPanel from "./components/LibraryPanel";
import SourceViewer from "./components/SourceViewer";
import ChatThread from "./components/ChatThread";
import BookShelf from "./components/BookShelf";
import SidePanel, { type PanelTab } from "./components/SidePanel";
import RelationView, { type GraphSelection } from "./components/RelationView";
import RelationPanel from "./components/RelationPanel";
import { graphUntil, hasGraph, pairKey, type GraphView } from "./graph";

type View = "chat" | "graph";

let nextId = 1;

export default function App() {
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [readTo, setReadTo] = useState<number | null>(null);
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [pending, setPending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [ragEnabled, setRagEnabled] = useState(true);
  const [deep, setDeep] = useState(false);
  const [question, setQuestion] = useState("");
  const [activeReplyId, setActiveReplyId] = useState<number | null>(null);
  const [focusedEvidence, setFocusedEvidence] = useState<number | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>("evidence");
  const [panelOpen, setPanelOpen] = useState(false);
  const [source, setSource] = useState<SourceTarget | null>(null);
  const [view, setView] = useState<View>("chat");
  const [graphSel, setGraphSel] = useState<GraphSelection>(null);
  // 범위가 바뀌면 세션을 새로 시작한다. 늦게 도착한 이전 세션 응답은 epoch 비교로 버린다.
  const sessionId = useRef<string | undefined>(undefined);
  const epoch = useRef(0);
  // 답이 흘러나오는 동안 새 질문이 겹쳐 들어가지 않게 막는다.
  const busy = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  function loadBooks() {
    setLoading(true);
    setLoadError("");
    fetchBooks()
      .then((list) => {
        setBooks(list);
        setBookId((cur) => cur ?? list[0]?.id ?? null);
      })
      .catch((e: Error) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(loadBooks, []);

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  const book = books.find((b) => b.id === bookId) ?? null;
  const character = book?.characters[0];
  const characterName = character?.name ?? "인물";
  const chapters = book?.chapters ?? [];
  // 원문 보기가 이 배열을 effect 의존성으로 쓰므로 범위가 바뀔 때만 새로 만든다.
  const selected = useMemo(
    () => (readTo == null ? [] : chapters.filter((c) => c.id <= readTo).map((c) => c.id)),
    [chapters, readTo],
  );
  const readToTitle = chapters.find((c) => c.id === readTo)?.title ?? "";
  const look = bookLook(book?.id ?? "");
  const chapterTitle = (id: number) => chapters.find((c) => c.id === id)?.title ?? `${id}장`;
  const graph: GraphView | null = useMemo(
    () => (book && readTo != null ? graphUntil(book.id, readTo) : null),
    [book, readTo],
  );
  const graphAvailable = book ? hasGraph(book.id) : false;
  // 관계도 데이터가 없는 책으로 바꾸면 질문하기 화면으로 돌아간다.
  const activeView: View = graphAvailable ? view : "chat";

  // 범위가 바뀌어 고른 인물·관계가 사라졌으면 가장 관계가 많은 두 사람으로 다시 고른다.
  useEffect(() => {
    if (!graph) return;
    const valid =
      graphSel != null &&
      (graphSel.kind === "person"
        ? Boolean(graph.byId[graphSel.id])
        : graph.edges.some((e) => pairKey(e.a, e.b) === pairKey(graphSel.a, graphSel.b)));
    if (valid) return;
    const top = [...graph.edges].sort((x, y) => y.count - x.count)[0];
    setGraphSel(top ? { kind: "pair", a: top.a, b: top.b } : graph.people[0] ? { kind: "person", id: graph.people[0].id } : null);
  }, [graph, graphSel]);

  function selectInGraph(sel: GraphSelection) {
    setGraphSel(sel);
    setPanelOpen(true);
  }

  const activeReply = thread.find((t) => t.kind === "reply" && t.id === activeReplyId);
  const activeData = activeReply?.kind === "reply" ? activeReply.data : null;
  const activeQuestion = activeReply?.kind === "reply" ? activeReply.question : "";

  function resetConversation(notice?: string) {
    epoch.current += 1;
    sessionId.current = undefined;
    setPending(false);
    setActiveReplyId(null);
    setFocusedEvidence(null);
    setSource(null);
    setThread(notice ? [{ kind: "notice", id: nextId++, text: notice }] : []);
  }

  function pickBook(id: string) {
    if (id === bookId) return;
    setBookId(id);
    setReadTo(null);
    setGraphSel(null);
    resetConversation();
  }

  function pickChapter(id: number) {
    if (!book || id === readTo) return;
    const title = book.chapters.find((c) => c.id === id)?.title ?? "";
    setReadTo(id);
    resetConversation(thread.some((t) => t.kind !== "notice") ? `${title}까지 읽은 상태로 새 대화를 시작했어요` : undefined);
    inputRef.current?.focus();
  }

  function showEvidence(replyId: number, index: number | null) {
    setActiveReplyId(replyId);
    setFocusedEvidence(index);
    setPanelTab(index == null ? "trace" : "evidence");
    setPanelOpen(true);
  }

  async function ask(raw: string) {
    const q = raw.trim();
    if (!book || !character || !q || pending || busy.current || selected.length === 0) return;
    busy.current = true;
    const myEpoch = epoch.current;
    setQuestion("");
    setThread((t) => [...t, { kind: "user", id: nextId++, text: q }]);
    setPending(true);
    const replyId = nextId++;
    try {
      // 검색 기록·근거가 먼저 오고(trace), 답은 글자가 오는 대로 붙인다(delta).
      await sendChatStream(
        {
          bookId: book.id,
          characterId: character.id,
          chapters: selected,
          question: q,
          sessionId: sessionId.current,
          ragEnabled,
          deep: ragEnabled && deep,
        },
        (event) => {
          if (myEpoch !== epoch.current) return;
          if (event.type === "trace") {
            const data = { sessionId: "", reply: "", interpretation: "", status: "answered" as const, evidence: event.evidence, trace: event.trace };
            setThread((t) => [...t, { kind: "reply", id: replyId, question: q, data, streaming: true }]);
            setActiveReplyId(replyId);
            setFocusedEvidence(null);
            setPending(false);
          } else if (event.type === "delta") {
            setThread((t) =>
              t.map((item) =>
                item.kind === "reply" && item.id === replyId
                  ? { ...item, data: { ...item.data, reply: item.data.reply + event.text } }
                  : item,
              ),
            );
          } else if (event.type === "done") {
            const { type: _type, ...data } = event;
            sessionId.current = data.sessionId;
            setThread((t) => t.map((item) => (item.id === replyId ? { kind: "reply", id: replyId, question: q, data } : item)));
          }
        },
      );
    } catch (e) {
      if (myEpoch !== epoch.current) return;
      setThread((t) => [
        ...t.filter((item) => item.id !== replyId),
        { kind: "error", id: nextId++, question: q, text: (e as Error).message },
      ]);
    } finally {
      if (myEpoch === epoch.current) setPending(false);
      busy.current = false;
    }
  }

  const noSelection = selected.length === 0;
  const evidenceCount = activeData?.evidence.length ?? 0;

  return (
    <div className="app">
      <header className="topbar">
        <h1 className="brand">
          <svg className="brand-mark" viewBox="0 0 16 20" aria-hidden="true">
            <path d="M1 1h14v18l-7-5-7 5z" />
          </svg>
          BookMate
        </h1>
        <p className="tagline">읽은 곳까지만, 원문 문장으로 답합니다</p>
        {book && character && (
          <p className="partner">
            <span className="partner-avatar" style={{ background: look.cover }} aria-hidden="true">
              {characterName.slice(0, 1)}
            </span>
            『{book.title}』의 {characterName}
          </p>
        )}
      </header>

      <Sidebar
        books={books}
        book={book}
        readTo={readTo}
        loading={loading}
        onPickBook={pickBook}
        onPickChapter={pickChapter}
        graph={graph}
        graphAvailable={graphAvailable}
        onOpenGraph={() => setView("graph")}
        library={
          <LibraryPanel
            onBooks={(list) => {
              setBooks(list);
              setBookId((cur) => (cur && list.some((b) => b.id === cur) ? cur : (list[0]?.id ?? null)));
            }}
          />
        }
      />

      <main className="main">
        <div className="main-bar" role="tablist" aria-label="보기">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === "chat"}
            className={`main-tab${activeView === "chat" ? " is-active" : ""}`}
            onClick={() => setView("chat")}
          >
            질문하기
          </button>
          {graphAvailable && (
            <button
              type="button"
              role="tab"
              aria-selected={activeView === "graph"}
              className={`main-tab${activeView === "graph" ? " is-active" : ""}`}
              onClick={() => setView("graph")}
            >
              인물 관계도{graph && <span className="tab-num">{graph.people.length}명</span>}
            </button>
          )}
          {readTo != null && <span className="scope-chip">{readToTitle}까지</span>}
          <button type="button" className="panel-toggle" onClick={() => setPanelOpen(true)}>
            {activeView === "chat" ? (
              <>
                근거 문장{evidenceCount > 0 && <span className="tab-count">{evidenceCount}</span>}
              </>
            ) : (
              "관계 자세히"
            )}
          </button>
        </div>

        {loadError ? (
          <div className="load-error" role="alert">
            <strong>책 목록을 불러오지 못했어요</strong>
            <p>{loadError}</p>
            <button type="button" className="btn-ghost" onClick={loadBooks}>
              다시 불러오기
            </button>
          </div>
        ) : activeView === "graph" ? (
          graph && book ? (
            <div className="graph-scroll">
              <RelationView
                bookTitle={book.title}
                readToTitle={readToTitle}
                chapterTitle={chapterTitle}
                graph={graph}
                selection={graphSel}
                onSelect={selectInGraph}
              />
            </div>
          ) : (
            <div className="thread">
              <div className="intro">
                <h2 className="intro-title">어디까지 읽으셨나요?</h2>
                <p className="intro-body">읽은 곳까지 고르면 그 부분까지 나온 인물과 관계만 관계도로 보여 드려요.</p>
              </div>
            </div>
          )
        ) : (
          <>
          {book && !thread.some((item) => item.kind !== "notice") && (
            <BookShelf books={books} bookId={bookId} onPick={pickBook} />
          )}
          <ChatThread
            items={thread}
            characterName={characterName}
            pending={pending}
            elapsed={elapsed}
            ragEnabled={ragEnabled}
            activeReplyId={activeReplyId}
            focusedEvidence={focusedEvidence}
            intro={
              !book
                ? null
                : noSelection
                  ? {
                      title: "어디까지 읽으셨나요?",
                      body: `읽은 곳까지 고르면 『${book.title}』의 ${josa(characterName, "이", "가")} 그 부분까지만 기억하고 답해요. 결말은 미리 말하지 않아요.`,
                    }
                  : {
                      title: `『${book.title}』, ${readToTitle}까지 읽으셨군요`,
                      body: "인물의 마음, 장면의 의미, 헷갈리는 대목을 물어보세요. 읽은 부분의 원문 문장만 근거로 답합니다.",
                    }
            }
            suggestions={noSelection ? [] : look.suggestions}
            onAsk={(q) => void ask(q)}
            onShowEvidence={showEvidence}
          />
          </>
        )}

        {activeView === "chat" && (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(question);
          }}
        >
          <textarea
            ref={inputRef}
            className="composer-input"
            rows={2}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void ask(question);
              }
            }}
            disabled={noSelection || !book}
            placeholder={noSelection ? "먼저 어디까지 읽었는지 골라 주세요" : "읽다가 궁금한 점을 물어보세요"}
            aria-label="질문 입력"
          />
          <button className="btn-primary" type="submit" disabled={noSelection || pending || !question.trim()}>
            묻기
          </button>
        </form>
        )}
      </main>

      {activeView === "graph" ? (
        <RelationPanel
          graph={graph}
          selection={graphSel}
          chapterTitle={chapterTitle}
          onSelect={setGraphSel}
          open={panelOpen}
          onClose={() => setPanelOpen(false)}
        />
      ) : (
      <SidePanel
        tab={panelTab}
        onTab={setPanelTab}
        reply={activeData}
        question={activeQuestion}
        focused={focusedEvidence}
        pending={pending}
        elapsed={elapsed}
        ragEnabled={ragEnabled}
        onToggleRag={setRagEnabled}
        deep={deep}
        onToggleDeep={setDeep}
        open={panelOpen}
        onClose={() => setPanelOpen(false)}
        onOpenSource={setSource}
      />
      )}
      {book && source && (
        <SourceViewer bookId={book.id} selected={selected} target={source} onClose={() => setSource(null)} />
      )}
      {panelOpen && <div className="scrim" onClick={() => setPanelOpen(false)} aria-hidden="true" />}
    </div>
  );
}

