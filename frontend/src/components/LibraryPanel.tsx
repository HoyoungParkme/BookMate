import { useEffect, useState } from "react";
import { fetchIndexStatus, refreshBooks } from "../api";
import { formatMs } from "../evidence";
import type { Book, IndexStatus, TraceStep } from "../types";

interface Props {
  onBooks: (books: Book[]) => void;
}

/** 서재: 색인 상태를 보여 주고, corpus 폴더에 넣은 새 책을 다시 색인한다. */
export default function LibraryPanel({ onBooks }: Props) {
  const [status, setStatus] = useState<IndexStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [trace, setTrace] = useState<TraceStep[]>([]);
  const [error, setError] = useState("");
  const ready = status?.ready ?? false;

  // 준비될 때까지 5초마다 상태를 다시 묻는다.
  useEffect(() => {
    if (ready || pending) return;
    let alive = true;
    const load = () =>
      fetchIndexStatus()
        .then((s) => alive && setStatus(s))
        .catch((e: Error) => alive && setStatus({ ready: false, indexError: e.message }));
    void load();
    const timer = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [ready, pending]);

  useEffect(() => {
    if (!pending) return;
    const started = Date.now();
    setElapsed(0);
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [pending]);

  async function refresh() {
    setPending(true);
    setError("");
    setTrace([]);
    try {
      const res = await refreshBooks();
      setStatus({ ready: res.ready, indexError: "" });
      setTrace(res.trace ?? []);
      onBooks(res.books);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPending(false);
    }
  }

  const problem = error || (!pending && status?.indexError) || "";
  const label = pending ? `색인 중 ${elapsed}초` : status === null ? "상태 확인 중" : ready ? "색인 준비됨" : "색인 중";

  return (
    <section className="library" aria-label="서재">
      <div className="library-head">
        <h2 className="side-label">서재</h2>
        <span className={`index-status${ready && !pending ? " is-ready" : ""}`} role="status">
          <i aria-hidden="true" />
          {label}
        </span>
      </div>
      <button type="button" className="library-btn" disabled={pending} onClick={() => void refresh()}>
        {pending && <span className="spinner" aria-hidden="true" />}새 책 색인하기
      </button>
      <p className="library-note">corpus 폴더에 책을 넣고 누르면 AutoRAG가 색인합니다.</p>
      {problem && <p className="library-error">{problem}</p>}
      {trace.length > 0 && (
        <ol className="library-trace">
          {trace.map((t, i) => (
            <li key={i}>
              <span className="trace-name">{t.step}</span>
              <span className="library-trace-detail">{t.detail}</span>
              {typeof t.ms === "number" && <span className="trace-ms">{formatMs(t.ms)}</span>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
