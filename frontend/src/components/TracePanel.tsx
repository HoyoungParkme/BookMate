import type { TraceStep } from "../types";

interface Props {
  trace: TraceStep[];
  pending: boolean;
  elapsed: number;
  ragEnabled: boolean;
  onToggleRag: (on: boolean) => void;
  deep: boolean;
  onToggleDeep: (on: boolean) => void;
}

export default function TracePanel({ trace, pending, elapsed, ragEnabled, onToggleRag, deep, onToggleDeep }: Props) {
  return (
    <section className="panel trace-panel">
      <div className="panel-head">
        <h2 className="panel-title">AutoRAG 검색 로그</h2>
        <label className="toggle">
          <input type="checkbox" checked={ragEnabled} onChange={(e) => onToggleRag(e.target.checked)} />
          AutoRAG 사용
        </label>
        <label className="toggle" title="AutoRAG Agent가 여러 번 검색하고 원문을 직접 확인합니다 (더 오래 걸림)">
          <input type="checkbox" checked={deep} disabled={!ragEnabled} onChange={(e) => onToggleDeep(e.target.checked)} />
          깊이 찾기
        </label>
      </div>
      {pending && trace.length === 0 ? (
        <p className="trace-pending" role="status">
          <span className="spinner" aria-hidden="true" />
          {ragEnabled ? (deep ? "AutoRAG Agent가 여러 장면을 찾아 확인하는 중…" : "AutoRAG가 원문을 찾는 중…") : "답변을 만드는 중…"} <b>{elapsed}초</b>
        </p>
      ) : trace.length === 0 ? (
        <p className="panel-note">질문을 보내면 가장 최근 답변의 검색 과정이 여기에 표시됩니다.</p>
      ) : (
        <ol className="trace-list">
          {trace.map((t, i) => (
            <li key={i} className="trace-step">
              <div className="trace-step-head">
                <span className="trace-step-name">{t.step}</span>
                {t.ms != null && <span className="trace-ms">{t.ms.toLocaleString()} ms</span>}
              </div>
              {t.detail && <p className="trace-detail">{t.detail}</p>}
              {t.scope && <p className="trace-detail trace-scope">scope: {t.scope}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
