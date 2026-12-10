import type { Book, ChapterText, ChatRequest, ChatResponse } from "./types";

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) || "http://localhost:8000";
export const MOCK = import.meta.env.VITE_MOCK === "1";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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
  return res.json() as Promise<T>;
}

export function fetchBooks(): Promise<Book[]> {
  if (MOCK) return Promise.resolve(mockBooks);
  return request<Book[]>("/api/books");
}

export function sendChat(body: ChatRequest): Promise<ChatResponse> {
  if (MOCK) return mockChat(body);
  return request<ChatResponse>("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** 장 원문. chapters 는 독자가 고른 장이며, 그 밖의 장은 서버가 403 으로 막는다. */
export function fetchChapter(bookId: string, chapterId: number, chapters: number[]): Promise<ChapterText> {
  if (MOCK) return mockChapter(chapterId, chapters);
  return request<ChapterText>(`/api/books/${bookId}/chapters/${chapterId}?chapters=${chapters.join(",")}`);
}

// ---- 목(mock) 모드: VITE_MOCK=1 일 때 백엔드 없이 화면 확인용 ----

const mockBooks: Book[] = [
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

function mockChapter(chapterId: number, chapters: number[]): Promise<ChapterText> {
  const chapter = mockBooks[0].chapters.find((c) => c.id === chapterId);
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
function mockChat(body: ChatRequest): Promise<ChatResponse> {
  const first = body.chapters[0];
  const title = mockBooks[0].chapters.find((c) => c.id === first)?.title ?? "";
  const outOfScope = body.question.includes("결말");
  const reply: ChatResponse = {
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
  return new Promise((resolve, reject) =>
    setTimeout(
      () => (body.question.includes("오류") ? reject(new Error("AutoRAG 호출 실패 (mock 502)")) : resolve(reply)),
      2500,
    ),
  );
}
