/** AutoRAG Agent를 감싼 검색 서버. backend가 HTTP로 호출한다. */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AutoRAGAgent, buildAgentOptions, resolveConfig } from "@autorag/librarian";
import { resolveAgentModel } from "@autorag/librarian/core";

const CORPUS = "/corpus";
const SETS = "/workspace/sets";
const HOME = process.env.AUTORAG_HOME ?? "/workspace/home";
const env = (name: string, fallback = ""): string => process.env[name] || fallback;

/**
 * AutoRAG의 scope는 폴더 하나만 가리킬 수 있다. 그래서 "고른 장 묶음"마다
 * 폴더를 미리 만들어 둔다 (예: white-nights/s-1-2 에는 1장과 2장만 있다).
 */
function buildChapterSets(): string[] {
	rmSync(SETS, { recursive: true, force: true });
	mkdirSync(SETS, { recursive: true });
	const books: string[] = [];
	for (const book of readdirSync(CORPUS, { withFileTypes: true })) {
		if (!book.isDirectory() || !existsSync(join(CORPUS, book.name, "book.json"))) continue;
		books.push(book.name);
		const meta = JSON.parse(readFileSync(join(CORPUS, book.name, "book.json"), "utf8"));
		const ids: number[] = meta.chapters.map((c: { id: number }) => c.id);
		// 장이 많은 책은 묶음 수가 폭발하므로 "처음부터 N장까지" 묶음만 만든다 (화면도 그렇게 고른다).
		const masks: number[][] =
			ids.length <= 6
				? Array.from({ length: (1 << ids.length) - 1 }, (_, m) => ids.filter((_, i) => (m + 1) & (1 << i)))
				: ids.map((_, i) => ids.slice(0, i + 1));
		for (const picked of masks) {
			const dir = join(SETS, book.name, `s-${picked.join("-")}`);
			mkdirSync(dir, { recursive: true });
			for (const id of picked) {
				const ch = String(id).padStart(2, "0");
				cpSync(join(CORPUS, book.name, `ch${ch}`, "text.md"), join(dir, `ch${ch}.md`));
				// 인물 관계 카드(그 장 원문만으로 만든 것)도 같은 범위에 함께 색인한다.
				const relations = join(CORPUS, book.name, `ch${ch}`, "relations.md");
				if (existsSync(relations)) cpSync(relations, join(dir, `rel-ch${ch}.md`));
			}
		}
	}
	return books;
}

function writeConfig(): void {
	mkdirSync(HOME, { recursive: true });
	const baseUrl = env("OPENAI_BASE_URL", "https://api.openai.com/v1");
	const config = {
		searchPaths: [SETS],
		workspacePath: "/workspace/ws",
		model: {
			provider: "bookmate",
			id: env("AGENT_MODEL", env("CHAT_MODEL")),
			api: "openai-completions",
			baseUrl,
			apiKeyEnv: "OPENAI_API_KEY",
			reasoning: false,
		},
		// 판단 모델(Jev) 대신 같은 채팅 모델이 판단하게 한다. 별도 키가 필요 없다.
		jev: { backend: "sllm", sllm: { model: { provider: "bookmate", id: env("AGENT_MODEL", env("CHAT_MODEL")) } } },
		queryDecomposition: { model: { provider: "bookmate", id: env("AGENT_MODEL", env("CHAT_MODEL")) } },
		minSync: {
			enabled: true,
			autoInstall: true,
			embedder: {
				id: `openai:${env("EMBEDDING_MODEL")}`,
				baseUrl: baseUrl.replace(/\/v1\/?$/u, ""),
				apiKeyEnv: "OPENAI_API_KEY",
				dimension: Number(env("EMBEDDING_DIM", "1024")),
				batchSize: 10,
			},
		},
	};
	writeFileSync(join(HOME, "config.json"), JSON.stringify(config, null, 2));
}

let books = buildChapterSets();
writeConfig();
const config = resolveConfig({ flags: {} });
const resolved = await resolveAgentModel(config);
const baseOptions = buildAgentOptions(config);
// 판단(sLLM)·질문 나누기 모델도 같은 채팅 모델을 쓴다. 라이브러리 MCP 서버의 연결 방식과 같다.
const sameModel = { model: resolved.model, ...(resolved.apiKey === undefined ? {} : { apiKey: resolved.apiKey }) };
const agent = new AutoRAGAgent({
	...baseOptions,
	...sameModel,
	queryDecomposition: sameModel,
	jev: { ...baseOptions.jev, sllm: sameModel },
});
let ready = false;
let indexError = "";
// 새 책 색인이 뒤에서 도는 중인지
let indexing = false;
agent
	.refresh(false)
	.then(() => {
		ready = true;
		console.log("index ready");
	})
	.catch((error: unknown) => {
		indexError = String(error);
		console.error("index failed", error);
	});

interface SearchBody {
	/** 검색어 목록. 보통 [한국어 질문, 영어 검색어] 두 개가 온다. */
	queries: string[];
	bookId: string;
	chapters: number[];
	/** fast: 방법별 검색 결과를 합친다(수 초). deep: AutoRAG Agent가 반복 검색·원문 확인을 한다. */
	mode?: "fast" | "deep";
}

interface Hit {
	chapter: number | null;
	excerpt: string;
	score: number;
	foundBy: string[];
}

const chapterOf = (source: string | undefined): number | null => {
	const match = /ch(\d{2})\.md/u.exec(source ?? "");
	return match ? Number(match[1]) : null;
};

/** Agent는 한 번에 검색 하나만 처리하므로 요청을 줄 세운다. */
let queue: Promise<unknown> = Promise.resolve();
// 먼저 응답한 깊이 찾기가 뒤에서 마저 도는 작업. 다음 검색은 이것이 끝난 뒤 시작한다.
let leftover: Promise<unknown> = Promise.resolve();

async function search(body: SearchBody) {
	const chapters = [...new Set(body.chapters)].sort((a, b) => a - b);
	const setName = `s-${chapters.join("-")}`;
	const scope = `${SETS}/${body.bookId}/${setName}`;
	const started = Date.now();
	const elapsed = () => Date.now() - started;
	const trace: Record<string, unknown>[] = [
		{ step: "scope", detail: `AutoRAG scope = 고른 장 ${chapters.join(", ")} (다른 장은 검색 대상에서 제외)`, scope },
	];
	const inScope = (source: string | undefined) => {
		const ch = chapterOf(source);
		return ch !== null && chapters.includes(ch) && (source ?? "").includes(`${setName}/`);
	};

	if (body.mode === "deep") {
		const query = body.queries[body.queries.length - 1] ?? "";
		let final: Awaited<ReturnType<typeof agent.searchDocuments>> | undefined;
		// Agent 탐색은 도구 호출을 8~10번 차례로 해서 60~100초 걸린다. 25초 안에 범위 안 근거를 못 찾으면 빠른 검색으로 넘어간다.
		// 첫 답(preliminary)에 범위 안 근거가 있으면 바로 돌려준다. 뒤따르는 재검증은 1~2분 더 걸리므로
		// 뒤에서 마저 끝나게 두고(leftover), 다음 검색은 그것이 끝난 뒤에 시작한다.
		// 응답을 돌려준 뒤 남은 Agent 작업은 stop 으로 끊는다. 그래야 다음 검색이 기다리지 않는다.
		const stop = new AbortController();
		const limit = AbortSignal.any([stop.signal, AbortSignal.timeout(Number(env("DEEP_TIMEOUT_MS", "25000")) + 5000)]);
		let early: (() => void) | undefined;
		const gotFirst = new Promise<void>((resolve) => (early = resolve));
		let returned = false;
		const loop = (async () => {
			try {
				for await (const event of agent.searchDocumentsStream(query, { scope, signal: limit })) {
					if (returned) continue;
					if (event.type === "preliminary" && event.response.results.some((r) => inScope(r.source))) {
						final = event.response;
						trace.push({ step: "agent", detail: "첫 답의 근거 확보 (재검증은 생략)", ms: elapsed() });
						early?.();
					}
					if (event.type === "progress") {
						// 진행 문장이 한 단어씩 늘어나며 오므로, 이어지는 문장은 마지막 줄을 갈아 끼운다.
						const last = trace[trace.length - 1];
						if (last?.step === "agent" && event.text.startsWith(String(last.detail))) trace.pop();
						else if (last?.step === "agent") console.log(`[AutoRAG Agent] ${last.detail}`);
						trace.push({ step: "agent", detail: event.text, ms: elapsed() });
					}
					if (event.type === "complete") final = event.response;
				}
			} catch (error) {
				console.error("deep search stopped:", String(error).slice(0, 300));
				if (!returned) trace.push({ step: "agent", detail: `Agent 탐색 중단: ${limit.aborted ? "제한 시간 초과" : String(error).slice(0, 120)}`, ms: elapsed() });
			}
		})();
		// Agent는 모델 호출 도중에는 abort 신호를 보지 않으므로, 기다림은 타이머로 따로 끊는다.
		const deadline = Number(env("DEEP_TIMEOUT_MS", "25000"));
		const timedOut = new Promise<void>((resolve) =>
			setTimeout(() => {
				if (!returned) trace.push({ step: "agent", detail: `Agent 탐색 ${deadline / 1000}초 제한, 여기까지 찾은 것으로 진행`, ms: elapsed() });
				resolve();
			}, deadline),
		);
		await Promise.race([loop, gotFirst, timedOut]);
		returned = true;
		stop.abort();
		leftover = loop;
		const all = final?.results ?? [];
		const kept = all.filter((r) => inScope(r.source));
		trace.push({
			step: "done",
			detail: `AutoRAG Agent: 후보 ${final?.searched ?? 0}개 검토, 근거 ${kept.length}개 채택, 범위 밖 ${all.length - kept.length}개 제외`,
			ms: elapsed(),
		});
		const results: Hit[] = kept.flatMap((r) =>
			r.evidence.map((e) => ({ chapter: chapterOf(r.source), excerpt: e.excerpt, score: r.confidence ?? 0, foundBy: ["agent"] })),
		);
		if (results.length > 0) return { mode: "deep", sessionId: final?.sessionId, agentAnswer: final?.answer ?? "", results, trace };
		trace.push({ step: "fallback", detail: "Agent가 범위 안 근거를 못 찾아 빠른 검색으로 전환" });
	}

	// 빠른 검색: 검색어마다 AutoRAG 하이브리드 검색을 돌리고 순위를 합친다 (RRF, k=60).
	const merged = new Map<string, Hit>();
	let excluded = 0;
	for (const query of body.queries) {
		const t0 = Date.now();
		const hits = await agent.retrieve(query, { scope, topK: 20 });
		let kept = 0;
		hits.forEach((hit, rank) => {
			if (!inScope(hit.source)) {
				excluded++;
				return;
			}
			kept++;
			const key = `${hit.source}#${hit.content.length}#${hit.content.slice(-80)}`;
			const entry = merged.get(key) ?? { chapter: chapterOf(hit.source), excerpt: hit.content, score: 0, foundBy: [] };
			entry.score += 1 / (60 + rank + 1);
			if (!entry.foundBy.includes(query)) entry.foundBy.push(query);
			merged.set(key, entry);
		});
		trace.push({ step: "retrieve", detail: `"${query}" → 후보 ${hits.length}개, 범위 안 ${kept}개`, ms: Date.now() - t0 });
	}
	const results = [...merged.values()].sort((a, b) => b.score - a.score).slice(0, 6);
	trace.push({ step: "done", detail: `순위 합치기(RRF): 근거 ${results.length}개 채택, 범위 밖 ${excluded}개 제외`, ms: elapsed() });
	return { mode: "fast", results, trace };
}

Bun.serve({
	port: 8787,
	idleTimeout: 255,
	async fetch(req) {
		const url = new URL(req.url);
		if (url.pathname === "/health") return Response.json({ ready: ready && !indexing, indexError, books });
		if (url.pathname === "/refresh" && req.method === "POST") {
			// 원문 폴더를 다시 읽어 범위 묶음을 만들고, 색인은 뒤에서 돌린다 (몇 분 걸려 연결 제한을 넘는다).
			// 끝났는지는 /health 의 ready 로 확인한다.
			// 묶음 폴더 다시 만들기도 큐 안에서 한다. 진행 중인 검색이 읽던 파일을 지우지 않기 위해서다.
			const found = readdirSync(CORPUS, { withFileTypes: true })
				.filter((d) => d.isDirectory() && existsSync(join(CORPUS, d.name, "book.json")))
				.map((d) => d.name);
			const added = found.filter((b) => !books.includes(b));
			indexing = true;
			indexError = "";
			const started = Date.now();
			const run = queue.then(() => {
				books = buildChapterSets();
				return agent.refresh(false);
			});
			queue = run.catch(() => undefined);
			run
				.then(() => console.log(`refresh done in ${Date.now() - started}ms`))
				.catch((error) => {
					indexError = String(error);
					console.error(error);
				})
				.finally(() => {
					indexing = false;
				});
			return Response.json({
				ready: false,
				books: found,
				ms: 0,
				trace: [
					{ step: "scan", detail: `원문 폴더에서 책 ${found.length}권 확인 (새 책: ${added.join(", ") || "없음"})` },
					{ step: "index", detail: "AutoRAG 색인 시작. 바뀐 파일만 다시 임베딩합니다. 준비되면 상태가 '색인 준비됨'으로 바뀝니다." },
				],
			});
		}
		if (url.pathname === "/search" && req.method === "POST") {
			const body = (await req.json()) as SearchBody;
			if (!Array.isArray(body.chapters) || body.chapters.length === 0 || !Array.isArray(body.queries) || body.queries.length === 0)
				return Response.json({ error: "chapters and queries are required" }, { status: 400 });
			if (!ready) return Response.json({ error: `index not ready ${indexError}` }, { status: 503 });
			if (indexing) return Response.json({ error: "새 책을 색인하는 중입니다. 잠시 후 다시 물어봐 주세요." }, { status: 503 });
			const picked = [...new Set(body.chapters)].sort((a, b) => a - b);
			// 고른 장 묶음 폴더가 없으면(긴 책은 "처음부터 N장"만 있음) 조용히 0건을 내지 않고 알린다.
			if (!existsSync(join(SETS, String(body.bookId), `s-${picked.join("-")}`)))
				return Response.json({ error: `이 책은 1장부터 이어서 고른 범위만 검색할 수 있습니다 (${picked.join(", ")})` }, { status: 400 });
			const run = queue.then(() => search(body));
			queue = run.catch(() => undefined).then(() => leftover);
			try {
				return Response.json(await run);
			} catch (error) {
				console.error(error);
				return Response.json({ error: String(error) }, { status: 502 });
			}
		}
		return new Response("not found", { status: 404 });
	},
});
console.log("autorag service on :8787");
