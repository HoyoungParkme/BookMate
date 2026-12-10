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
    <div className="viewer-backdrop" onClick={onClose}>
      <aside className="viewer" role="dialog" aria-modal="true" aria-label="원문 보기" onClick={(e) => e.stopPropagation()}>
        <header className="viewer-head">
          <div>
            <p className="viewer-kicker">원문 보기</p>
            <h2 className="viewer-title">{chapter?.title ?? target.chapterTitle}</h2>
          </div>
          <button className="panel-close viewer-close" type="button" onClick={onClose} autoFocus aria-label="닫기">
            ×
          </button>
        </header>
        <div className="viewer-body" lang="en">
          {error && (
            <p className="library-error" lang="ko">
              원문을 열 수 없어요: {error}
            </p>
          )}
          {!chapter && !error && (
            <p className="panel-lead" lang="ko">
              원문을 불러오는 중
            </p>
          )}
          {chapter?.paragraphs.map((p) => {
            const focused = p.id === target.paragraphId;
            const cited = target.citedIds.includes(p.id);
            return (
              <p
                key={p.id}
                ref={focused ? focusRef : undefined}
                className={`viewer-p${focused ? " is-focus" : cited ? " is-cited" : ""}`}
              >
                <span className="viewer-id">{p.id}</span>
                {p.text}
              </p>
            );
          })}
        </div>
      </aside>
    </div>
  );
}
