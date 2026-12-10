import type {
  Book,
  ChapterText,
  ChatRequest,
  ChatResponse,
  IndexStatus,
  RefreshResult,
  ChatStreamEvent,
  SpeakerReply,
} from "./types";

const API_URL = (import.meta.env.VITE_API_URL as string | undefined) || "http://localhost:8000";
/** VITE_MOCK=1 이거나 `npm run dev:mock` 이면 백엔드 없이 내장 응답으로 화면을 띄운다(개발용). */
export const MOCK = import.meta.env.VITE_MOCK === "1" || import.meta.env.MODE === "mock";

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

export function fetchIndexStatus(): Promise<IndexStatus> {
  if (MOCK) return Promise.resolve({ ready: true, indexError: "" });
  return request<IndexStatus>("/api/index/status");
}

/** corpus 폴더를 다시 색인한다. 몇 분 걸릴 수 있다. */
export function refreshBooks(): Promise<RefreshResult> {
  if (MOCK) return mockRefresh();
  return request<RefreshResult>("/api/books/refresh", { method: "POST" });
}

/** 장 원문. chapters 는 독자가 고른 장이며, 그 밖의 장은 서버가 403 으로 막는다. */
export function fetchChapter(bookId: string, chapterId: number, chapters: number[]): Promise<ChapterText> {
  if (MOCK) return mockChapter(bookId, chapterId, chapters);
  return request<ChapterText>(`/api/books/${bookId}/chapters/${chapterId}?chapters=${chapters.join(",")}`);
}

export function sendChat(body: ChatRequest): Promise<ChatResponse> {
  if (MOCK) return mockChat(body);
  return request<ChatResponse>("/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** 답변을 SSE 로 받아 이벤트마다 onEvent 를 부른다. error 이벤트나 중간에 끊긴 응답은 Error 로 던진다. */
export async function sendChatStream(
  body: ChatRequest,
  onEvent: (event: ChatStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (MOCK) {
    // 내장 응답 모드: 완성된 답을 조각내어 흘려보낸다. 여러 명이면 인물마다 차례로 답한다.
    const res = await mockChat(body);
    onEvent({ type: "trace", trace: res.trace, evidence: res.evidence });
    const replies = mockReplies(body, res);
    for (const r of replies) {
      if (replies.length > 1) onEvent({ type: "speaker", characterId: r.characterId, name: r.name });
      for (let i = 0; i < r.reply.length; i += 4) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        onEvent({ type: "delta", text: r.reply.slice(i, i + 4) });
      }
    }
    onEvent({ type: "done", ...res, replies });
    return;
  }
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new Error(`서버에 연결할 수 없습니다 (${API_URL})`);
  }
  if (!res.ok || !res.body) throw new Error(`요청 실패 (HTTP ${res.status})`);
  const reader = res.body.getReader();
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

// ---- 백엔드 없이 화면을 띄울 때 쓰는 내장 응답 (VITE_MOCK=1) ----

const mockBooks: Book[] = [
  {
    id: "white-nights",
    title: "백야",
    author: "표도르 도스토옙스키",
    chapters: [
      { id: 1, title: "첫째 밤", titleEn: "First Night", paragraphs: 57 },
      { id: 2, title: "둘째 밤", titleEn: "Second Night", paragraphs: 146 },
      { id: 3, title: "셋째 밤", titleEn: "Third Night", paragraphs: 55 },
      { id: 4, title: "넷째 밤", titleEn: "Fourth Night", paragraphs: 92 },
      { id: 5, title: "아침", titleEn: "Morning", paragraphs: 23 },
    ],
    characters: [
      { id: "dreamer", name: "몽상가", graphId: "narrator", firstChapter: 1 },
      { id: "nastenka", name: "나스텐카", firstChapter: 1 },
      { id: "grandmother", name: "할머니", firstChapter: 2 },
      { id: "fekla", name: "페클라(하녀)", firstChapter: 2 },
      { id: "new-lodger", name: "하숙인 청년", firstChapter: 2 },
      { id: "matrona", name: "마트로나", firstChapter: 4 },
    ],
  },
  {
    id: "notes-from-underground",
    title: "지하로부터의 수기",
    author: "표도르 도스토옙스키",
    chapters: [10, 4, 7, 2, 1, 2, 2, 6, 3, 5, 15, 29, 6, 40, 99, 26, 121, 13, 46, 35, 25].map((paragraphs, i) => {
      const part = i < 11 ? 1 : 2;
      const no = part === 1 ? i + 1 : i - 10;
      return { id: i + 1, title: `${part}부 ${no}장`, titleEn: `Part ${part}, Chapter ${no}`, paragraphs };
    }),
    characters: [{ id: "underground-man", name: "지하 생활자" }],
  },
];

const PASSAGES = [
  {
    id: "WN-01-028",
    text: `"Well, yes; but do, for goodness' sake, be kind. Think what I am! Here, I am twenty-six and I have never seen any one. How can I speak well, tactfully, and to the point? It will seem better to you when I have told you everything openly...."`,
  },
  {
    id: "WN-01-022",
    text: `"Yes; if my arm trembles, it is because it has never been held by a pretty little hand like yours. I am a complete stranger to women; that is, I have never been used to them. You see, I am alone.... I don't even know how to talk to them."`,
  },
  {
    id: "WN-01-003",
    text: "So now you understand, reader, in what sense I am acquainted with all Petersburg.",
  },
];

function mockRefresh(): Promise<RefreshResult> {
  return new Promise((resolve) =>
    setTimeout(
      () =>
        resolve({
          ready: true,
          books: [...mockBooks],
          ms: 1500,
          trace: [
            { step: "scan", detail: `corpus 에서 책 ${mockBooks.length}권 발견`, ms: 40 },
            { step: "link", detail: "장 폴더 연결", ms: 60 },
            { step: "index", detail: "AutoRAG 색인 완료", ms: 1400 },
          ],
        }),
      1500,
    ),
  );
}

const MOCK_TEXT: Record<string, string> = {
  ...Object.fromEntries(PASSAGES.map((p) => [p.id, p.text])),
  "NU-01-001":
    "I am a sick man.... I am a spiteful man. I am an unattractive man. I believe my liver is diseased. However, I know nothing at all about my disease, and do not know for certain what ails me.",
};

function mockChapter(bookId: string, chapterId: number, chapters: number[]): Promise<ChapterText> {
  const chapter = mockBooks.find((b) => b.id === bookId)?.chapters.find((c) => c.id === chapterId);
  if (!chapter) return Promise.reject(new Error("없는 작품 또는 장입니다"));
  if (!chapters.includes(chapterId)) return Promise.reject(new Error("아직 고르지 않은 장의 원문은 열 수 없습니다"));
  const prefix = bookId === "white-nights" ? "WN" : "NU";
  return Promise.resolve({
    chapter: chapterId,
    title: chapter.title,
    paragraphs: Array.from({ length: Math.min(chapter.paragraphs, 40) }, (_, i) => {
      const id = `${prefix}-${String(chapterId).padStart(2, "0")}-${String(i + 1).padStart(3, "0")}`;
      return { id, text: MOCK_TEXT[id] ?? "It was a wonderful night, such a night as is only possible when we are young, dear reader." };
    }),
  });
}

/** 단체 대화 흉내: 첫 인물은 원래 답, 다음 인물들은 앞사람의 말에 짧게 반응한다. */
function mockReplies(body: ChatRequest, res: ChatResponse): SpeakerReply[] {
  const characters = mockBooks.find((b) => b.id === body.bookId)?.characters ?? [];
  const name = (id: string) => characters.find((c) => c.id === id)?.name ?? id;
  return body.characterIds.map((id, i) => ({
    characterId: id,
    name: name(id),
    reply:
      i === 0
        ? res.reply
        : `${name(body.characterIds[i - 1])}의 말을 들으니 저도 한마디 보태고 싶네요. 제가 기억하는 것도 고른 장까지뿐이지만, 그 마음은 알 것 같아요.`,
    interpretation: i === 0 ? res.interpretation : "",
    status: res.status,
  }));
}

/** 질문에 "결국"·"결말"이 들어가면 out_of_scope, "오류"가 들어가면 502 를 흉내 낸다. */
function mockChat(body: ChatRequest): Promise<ChatResponse> {
  if (body.bookId === "notes-from-underground") return mockUnderground(body);
  const book = mockBooks[0];
  const last = Math.max(...body.chapters);
  const lastTitle = book.chapters.find((c) => c.id === last)?.title ?? "";
  const outOfScope = /결국|결말|마지막/.test(body.question);
  const evidence =
    outOfScope || !body.ragEnabled
      ? []
      : PASSAGES.map((p) => ({
          chapter: 1,
          chapterTitle: book.chapters[0].title,
          excerpt: `[${p.id}] ${p.text}`,
          paragraphIds: [p.id],
        }));
  const reply: ChatResponse = {
    sessionId: body.sessionId ?? crypto.randomUUID(),
    reply: outOfScope
      ? `그건 저도 아직 모릅니다. 제가 기억하는 건 ${lastTitle}까지예요. 그다음 일은 당신이 더 읽어 주셔야 함께 이야기할 수 있겠지요.`
      : "저는 스물여섯이 되도록 누구와도 제대로 사귀어 본 적이 없는 사람입니다. 페테르부르크에 산 지 여덟 해가 되었지만, 제가 아는 건 거리와 집들뿐이었지요. 여자 앞에서는 손이 떨릴 만큼 수줍고요. 그래서 그날 밤, 저도 모르게 제 이야기를 다 털어놓고 싶어졌던 겁니다.",
    interpretation: outOfScope
      ? ""
      : "몽상가는 자신의 고독과 수줍음을 숨기지 않고 고백하는데, 이 솔직함이 나스텐카와 가까워지는 계기가 됩니다.",
    evidence,
    trace: [
      { step: "query", detail: outOfScope ? "how does the story end for the two" : "who is the narrator, shy and lonely" },
      { step: "scope", detail: `chapters ${body.chapters.join(", ")}`, scope: body.chapters.map((c) => `ch${String(c).padStart(2, "0")}`).join(", ") },
      ...(body.ragEnabled ? [{ step: "searchDocuments", detail: `결과 ${evidence.length}건`, ms: 1240 }] : []),
      { step: "answer", detail: "qwen3.7-plus", ms: 1870 },
    ],
    status: outOfScope ? "out_of_scope" : "answered",
  };
  return new Promise((resolve, reject) =>
    setTimeout(
      () => (body.question.includes("오류") ? reject(new Error("검색 서비스에 연결하지 못했습니다")) : resolve(reply)),
      1800,
    ),
  );
}

function mockUnderground(body: ChatRequest): Promise<ChatResponse> {
  const book = mockBooks[1];
  const outOfScope = /결국|결말|마지막/.test(body.question);
  const lastTitle = book.chapters.find((c) => c.id === Math.max(...body.chapters))?.title ?? "";
  const reply: ChatResponse = {
    sessionId: body.sessionId ?? crypto.randomUUID(),
    reply: outOfScope
      ? `그 뒤의 일을 내가 왜 지금 말해야 하오? 당신이 읽은 건 ${lastTitle}까지요. 나머지는 직접 읽어 보시오.`
      : "나는 병든 인간이오… 심술궂은 인간이오. 매력이라곤 없는 인간이지. 간이 아픈 것 같은데, 사실 내 병에 대해선 아무것도 모르오. 그래도 의사에겐 가지 않소. 심술 때문에 말이오.",
    interpretation: outOfScope ? "" : "화자는 스스로를 깎아내리면서도 그 고백을 일종의 자존심처럼 내세우는, 모순된 태도로 이야기를 시작합니다.",
    evidence:
      outOfScope || !body.ragEnabled
        ? []
        : [
            {
              chapter: 1,
              chapterTitle: book.chapters[0].title,
              excerpt: "[NU-01-001] I am a sick man.... I am a spiteful man. I am an unattractive man. I believe my liver is diseased. However, I know nothing at all about my disease, and do not know for certain what ails me.",
              paragraphIds: ["NU-01-001"],
            },
          ],
    trace: [
      { step: "query", detail: "why does the narrator call himself sick and spiteful" },
      { step: "scope", detail: `chapters ${body.chapters.join(", ")}` },
      ...(body.ragEnabled ? [{ step: "searchDocuments", detail: `결과 ${outOfScope ? 0 : 1}건`, ms: 1080 }] : []),
      { step: "answer", detail: "qwen3.7-plus", ms: 1640 },
    ],
    status: outOfScope ? "out_of_scope" : "answered",
  };
  return new Promise((resolve) => setTimeout(() => resolve(reply), 1600));
}
