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

export interface TraceStep {
  step: string;
  detail?: string;
  ms?: number;
  scope?: string;
}

export type ChatStatus = "answered" | "insufficient_evidence" | "out_of_scope";

export interface ChatRequest {
  bookId: string;
  characterId: string;
  chapters: number[];
  question: string;
  sessionId?: string;
  ragEnabled: boolean;
}

export interface ChatResponse {
  sessionId: string;
  reply: string;
  interpretation: string;
  evidence: Evidence[];
  trace: TraceStep[];
  status: ChatStatus;
}

/** 대화창에 쌓이는 항목 */
export type ThreadItem =
  | { kind: "notice"; id: number; text: string }
  | { kind: "user"; id: number; text: string }
  | { kind: "reply"; id: number; data: ChatResponse }
  | { kind: "error"; id: number; text: string };
