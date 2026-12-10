import { useEffect, useMemo, useRef, useState } from "react";
import { fetchBooks, sendChatStream } from "./api";
import { bookLook, josa } from "./content";
import type { Book, Character, ChatResponse, SourceTarget, ThreadItem } from "./types";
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
  // 처음부터 AutoRAG Agent(깊이 찾기)로 묻는다. 끄면 빠른 검색.
  const [deep, setDeep] = useState(true);
  const [question, setQuestion] = useState("");
  const [activeReplyId, setActiveReplyId] = useState<number | null>(null);
  const [focusedEvidence, setFocusedEvidence] = useState<number | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>("evidence");
  const [panelOpen, setPanelOpen] = useState(false);
  const [source, setSource] = useState<SourceTarget | null>(null);
  const [view, setView] = useState<View>("chat");
  const [graphSel, setGraphSel] = useState<GraphSelection>(null);
  // 대화 상대(book.json 인물 id). 비어 있으면 책의 첫 인물. graphPick 은 관계도에서 고르는 중인 인물(관계도 id).
  const [partnerIds, setPartnerIds] = useState<string[]>([]);
  const [graphPick, setGraphPick] = useState<string[]>([]);
  // 범위가 바뀌면 세션을 새로 시작한다. 늦게 도착한 이전 세션 응답은 epoch 비교로 버린다.
  const sessionId = useRef<string | undefined>(undefined);
  const epoch = useRef(0);
  // 답이 흘러나오는 동안 새 질문이 겹쳐 들어가지 않게 막는다.
  const busy = useRef(false);
  // 진행 중인 답변 요청. 범위·상대를 바꾸면 끊어서 검색 순서를 비운다.
  const inflight = useRef<AbortController | null>(null);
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

  // 고른 장까지 등장한 인물만 대화 상대가 될 수 있다.
  const readable = (c: Character) => readTo == null || (c.firstChapter ?? 1) <= readTo;
  const graphIdOf = (c: Character) => c.graphId ?? c.id;
  // 고른 순서대로 답한다.
  const chosen = partnerIds
    .map((id) => book?.characters.find((c) => c.id === id))
    .filter((c): c is Character => c != null && readable(c));
  const partners = chosen.length > 0 ? chosen : (book?.characters.slice(0, 1) ?? []);
  const character = partners[0];
  /** 인물의 화면 이름·색. 관계도가 있으면 그 시점에 독자가 아는 이름과 관계도 색을 쓴다. */
  function who(characterId?: string) {
    const c = book?.characters.find((x) => x.id === characterId) ?? character;
    const person = c ? graph?.byId[graphIdOf(c)] : undefined;
    return { name: person?.name ?? c?.name ?? "인물", color: person?.color ?? look.cover };
  }
  const characterName = partners.map((c) => who(c.id).name).join(", ") || "인물";
  const pickable = (personId: string) =>
    (book?.characters ?? []).some((c) => graphIdOf(c) === personId && readable(c));
  const picked = graphPick.filter((id) => graph?.byId[id] && pickable(id));

  function togglePick(personId: string) {
    setGraphPick((cur) =>
      cur.includes(personId) ? cur.filter((id) => id !== personId) : cur.length >= 4 ? cur : [...cur, personId],
    );
  }

  /** 관계도에서 고른 인물들과 새 대화를 시작한다. */
  function talkWithPicked() {
    const ids = picked
      .map((personId) => book?.characters.find((c) => graphIdOf(c) === personId)?.id)
      .filter((id): id is string => Boolean(id));
    if (ids.length === 0) return;
    setPartnerIds(ids);
    setView("chat");
    const names = ids.map((id) => who(id).name).join(", ");
    resetConversation(`${josa(names, "과", "와")} 새 대화를 시작했어요`);
  }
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

  /** 대화가 시작됐는지. 시작 전 질문하기 화면은 "이어 읽기" 카드가 장 고르기를 맡는다 */
  const hasChat = thread.some((item) => item.kind !== "notice");
  const landing = !!book && !hasChat && activeView === "chat" && !loadError;

  function resetConversation(notice?: string) {
    epoch.current += 1;
    inflight.current?.abort();
    inflight.current = null;
    busy.current = false;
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
    setPartnerIds([]);
    setGraphPick([]);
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
    const ctrl = new AbortController();
    inflight.current = ctrl;
    setQuestion("");
    setThread((t) => [...t, { kind: "user", id: nextId++, text: q }]);
    setPending(true);
    // 이번 차례의 말풍선 id. 단체 대화면 인물마다 하나씩(speaker 이벤트) 늘어난다.
    const ids: number[] = [];
    let speakers = 0;
    let base: ChatResponse | null = null;
    const open = (speaker: string) => {
      if (!base) return;
      const id = nextId++;
      const item: ThreadItem = { kind: "reply", id, question: q, data: base, streaming: true, speaker, followUp: ids.length > 0 };
      ids.push(id);
      setThread((t) => [...t, item]);
      return id;
    };
    try {
      // 검색 기록·근거가 먼저 오고(trace), 답은 글자가 오는 대로 붙인다(delta).
      await sendChatStream(
        {
          bookId: book.id,
          characterIds: partners.map((c) => c.id),
          chapters: selected,
          question: q,
          sessionId: sessionId.current,
          ragEnabled,
          deep: ragEnabled && deep,
        },
        (event) => {
          if (myEpoch !== epoch.current) return;
          if (event.type === "trace") {
            base = { sessionId: "", reply: "", interpretation: "", status: "answered", evidence: event.evidence, trace: event.trace };
            setActiveReplyId(open(partners[0].id) ?? null);
            setFocusedEvidence(null);
            setPending(false);
          } else if (event.type === "speaker") {
            // 첫 speaker 는 trace 때 열어 둔 말풍선을 쓰고, 다음 인물부터 새 말풍선을 연다.
            if (speakers++ === 0) {
              const first = ids[0];
              setThread((t) =>
                t.map((item) => (item.kind === "reply" && item.id === first ? { ...item, speaker: event.characterId } : item)),
              );
            } else {
              open(event.characterId);
            }
          } else if (event.type === "delta") {
            const current = ids[ids.length - 1];
            setThread((t) =>
              t.map((item) =>
                item.kind === "reply" && item.id === current
                  ? { ...item, data: { ...item.data, reply: item.data.reply + event.text } }
                  : item,
              ),
            );
          } else if (event.type === "done") {
            const { type: _type, replies, ...data } = event;
            sessionId.current = data.sessionId;
            setThread((t) =>
              t.map((item) => {
                const i = ids.indexOf(item.id);
                const r = replies?.[i];
                if (item.kind !== "reply" || i < 0) return item;
                const reply = r ? { reply: r.reply, interpretation: r.interpretation, status: r.status } : {};
                return { ...item, streaming: false, data: { ...data, ...reply } };
              }),
            );
          }
        },
        ctrl.signal,
      );
    } catch (e) {
      if (myEpoch !== epoch.current || ctrl.signal.aborted) return;
      setThread((t) => [
        ...t.filter((item) => !ids.includes(item.id)),
        { kind: "error", id: nextId++, question: q, text: (e as Error).message },
      ]);
    } finally {
      if (myEpoch === epoch.current) setPending(false);
      if (inflight.current === ctrl) {
        inflight.current = null;
        busy.current = false;
      }
    }
  }

  const noSelection = selected.length === 0;
  const evidenceCount = activeData?.evidence.length ?? 0;

  // 답변이 하나도 없으면 오른쪽 근거 패널은 비어 있으니 숨기고 가운데를 넓힌다.
  const showPanel = activeView === "graph" || thread.some((item) => item.kind === "reply");

  return (
    <div className={`app${showPanel ? "" : " no-panel"}`}>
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
            {partners.map((c) => (
              <span key={c.id} className="partner-avatar" style={{ background: who(c.id).color }} aria-hidden="true">
                {who(c.id).name.slice(0, 1)}
              </span>
            ))}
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
        hideChapters={landing}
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
          <span className="scope-chip" title="AutoRAG는 이 범위 원문에서만 근거를 찾아요">
            {readTo == null
              ? "AutoRAG 검색 범위: 아직 고르지 않음"
              : `AutoRAG 검색 범위: ${chapters[0]?.title}~${readToTitle} · ${chapters
                  .filter((c) => c.id <= readTo)
                  .reduce((sum, c) => sum + c.paragraphs, 0)}문단`}
          </span>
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
                picked={picked}
                canPick={pickable}
                onTogglePick={togglePick}
                onTalk={talkWithPicked}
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
          {book && (
            <BookShelf
              books={books}
              bookId={bookId}
              onPick={pickBook}
              readTo={readTo}
              onPickChapter={pickChapter}
              compact={hasChat}
            />
          )}
          <ChatThread
            items={thread}
            characterName={characterName}
            who={who}
            pending={pending}
            elapsed={elapsed}
            ragEnabled={ragEnabled}
            deep={ragEnabled && deep}
            scopeLabel={readTo == null ? "" : `${chapters[0]?.title}~${readToTitle}`}
            activeReplyId={activeReplyId}
            focusedEvidence={focusedEvidence}
            intro={book ? { title: "", body: "" } : null}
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
        showPanel && (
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
        )
      )}
      {book && source && (
        <SourceViewer bookId={book.id} selected={selected} target={source} onClose={() => setSource(null)} />
      )}
      {panelOpen && <div className="scrim" onClick={() => setPanelOpen(false)} aria-hidden="true" />}
    </div>
  );
}

