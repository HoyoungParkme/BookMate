export interface Chapter {
  id: number;
  title: string;
  titleEn: string;
  paragraphs: number;
}

export interface Character {
  id: string;
  name: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  chapters: Chapter[];
  characters: Character[];
}

export interface Evidence {
  chapter: number;
  chapterTitle: string;
  excerpt: string;
  paragraphIds: string[];
}

export interface Paragraph {
  id: string;
  text: string;
}

export interface ChapterText {
  chapter: number;
  title: string;
  paragraphs: Paragraph[];
}

/** 원문 보기에서 열 위치: 누른 문단과, 같은 근거에 함께 인용된 문단들 */
export interface SourceTarget {
  chapter: number;
  chapterTitle: string;
  paragraphId: string;
  citedIds: string[];
}

export interface IndexStatus {
  ready: boolean;
  indexError: string;
}

/** 새 책 색인 결과: 다시 읽은 작품 목록과 색인 과정 */
export interface RefreshResult {
  ready: boolean;
  books: Book[];
  ms: number;
  trace: TraceStep[];
}

/** 검색 과정 한 단계. AutoRAG 서비스가 덧붙이는 필드는 그대로 보여 준다. */
export interface TraceStep {
  step: string;
  detail?: string;
  ms?: number;
  scope?: string;
  [key: string]: unknown;
}

export type ChatStatus = "answered" | "insufficient_evidence" | "out_of_scope";

export interface ChatRequest {
  bookId: string;
  characterId: string;
  chapters: number[];
  question: string;
  sessionId?: string;
  ragEnabled: boolean;
  deep?: boolean;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  interpretation: string;
  evidence: Evidence[];
  trace: TraceStep[];
  status: ChatStatus;
}

/** /api/chat/stream 이 보내는 이벤트: trace → delta 반복 → done (실패하면 error) */
export type ChatStreamEvent =
  | { type: "trace"; trace: TraceStep[]; evidence: Evidence[] }
  | { type: "delta"; text: string }
  | ({ type: "done" } & ChatResponse)
  | { type: "error"; detail: string };

/** 대화창에 쌓이는 항목 */
export type ThreadItem =
  | { kind: "notice"; id: number; text: string }
  | { kind: "user"; id: number; text: string }
  | { kind: "reply"; id: number; question: string; data: ChatResponse; streaming?: boolean }
  | { kind: "error"; id: number; question: string; text: string };
