import { useEffect, useRef } from "react";
import { josa, type Suggestion } from "../content";
import { evidenceLabel, formatMs, traceSummary } from "../evidence";
import type { ChatResponse, ThreadItem } from "../types";

const STATUS: Record<string, { label: string; tone: string }> = {
  answered: { label: "원문 근거 있음", tone: "ok" },
  insufficient_evidence: { label: "근거 부족", tone: "warn" },
  out_of_scope: { label: "아직 읽지 않은 부분", tone: "wait" },
};

interface Props {
  items: ThreadItem[];
  characterName: string;
  pending: boolean;
  elapsed: number;
  ragEnabled: boolean;
  activeReplyId: number | null;
  focusedEvidence: number | null;
  intro: { title: string; body: string } | null;
  suggestions: Suggestion[];
  onAsk: (question: string) => void;
  onShowEvidence: (replyId: number, index: number | null) => void;
}

export default function ChatThread(props: Props) {
  const { items, characterName, pending, elapsed, ragEnabled, intro, suggestions, onAsk } = props;
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [items.length, pending]);

  const hasChat = items.some((i) => i.kind !== "notice");

  return (
    <div className="thread">
      {intro && (
        <div className="intro">
          <h2 className="intro-title">{intro.title}</h2>
          <p className="intro-body">{intro.body}</p>
        </div>
      )}

      {intro && !hasChat && suggestions.length > 0 && (
        <div className="suggestions">
          {suggestions.map((s) => (
            <button key={s.question} type="button" className="suggestion" onClick={() => onAsk(s.question)}>
              <span className="suggestion-q">{s.question}</span>
              <span className="suggestion-hint">{s.hint}</span>
            </button>
          ))}
        </div>
      )}

      {items.map((item) => {
        switch (item.kind) {
          case "notice":
            return (
              <div key={item.id} className="notice" role="status">
                <span>{item.text}</span>
              </div>
            );
          case "user":
            return (
              <div key={item.id} className="bubble-user">
                {item.text}
              </div>
            );
          case "error":
            return (
              <div key={item.id} className="reply reply-error" role="alert">
                <span className="pill pill-error">답변을 받지 못했어요</span>
                <p className="reply-text">{item.text}</p>
                <button type="button" className="btn-ghost" onClick={() => onAsk(item.question)}>
                  다시 묻기
                </button>
              </div>
            );
          case "reply":
            return (
              <Reply
                key={item.id}
                id={item.id}
                data={item.data}
                streaming={item.streaming === true}
                characterName={characterName}
                active={props.activeReplyId === item.id}
                focused={props.activeReplyId === item.id ? props.focusedEvidence : null}
                onShowEvidence={props.onShowEvidence}
              />
            );
        }
      })}

      {pending && (
        <div className="reply reply-pending" role="status" aria-live="polite">
          <span className="pending-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <p>
            {ragEnabled ? `${josa(characterName, "이", "가")} 읽은 대목을 떠올리는 중` : `${josa(characterName, "이", "가")} 답을 고르는 중`}
            <span className="pending-time">{elapsed}초</span>
          </p>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

interface ReplyProps {
  id: number;
  data: ChatResponse;
  streaming: boolean;
  characterName: string;
  active: boolean;
  focused: number | null;
  onShowEvidence: (replyId: number, index: number | null) => void;
}

function Reply({ id, data, streaming, characterName, active, focused, onShowEvidence }: ReplyProps) {
  const evidence = data.evidence ?? [];
  const status = STATUS[data.status] ?? STATUS.answered;
  const tone = evidence.length === 0 && data.status === "answered" ? STATUS.insufficient_evidence : status;
  const { query, ms } = traceSummary(data.trace ?? []);

  return (
    <article className={`reply${active ? " is-active" : ""}`} aria-label={`${characterName}의 답변`}>
      <header className="reply-head">
        <span className="reply-name">{characterName}</span>
        {!streaming && <span className={`pill pill-${tone.tone}`}>{tone.label}</span>}
      </header>
      <p className="reply-text">
        {data.reply}
        {streaming && <span className="caret" aria-hidden="true" />}
      </p>

      {data.interpretation?.trim() && (
        <div className="interpretation">
          <span className="interpretation-label">AI 해석</span>
          <p>{data.interpretation}</p>
        </div>
      )}

      {evidence.length > 0 && (
        <div className="cite-list" aria-label="원문 근거">
          {evidence.map((ev, i) => (
            <button
              key={i}
              type="button"
              className={`cite${active && focused === i ? " is-focused" : ""}`}
              onClick={() => onShowEvidence(id, i)}
            >
              <b>[{i + 1}]</b> {evidenceLabel(ev)}
            </button>
          ))}
        </div>
      )}

      <footer className="reply-foot">
        {query && (
          <span>
            검색어 <q lang="en">{query}</q>
          </span>
        )}
        <span>근거 {evidence.length}개</span>
        {ms > 0 && <span>{formatMs(ms)}</span>}
        <button type="button" className="btn-link" onClick={() => onShowEvidence(id, null)}>
          검색 과정 보기
        </button>
      </footer>
    </article>
  );
}
