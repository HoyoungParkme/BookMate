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
  /** 답한 인물의 이름·색. speaker 가 없으면 첫 대화 상대 */
  who: (characterId?: string) => { name: string; color: string };
  pending: boolean;
  elapsed: number;
  /** 깊이 찾기(AutoRAG Agent)로 묻는 중인지 */
  deep?: boolean;
  /** 검색 범위 표시용 (예: 첫째 밤~둘째 밤) */
  scopeLabel?: string;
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
                speaker={props.who(item.speaker)}
                followUp={item.followUp === true}
                active={props.activeReplyId === item.id}
                focused={props.activeReplyId === item.id ? props.focusedEvidence : null}
                onShowEvidence={props.onShowEvidence}
              />
            );
        }
      })}

      {pending && (
        <div className="reply reply-pending" role="status" aria-live="polite">
          <div className="pending-head">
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
          {ragEnabled && (
            // 검색 결과(trace)는 끝나야 한꺼번에 오므로, 기다리는 동안은 시간으로 단계를 보여 준다.
            <ol className="pending-steps">
              {pendingSteps(props.deep === true, props.scopeLabel ?? "").map((step) => (
                <li
                  key={step.label}
                  className={elapsed >= step.until ? "is-done" : elapsed >= step.from ? "is-active" : ""}
                >
                  {step.label}
                </li>
              ))}
            </ol>
          )}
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
  speaker: { name: string; color: string };
  followUp: boolean;
  active: boolean;
  focused: number | null;
  onShowEvidence: (replyId: number, index: number | null) => void;
}

function Reply({ id, data, streaming, speaker, followUp, active, focused, onShowEvidence }: ReplyProps) {
  const evidence = data.evidence ?? [];
  const status = STATUS[data.status] ?? STATUS.answered;
  const tone = evidence.length === 0 && data.status === "answered" ? STATUS.insufficient_evidence : status;
  const { query, ms } = traceSummary(data.trace ?? []);

  return (
    <article
      className={`reply${active ? " is-active" : ""}${followUp ? " is-follow" : ""}`}
      aria-label={`${speaker.name}의 답변`}
    >
      <header className="reply-head">
        <span className="reply-avatar" style={{ background: speaker.color }} aria-hidden="true">
          {speaker.name.slice(0, 1)}
        </span>
        <span className="reply-name">{speaker.name}</span>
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

      {/* 단체 대화의 두 번째 이후 말풍선은 근거·검색 정보를 첫 말풍선과 공유하므로 다시 보이지 않는다. */}
      {!followUp && evidence.length > 0 && (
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

      {!followUp && (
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
      )}
    </article>
  );
}

/** 기다리는 동안 보여 줄 단계와 대략의 시작·끝 초. 실제 시간은 답과 함께 오는 검색 로그에 나온다. */
function pendingSteps(deep: boolean, scope: string): { label: string; from: number; until: number }[] {
  const where = scope ? `${scope}` : "고른 장";
  return deep
    ? [
        { label: "질문을 영어 검색어로 바꾸기", from: 0, until: 2 },
        { label: `AutoRAG Agent가 ${where} 안에서 계획 세우기`, from: 2, until: 15 },
        { label: "여러 번 찾아보고 원문 읽기", from: 15, until: 55 },
        { label: "찾은 근거로 답 준비", from: 55, until: 999 },
      ]
    : [
        { label: "질문을 영어 검색어로 바꾸기", from: 0, until: 2 },
        { label: `AutoRAG로 ${where} 원문만 검색`, from: 2, until: 4 },
        { label: "한국어·영어 검색 결과 합치기", from: 4, until: 5 },
        { label: "찾은 근거로 답 준비", from: 5, until: 999 },
      ];
}
