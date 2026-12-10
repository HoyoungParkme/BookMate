export interface Chapter {
  id: number;
  title: string;
  titleEn: string;
  paragraphs: number;
}

export interface Character {
  id: string;
  name: string;
  /** 관계도(graph json) 속 id. 없으면 id 와 같다 */
  graphId?: string;
  /** 처음 등장하는 장. 고른 장보다 뒤면 대화할 수 없다 */
  firstChapter?: number;
  persona?: string;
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
  /** 대화 상대(1~4명). 여럿이면 단체 대화 */
  characterIds: string[];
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

/** 단체 대화에서 인물 한 명의 답 */
export interface SpeakerReply {
  characterId: string;
  name: string;
  reply: string;
  interpretation: string;
  status: ChatStatus;
}

/** /api/chat/stream 이 보내는 이벤트: trace → (단체면 인물마다 speaker) delta 반복 → done (실패하면 error) */
export type ChatStreamEvent =
  | { type: "trace"; trace: TraceStep[]; evidence: Evidence[] }
  | { type: "speaker"; characterId: string; name: string }
  | { type: "delta"; text: string }
  | ({ type: "done"; replies?: SpeakerReply[] } & ChatResponse)
  | { type: "error"; detail: string };

/** 대화창에 쌓이는 항목. speaker 는 답한 인물 id, followUp 이면 같은 차례의 두 번째 이후 말풍선 */
export type ThreadItem =
  | { kind: "notice"; id: number; text: string }
  | { kind: "user"; id: number; text: string }
  | {
      kind: "reply";
      id: number;
      question: string;
      data: ChatResponse;
      streaming?: boolean;
      speaker?: string;
      followUp?: boolean;
    }
  | { kind: "error"; id: number; question: string; text: string };
