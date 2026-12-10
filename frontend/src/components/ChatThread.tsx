import { useEffect, useRef } from "react";
import type { ChatResponse, ThreadItem } from "../types";

const STATUS_LABEL: Record<string, string> = {
  insufficient_evidence: "근거 부족",
  out_of_scope: "읽은 범위 밖",
};

interface Props {
  items: ThreadItem[];
  characterName: string;
  pending: boolean;
  elapsed: number;
}

export default function ChatThread({ items, characterName, pending, elapsed }: Props) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [items.length, pending]);

  return (
    <div className="thread">
      {items.length === 0 && (
        <p className="thread-empty">오른쪽에서 읽은 장을 고르고, {characterName}에게 말을 걸어 보세요.</p>
      )}
      {items.map((item) => {
        switch (item.kind) {
          case "notice":
            return (
              <div key={item.id} className="notice">
                <span>{item.text}</span>
              </div>
            );
          case "user":
            return (
              <div key={item.id} className="msg msg-user">
                {item.text}
              </div>
            );
          case "error":
            return (
              <div key={item.id} className="msg msg-error" role="alert">
                오류: {item.text}
              </div>
            );
          case "reply":
            return <Reply key={item.id} data={item.data} characterName={characterName} />;
        }
      })}
      {pending && (
        <div className="msg msg-character msg-pending">
          <span className="msg-name">{characterName}</span>
          <p>원문을 떠올리는 중… {elapsed}초</p>
        </div>
      )}
      <div ref={endRef} />
    </div>
  );
}

function Reply({ data, characterName }: { data: ChatResponse; characterName: string }) {
  const evidence = data.evidence ?? [];
  const statusLabel = STATUS_LABEL[data.status];
  return (
    <div className="msg msg-character">
      <div className="msg-head">
        <span className="msg-name">{characterName}</span>
        {statusLabel && <span className="badge">{statusLabel}</span>}
      </div>
      <p className="msg-reply">{data.reply}</p>
      {data.interpretation?.trim() && (
        <div className="interpretation">
          <span className="interpretation-label">해석</span>
          <p>{data.interpretation}</p>
        </div>
      )}
      {evidence.length > 0 && (
        <details className="evidence">
          <summary>원문 근거 {evidence.length}개</summary>
          <ul>
            {evidence.map((ev, i) => (
              <li key={i} className="evidence-item">
                <div className="evidence-meta">
                  <strong>{ev.chapterTitle}</strong>
                  <span>{(ev.paragraphIds ?? []).join(", ")}</span>
                </div>
                <blockquote lang="en">{ev.excerpt}</blockquote>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
