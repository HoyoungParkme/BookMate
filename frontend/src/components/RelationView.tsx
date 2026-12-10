import { useEffect, useState } from "react";
import { layout, pairKey, type GraphView, type Person } from "../graph";

export type GraphSelection = { kind: "person"; id: string } | { kind: "pair"; a: string; b: string } | null;

interface Props {
  bookTitle: string;
  readToTitle: string;
  chapterTitle: (id: number) => string;
  graph: GraphView;
  selection: GraphSelection;
  onSelect: (s: GraphSelection) => void;
  /** 대화 상대로 고른 인물(관계도 id) */
  picked: string[];
  /** 대화할 수 있는 인물인지(book.json 에 페르소나가 있는지) */
  canPick: (personId: string) => boolean;
  onTogglePick: (personId: string) => void;
  onTalk: () => void;
}

/** 좁은 화면에서는 세로로 긴 캔버스를 써서 글자가 작아지지 않게 한다. */
function useNarrow(query = "(max-width: 860px)"): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return narrow;
}

/** 가운데: 고른 장까지의 인물 관계도와 인물 카드 */
export default function RelationView(props: Props) {
  const { bookTitle, readToTitle, chapterTitle, graph, selection, onSelect, picked, canPick, onTogglePick, onTalk } = props;
  const narrow = useNarrow();
  const W = narrow ? 400 : 760;
  const H = narrow ? 520 : 420;
  const pos = layout(graph.people, W, H);
  const max = Math.max(1, ...graph.edges.map((e) => e.count));
  const isActivePerson = (id: string) =>
    selection == null ||
    (selection.kind === "person" && (selection.id === id || graph.edges.some((e) => e.count > 0 && pairKey(e.a, e.b) === pairKey(selection.id, id)))) ||
    (selection.kind === "pair" && (selection.a === id || selection.b === id));
  const isActiveEdge = (a: string, b: string) =>
    selection == null ||
    (selection.kind === "person" && (selection.id === a || selection.id === b)) ||
    (selection.kind === "pair" && pairKey(selection.a, selection.b) === pairKey(a, b));

  return (
    <div className="relations">
      <div className="relations-head">
        <h2 className="intro-title">
          『{bookTitle}』 {readToTitle}까지의 인물
        </h2>
        <p className="relations-meta">
          {graph.people.length}명 · 관계 {graph.relations.length}개 · 고른 장까지 나온 인물과 관계만 보여요
        </p>
        <p className="talk-bar">
          <span>인물 카드에서 대화 상대를 골라 보세요 (최대 4명, 여럿이면 단체 대화)</span>
          <button type="button" className="btn-primary" disabled={picked.length === 0} onClick={onTalk}>
            대화하기 ({picked.length}명)
          </button>
        </p>
      </div>

      <figure className="graph-card">
        <svg className="graph" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${readToTitle}까지의 인물 관계도`}>
          {graph.edges.map((e) => {
            const p = pos[e.a];
            const q = pos[e.b];
            if (!p || !q) return null;
            const active = isActiveEdge(e.a, e.b);
            const mx = (p.x + q.x) / 2;
            const my = (p.y + q.y) / 2;
            return (
              <g
                key={pairKey(e.a, e.b)}
                className={`edge${active ? "" : " is-dim"}`}
                onClick={() => onSelect({ kind: "pair", a: e.a, b: e.b })}
              >
                <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="edge-hit" />
                <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="edge-line" strokeWidth={1.5 + (e.count / max) * 9} />
                <circle cx={mx} cy={my} r={11} className="edge-badge" />
                <text x={mx} y={my + 4} className="edge-count">
                  {e.count}
                </text>
              </g>
            );
          })}
          {graph.people.map((p, i) => {
            const at = pos[p.id];
            const r = i === 0 ? 30 : 24;
            const selected =
              (selection?.kind === "person" && selection.id === p.id) ||
              (selection?.kind === "pair" && (selection.a === p.id || selection.b === p.id));
            return (
              <g
                key={p.id}
                className={`node${isActivePerson(p.id) ? "" : " is-dim"}${selected ? " is-selected" : ""}${picked.includes(p.id) ? " is-picked" : ""}`}
                transform={`translate(${at.x} ${at.y})`}
                onClick={() => onSelect({ kind: "person", id: p.id })}
                tabIndex={0}
                role="button"
                aria-label={`${p.name}, 관계 ${p.relationCount}개`}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter" || ev.key === " ") onSelect({ kind: "person", id: p.id });
                }}
              >
                <circle r={r + 5} className="node-ring" />
                <circle r={r} fill={p.color} />
                <text y={6} className="node-initial">
                  {p.name.slice(0, 1)}
                </text>
                <text y={r + 20} className="node-name">
                  {p.name}
                </text>
                <text y={r + 36} className="node-sub">
                  {chapterTitle(p.first[0])}부터
                </text>
              </g>
            );
          })}
        </svg>
        <figcaption className="graph-legend">
          <span>
            <i className="legend-thin" /> 관계 적음 <i className="legend-thick" /> 관계 많음 · 숫자는 관계 수
          </span>
          <span>인물이나 선을 누르면 자세히 볼 수 있어요</span>
        </figcaption>
      </figure>

      <div className="people">
        {graph.people.map((p) => (
          <PersonCard
            key={p.id}
            person={p}
            graph={graph}
            chapterTitle={chapterTitle}
            selected={selection?.kind === "person" && selection.id === p.id}
            dim={!isActivePerson(p.id)}
            onSelect={onSelect}
            pick={canPick(p.id) ? { on: picked.includes(p.id), toggle: () => onTogglePick(p.id) } : null}
          />
        ))}
      </div>
    </div>
  );
}

function PersonCard({
  person,
  graph,
  chapterTitle,
  selected,
  dim,
  onSelect,
  pick,
}: {
  person: Person;
  graph: GraphView;
  chapterTitle: (id: number) => string;
  selected: boolean;
  dim: boolean;
  onSelect: (s: GraphSelection) => void;
  pick: { on: boolean; toggle: () => void } | null;
}) {
  return (
    <article className={`person${selected ? " is-selected" : ""}${dim ? " is-dim" : ""}${pick?.on ? " is-picked" : ""}`}>
      {pick && (
        <button type="button" className="pick-toggle" aria-pressed={pick.on} onClick={pick.toggle}>
          {pick.on ? "✓ 대화 상대" : "+ 대화 상대"}
        </button>
      )}
      <button type="button" className="person-head" onClick={() => onSelect({ kind: "person", id: person.id })}>
        <span className="avatar" style={{ background: person.color }} aria-hidden="true">
          {person.name.slice(0, 1)}
        </span>
        <span>
          <strong className="person-name">{person.name}</strong>
          <span className="person-first">
            {chapterTitle(person.first[0])} {person.first[1]}문단에서 처음 등장
          </span>
        </span>
      </button>
      <p className="person-en" lang="en">
        {person.nameEn}
      </p>
      <p className="person-chips">
        <span>
          관계 <b>{person.relationCount}</b>개
        </span>
        <span>
          상대 <b>{person.partners.length}</b>명
        </span>
      </p>
      <ul className="person-partners">
        {person.partners.slice(0, 4).map((pt) => (
          <li key={pt.id}>
            <button type="button" onClick={() => onSelect({ kind: "pair", a: person.id, b: pt.id })}>
              <span className="partner-row">
                <strong>{graph.byId[pt.id]?.name ?? pt.id}</strong>
                <span>{pt.count}개</span>
              </span>
              <span className="partner-latest">최근: {pt.latest}</span>
            </button>
          </li>
        ))}
      </ul>
    </article>
  );
}
