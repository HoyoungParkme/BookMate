import type { Evidence, TraceStep } from "./types";

const MARKER = /\[([A-Z]+-(\d{2})-(\d{3}))\]\s*/g;

export interface Passage {
  id: string;
  paragraph: number | null;
  text: string;
}

/** 발췌문을 `[WN-01-028]` 표시 기준으로 문단마다 나눈다. 표시가 없으면 한 덩어리로 돌려준다. */
export function splitPassages(excerpt: string): Passage[] {
  const marks = [...excerpt.matchAll(MARKER)];
  if (marks.length === 0) return [{ id: "", paragraph: null, text: excerpt.trim() }];
  return marks
    .map((m, i) => {
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < marks.length ? marks[i + 1].index ?? excerpt.length : excerpt.length;
      return { id: m[1], paragraph: Number(m[3]), text: excerpt.slice(start, end).trim() };
    })
    .filter((p) => p.text);
}

/** 근거 칩에 쓰는 짧은 위치 표시. 예: "첫째 밤 28문단" */
export function evidenceLabel(ev: Evidence): string {
  const first = splitPassages(ev.excerpt)[0];
  return first?.paragraph ? `${ev.chapterTitle} ${first.paragraph}문단` : ev.chapterTitle;
}

/** 검색 과정 요약: 검색어와 전체 소요 시간 */
export function traceSummary(trace: TraceStep[]): { query: string; ms: number } {
  const query = (trace.find((t) => t.step === "query")?.detail ?? "").replace(/^영어 검색어:\s*/, "");
  // done 단계의 ms 가 검색 전체 시간이다. 단계별 ms 를 더하면 두 번 센다.
  const done = trace.find((t) => t.step === "done" && typeof t.ms === "number")?.ms;
  const ms = done ?? trace.reduce((sum, t) => sum + (typeof t.ms === "number" ? t.ms : 0), 0);
  return { query, ms };
}

export function formatMs(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}초` : `${ms}ms`;
}
