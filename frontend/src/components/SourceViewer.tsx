import { useEffect, useRef, useState } from "react";
import { fetchChapter } from "../api";
import type { ChapterText, SourceTarget } from "../types";

interface Props {
  bookId: string;
  selected: number[];
  target: SourceTarget;
  onClose: () => void;
}

/** 원문 보기: 근거가 나온 장의 원문을 열고, 누른 문단으로 스크롤해 강조한다. */
export default function SourceViewer({ bookId, selected, target, onClose }: Props) {
  const [chapter, setChapter] = useState<ChapterText | null>(null);
  const [error, setError] = useState("");
  const focusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let stale = false;
    setChapter(null);
    setError("");
    fetchChapter(bookId, target.chapter, selected)
      .then((data) => !stale && setChapter(data))
      .catch((e: Error) => !stale && setError(e.message));
    return () => {
      stale = true;
    };
  }, [bookId, target.chapter, selected]);

  useEffect(() => {
    focusRef.current?.scrollIntoView({ block: "center" });
  }, [chapter, target.paragraphId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="source-backdrop" onClick={onClose}>
      <aside className="source" role="dialog" aria-modal="true" aria-label="원문 보기" onClick={(e) => e.stopPropagation()}>
        <header className="source-head">
          <h2 className="panel-title">원문 보기 — {chapter?.title ?? target.chapterTitle}</h2>
          <button className="btn-link" type="button" onClick={onClose} autoFocus>
            닫기
          </button>
        </header>
        <div className="source-body" lang="en">
          {error && <p className="error-box" lang="ko">원문을 열 수 없습니다: {error}</p>}
          {!chapter && !error && <p className="muted" lang="ko">원문을 불러오는 중…</p>}
          {chapter?.paragraphs.map((p) => {
            const focused = p.id === target.paragraphId;
            const cited = target.citedIds.includes(p.id);
            return (
              <p
                key={p.id}
                ref={focused ? focusRef : undefined}
                className={`source-p${focused ? " source-p-focus" : cited ? " source-p-cited" : ""}`}
              >
                <span className="source-id">{p.id}</span>
                {p.text}
              </p>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
