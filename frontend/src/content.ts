/** 작품별 화면 문구(표지 색, 추천 질문). 백엔드 book.json 에 없는 화면 전용 정보만 둔다. */

export interface Suggestion {
  question: string;
  hint: string;
}

interface BookLook {
  titleEn: string;
  year: number;
  cover: string;
  suggestions: Suggestion[];
}

const LOOKS: Record<string, BookLook> = {
  "white-nights": {
    titleEn: "White Nights",
    year: 1848,
    cover: "#2d4a63",
    suggestions: [
      { question: "당신은 어떤 사람인가요?", hint: "인물의 성격을 물어볼 때" },
      { question: "페테르부르크가 왜 그렇게 쓸쓸했나요?", hint: "장면의 분위기가 궁금할 때" },
      { question: "나스텐카를 처음 만났을 때 어떤 마음이었나요?", hint: "인물의 속마음이 궁금할 때" },
      { question: "결국 두 사람은 어떻게 되나요?", hint: "결말이 궁금할 때" },
    ],
  },
  "notes-from-underground": {
    titleEn: "Notes from Underground",
    year: 1864,
    cover: "#6a3f2e",
    suggestions: [
      { question: "당신은 왜 스스로를 병든 사람이라고 하나요?", hint: "화자의 첫마디가 궁금할 때" },
      { question: "지하에 산다는 건 무슨 뜻인가요?", hint: "헷갈리는 표현을 물어볼 때" },
      { question: "결국 당신은 어떻게 되나요?", hint: "결말이 궁금할 때" },
    ],
  },
};

const FALLBACK: BookLook = {
  titleEn: "",
  year: 0,
  cover: "#5b5248",
  suggestions: [
    { question: "당신은 어떤 사람인가요?", hint: "인물의 성격을 물어볼 때" },
    { question: "지금까지 가장 기억에 남는 장면은 무엇인가요?", hint: "읽은 부분을 돌아볼 때" },
  ],
};

export function bookLook(bookId: string): BookLook {
  return LOOKS[bookId] ?? FALLBACK;
}

/** 받침 유무에 따라 조사를 붙인다. 예: josa("몽상가", "이", "가") → "몽상가가" */
export function josa(word: string, withBatchim: string, without: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const batchim = code >= 0 && code <= 11171 && code % 28 !== 0;
  return word + (batchim ? withBatchim : without);
}
