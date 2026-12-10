import { useEffect, useRef } from "react";
import { formatMs, splitPassages } from "../evidence";
import type { ChatResponse, SourceTarget, TraceStep } from "../types";

export type PanelTab = "evidence" | "trace";

interface Props {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
  reply: ChatResponse | null;
  question: string;
  focused: number | null;
  pending: boolean;
  elapsed: number;
  ragEnabled: boolean;
  onToggleRag: (on: boolean) => void;
  deep: boolean;
  onToggleDeep: (on: boolean) => void;
  open: boolean;
  onClose: () => void;
  onOpenSource: (target: SourceTarget) => void;
}

const KNOWN_KEYS = new Set(["step", "detail", "ms", "scope"]);


/** 오른쪽: 선택한 답변의 원문 근거와 AutoRAG 검색 로그 */
export default function SidePanel(props: Props) {
  const { tab, onTab, reply, focused, open, onClose } = props;
  const evidence = reply?.evidence ?? [];
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tab !== "evidence" || focused == null) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${focused}"]`);
    el?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [tab, focused, reply]);

  return (
    <aside className={`panel${open ? " is-open" : ""}`} aria-label="근거와 검색 과정">
      <div className="panel-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "evidence"}
          className={`panel-tab${tab === "evidence" ? " is-active" : ""}`}
          onClick={() => onTab("evidence")}
        >
          근거 문장{evidence.length > 0 && <span className="tab-count">{evidence.length}</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "trace"}
          className={`panel-tab${tab === "trace" ? " is-active" : ""}`}
          onClick={() => onTab("trace")}
        >
          AutoRAG 검색 로그
        </button>
        <button type="button" className="panel-close" onClick={onClose} aria-label="닫기">
          ×
        </button>
      </div>

      <div className="panel-body" ref={listRef}>
        {tab === "evidence" ? (
          <EvidenceView reply={reply} question={props.question} focused={focused} onOpenSource={props.onOpenSource} />
        ) : (
          <TraceView {...props} />
        )}
      </div>
    </aside>
  );
}

function EvidenceView({
  reply,
  question,
  focused,
  onOpenSource,
}: {
  reply: ChatResponse | null;
  question: string;
  focused: number | null;
  onOpenSource: (target: SourceTarget) => void;
}) {
  if (!reply) {
    return (
      <>
        <p className="panel-lead">답변에 쓴 원문 문장이 여기에 나와요.</p>
      </>
    );
  }
  if (reply.evidence.length === 0) {
    return (
      <div className="panel-empty">
        <strong>{reply.status === "out_of_scope" ? "아직 읽지 않은 부분이에요" : "근거로 쓴 문장이 없어요"}</strong>
        <p>
          {reply.status === "out_of_scope"
            ? "고른 범위 밖의 내용이라 원문을 보여 드리지 않았어요. 더 읽은 뒤 범위를 넓혀 다시 물어보세요."
            : "읽은 범위에서 이 질문에 맞는 문장을 찾지 못했어요. 질문을 조금 바꾸거나 범위를 넓혀 보세요."}
        </p>
      </div>
    );
  }
  return (
    <>
      <p className="panel-lead" title={question}>
        이 답변의 원문 근거 {reply.evidence.length}개
      </p>
      {reply.evidence.map((ev, i) => (
        <article key={i} data-index={i} className={`source${focused === i ? " is-focused" : ""}`}>
          {splitPassages(ev.excerpt).map((p, k) => (
            <div key={k} className="source-passage">
              <p className="source-meta">
                {k === 0 && <b>[{i + 1}]</b>} {ev.chapterTitle}
                {p.paragraph != null && ` · ${p.paragraph}번째 문단`}
              </p>
              <p className="source-text" lang="en">
                {p.text}
              </p>
              {p.id && (
                <button
                  type="button"
                  className="btn-link source-open"
                  onClick={() =>
                    onOpenSource({ chapter: ev.chapter, chapterTitle: ev.chapterTitle, paragraphId: p.id, citedIds: ev.paragraphIds })
                  }
                >
                  앞뒤 문장 보기
                </button>
              )}
            </div>
          ))}
        </article>
      ))}
    </>
  );
}

function TraceView({ reply, pending, elapsed, ragEnabled, onToggleRag, deep, onToggleDeep }: Props) {
  const trace: TraceStep[] = reply?.trace ?? [];
  return (
    <>
      <label className="switch">
        <input type="checkbox" checked={ragEnabled} onChange={(e) => onToggleRag(e.target.checked)} />
        <span className="switch-track" aria-hidden="true" />
        <span>
          <strong title="끄면 원문 근거 없이 모델만으로 답해요">AutoRAG로 원문 검색</strong>
        </span>
      </label>
      <label className={`switch${ragEnabled ? "" : " is-disabled"}`}>
        <input type="checkbox" checked={deep} disabled={!ragEnabled} onChange={(e) => onToggleDeep(e.target.checked)} />
        <span className="switch-track" aria-hidden="true" />
        <span>
          <strong title="AutoRAG Agent가 여러 번 찾아보고 원문을 직접 읽어요. 1분쯤 걸려요">깊이 찾기 · AutoRAG Agent</strong>
        </span>
      </label>

      {pending ? (
        <p className="trace-pending" role="status">
          <span className="spinner" aria-hidden="true" />
          {ragEnabled ? (deep ? "AutoRAG Agent가 여러 장면을 찾아 확인하는 중" : "AutoRAG가 읽은 범위에서 원문을 찾는 중") : "답변을 만드는 중"}
          <b>{elapsed}초</b>
        </p>
      ) : trace.length === 0 ? (
        <p className="panel-lead">질문하면 검색 과정을 단계별로 보여 드려요.</p>
      ) : (
        <ol className="trace">
          {trace.map((t, i) => {
            const extra = Object.entries(t).filter(([k, v]) => !KNOWN_KEYS.has(k) && v != null && v !== "");
            return (
              <li key={i} className="trace-step">
                <div className="trace-head">
                  <span className="trace-name">{t.step}</span>
                  {typeof t.ms === "number" && <span className="trace-ms">{formatMs(t.ms)}</span>}
                </div>
                {t.detail && <p className="trace-detail">{String(t.detail)}</p>}
                {t.scope && <p className="trace-detail">scope: {String(t.scope)}</p>}
                {extra.map(([k, v]) => (
                  <p key={k} className="trace-detail">
                    {k}: {typeof v === "string" ? v : JSON.stringify(v)}
                  </p>
                ))}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
