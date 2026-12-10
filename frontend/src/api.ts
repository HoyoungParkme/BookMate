import type {
  Book,
  ChapterText,
  ChatRequest,
  ChatResponse,
  ChatStreamEvent,
  IndexStatus,
  RefreshResult,
} from "./types";

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) || "http://localhost:8000";
export const MOCK = import.meta.env.VITE_MOCK === "1";

async function call(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch {
    throw new Error(`서버에 연결할 수 없습니다 (${API_URL})`);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = body?.detail;
    throw new Error(
      typeof detail === "string" ? detail : detail ? JSON.stringify(detail) : `요청 실패 (HTTP ${res.status})`,
    );
  }
  return res;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  return (await call(path, init)).json() as Promise<T>;
}

export function fetchBooks(): Promise<Book[]> {
  if (MOCK) return Promise.resolve([...mockBooks]);
  return request<Book[]>("/api/books");
}

export function fetchIndexStatus(): Promise<IndexStatus> {
  if (MOCK) return Promise.resolve({ ready: true, indexError: "" });
  return request<IndexStatus>("/api/index/status");
}

/** corpus 폴더를 다시 색인한다. 몇 분 걸릴 수 있다. */
export function refreshBooks(): Promise<RefreshResult> {
  if (MOCK) return mockRefresh();
  return request<RefreshResult>("/api/books/refresh", { method: "POST" });
}

/** 답변을 SSE 로 받아 이벤트마다 onEvent 를 부른다. error 이벤트나 중간에 끊긴 응답은 Error 로 던진다. */
export async function sendChatStream(body: ChatRequest, onEvent: (event: ChatStreamEvent) => void): Promise<void> {
  if (MOCK) return mockChatStream(body, onEvent);
  const res = await call("/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      if (!block.startsWith("data:")) continue;
      const event = JSON.parse(block.slice(5)) as ChatStreamEvent;
      if (event.type === "error") throw new Error(event.detail);
      if (event.type === "done") finished = true;
      onEvent(event);
    }
  }
  if (!finished) throw new Error("응답이 중간에 끊겼습니다");
}

/** 장 원문. chapters 는 독자가 고른 장이며, 그 밖의 장은 서버가 403 으로 막는다. */
export function fetchChapter(bookId: string, chapterId: number, chapters: number[]): Promise<ChapterText> {
  if (MOCK) return mockChapter(bookId, chapterId, chapters);
  return request<ChapterText>(`/api/books/${bookId}/chapters/${chapterId}?chapters=${chapters.join(",")}`);
}

// ---- 목(mock) 모드: VITE_MOCK=1 일 때 백엔드 없이 화면 확인용 ----

let mockBooks: Book[] = [
  {
    id: "white-nights",
    title: "백야",
    author: "표도르 도스토옙스키",
    chapters: [
      { id: 1, title: "첫째 밤", titleEn: "First Night", paragraphs: 57 },
      { id: 2, title: "둘째 밤", titleEn: "Second Night", paragraphs: 120 },
      { id: 3, title: "나스텐카의 이야기", titleEn: "Nastenka's History", paragraphs: 44 },
      { id: 4, title: "셋째 밤", titleEn: "Third Night", paragraphs: 61 },
      { id: 5, title: "넷째 밤", titleEn: "Fourth Night", paragraphs: 98 },
      { id: 6, title: "아침", titleEn: "Morning", paragraphs: 12 },
    ],
    characters: [{ id: "dreamer", name: "몽상가" }],
  },
];

const mockSecondBook: Book = {
  id: "notes-from-underground",
  title: "지하로부터의 수기",
  author: "표도르 도스토옙스키",
  chapters: [
    { id: 1, title: "1부 1장", titleEn: "Part I, Section I", paragraphs: 10 },
    { id: 2, title: "1부 2장", titleEn: "Part I, Section II", paragraphs: 4 },
    { id: 3, title: "1부 3장", titleEn: "Part I, Section III", paragraphs: 7 },
  ],
  characters: [{ id: "underground-man", name: "지하생활자" }],
};

/** 잠시 뒤 두 번째 책이 색인된 것처럼 흉내 낸다. */
function mockRefresh(): Promise<RefreshResult> {
  return new Promise((resolve) =>
    setTimeout(() => {
      mockBooks = [mockBooks[0], mockSecondBook];
      resolve({
        ready: true,
        books: [...mockBooks],
        ms: 1500,
        trace: [
          { step: "scan", detail: "corpus 에서 책 2권 발견 (mock)", ms: 40 },
          { step: "link", detail: "notes-from-underground 3개 장 연결", ms: 60 },
          { step: "index", detail: "AutoRAG 색인 완료", ms: 1400 },
        ],
      });
    }, 1500),
  );
}

function mockChapter(bookId: string, chapterId: number, chapters: number[]): Promise<ChapterText> {
  const chapter = mockBooks.find((b) => b.id === bookId)?.chapters.find((c) => c.id === chapterId);
  if (!chapter) return Promise.reject(new Error("없는 작품 또는 장입니다"));
  if (!chapters.includes(chapterId)) return Promise.reject(new Error("아직 고르지 않은 장의 원문은 열 수 없습니다"));
  return Promise.resolve({
    chapter: chapterId,
    title: chapter.title,
    paragraphs: Array.from({ length: 30 }, (_, i) => ({
      id: `WN-0${chapterId}-${String(i + 1).padStart(3, "0")}`,
      text: `(목 데이터) ${chapter.titleEn}, paragraph ${i + 1}. It suddenly seemed to me that I was lonely, that every one was forsaking me and going away from me.`,
    })),
  });
}

/** 질문에 "결말"이 들어가면 out_of_scope, "오류"가 들어가면 에러를 흉내 낸다. */
function mockReply(body: ChatRequest): ChatResponse {
  const first = body.chapters[0];
  const title = mockBooks.find((b) => b.id === body.bookId)?.chapters.find((c) => c.id === first)?.title ?? "";
  const outOfScope = body.question.includes("결말");
  return {
    sessionId: body.sessionId ?? crypto.randomUUID(),
    reply: outOfScope
      ? "그 일은 아직 제게 일어나지 않았습니다. 저는 그 밤까지만 알고 있어요."
      : "아, 그 밤 말씀이군요… 저는 페테르부르크의 거리를 혼자 걷고 있었습니다. 도시 전체가 저를 버리고 별장으로 떠나는 것만 같았지요.",
    interpretation: outOfScope ? "" : "몽상가의 고독은 도시의 텅 빈 풍경에 투사되어 나타납니다. (목 데이터)",
    evidence:
      outOfScope || !body.ragEnabled
        ? []
        : [
            {
              chapter: first,
              chapterTitle: title,
              excerpt: `[WN-0${first}-003] It suddenly seemed to me that I was lonely, that every one was forsaking me and going away from me.`,
              paragraphIds: [`WN-0${first}-003`],
            },
            {
              chapter: first,
              chapterTitle: title,
              excerpt: `[WN-0${first}-005] I have been living in Petersburg for eight years and have hardly an acquaintance.`,
              paragraphIds: [`WN-0${first}-005`, `WN-0${first}-006`],
            },
          ],
    trace: [
      { step: "query", detail: body.question },
      { step: "scope", detail: `chapters ${body.chapters.join(", ")}`, scope: "mock" },
      ...(body.ragEnabled ? [{ step: "agent", detail: "AutoRAG agent 호출 (mock)", ms: 1234 }] : []),
      { step: "done", detail: "응답 생성 완료", ms: 2500 },
    ],
    status: outOfScope ? "out_of_scope" : "answered",
  };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 검색 로그 → 답 조각 → 완료 순서를 타이머로 흉내 낸다. */
async function mockChatStream(body: ChatRequest, onEvent: (event: ChatStreamEvent) => void): Promise<void> {
  const reply = mockReply(body);
  await wait(800);
  if (body.question.includes("오류")) throw new Error("AutoRAG 호출 실패 (mock 502)");
  onEvent({ type: "trace", trace: reply.trace, evidence: reply.evidence });
  for (let i = 0; i < reply.reply.length; i += 3) {
    await wait(40);
    onEvent({ type: "delta", text: reply.reply.slice(i, i + 3) });
  }
  onEvent({ type: "done", ...reply });
}
