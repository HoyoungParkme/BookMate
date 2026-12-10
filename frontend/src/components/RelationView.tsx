import { useEffect, useRef, useState, type RefObject } from "react";
import { pairKey, type GraphView, type Person } from "../graph";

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

/** 관계도 상자의 실제 너비를 잰다. viewBox 를 줄여 그리지 않고 실제 픽셀로 그려야 글자가 작아지지 않는다. */
function useWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

type Point = { x: number; y: number };

/** 관계가 가장 많은 인물을 가운데, 나머지를 타원 위에 둔다. 좌우 여백은 옆에 붙는 이름표 자리다. */
function placePeople(people: Person[], W: number, H: number): Record<string, Point> {
  const out: Record<string, Point> = {};
  if (people.length === 0) return out;
  const cx = W / 2;
  const cy = H / 2;
  out[people[0].id] = { x: cx, y: cy };
  const rest = people.slice(1);
  const rx = Math.max(70, W / 2 - (W < NARROW ? 64 : 170));
  const ry = Math.max(60, H / 2 - 100);
  rest.forEach((p, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / rest.length;
    out[p.id] = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
  return out;
}

/** 이 너비보다 좁으면 세로로 긴 캔버스를 쓰고 이름표를 위/아래에만 둔다. */
const NARROW = 640;

/** 가운데: 고른 장까지의 인물 관계도와 인물 카드 */
export default function RelationView(props: Props) {
  const { bookTitle, readToTitle, chapterTitle, graph, selection, onSelect, picked, canPick, onTogglePick, onTalk } = props;
  const [boxRef, measured] = useWidth<HTMLDivElement>();
  // 마우스를 올린 인물/선: 누르지 않아도 관련 없는 것을 흐리게 해서 미리 보여 준다.
  const [hover, setHover] = useState<GraphSelection>(null);
  const W = measured || 760;
  const narrow = W < NARROW;
  const H = narrow ? 600 : 440;
  const pos = placePeople(graph.people, W, H);
  const maxEdge = Math.max(1, ...graph.edges.map((e) => e.count));
  const maxRel = Math.max(1, ...graph.people.map((p) => p.relationCount));
  const radius = (p: Person) => Math.round(16 + 14 * Math.sqrt(p.relationCount / maxRel));
  const focus = hover ?? selection;
  const isActivePerson = (id: string, s: GraphSelection = focus) =>
    s == null ||
    (s.kind === "person" && (s.id === id || graph.edges.some((e) => e.count > 0 && pairKey(e.a, e.b) === pairKey(s.id, id)))) ||
    (s.kind === "pair" && (s.a === id || s.b === id));
  const isActiveEdge = (a: string, b: string) =>
    focus == null ||
    (focus.kind === "person" && (focus.id === a || focus.id === b)) ||
    (focus.kind === "pair" && pairKey(focus.a, focus.b) === pairKey(a, b));
  const center = graph.people[0] ? pos[graph.people[0].id] : { x: W / 2, y: H / 2 };
  // 굵은 선이 가는 선을 덮도록 관계 수가 적은 선부터 그린다.
  const edges = [...graph.edges].sort((x, y) => x.count - y.count);

  return (
    <div className="relations">
      <div className="relations-head">
        <h2 className="intro-title">
          『{bookTitle}』 {readToTitle}까지의 인물
        </h2>
        {picked.length > 0 && (
          // 카드의 "+ 대화 상대"로 한 명 이상 고르면 나타난다. 여럿이면 단체 대화.
          <div className="talk-bar">
            <span>
              {picked.map((id) => graph.people.find((p) => p.id === id)?.name ?? id).join(", ")}
              {picked.length > 1 ? " · 단체 대화" : ""}
            </span>
            <button type="button" className="btn-primary" onClick={onTalk}>
              대화하기
            </button>
          </div>
        )}
      </div>

      <figure className="graph-card">
        <div className="graph-box" ref={boxRef} style={{ height: H }} onPointerLeave={() => setHover(null)}>
          <svg className="graph" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${readToTitle}까지의 인물 관계도`}>
            {edges.map((e) => {
              const p = pos[e.a];
              const q = pos[e.b];
              if (!p || !q) return null;
              const active = isActiveEdge(e.a, e.b);
              const lit = focus != null && active;
              // 숫자 배지: 아무것도 안 골랐을 땐 2개 이상인 선만, 고르면 관련 선 모두
              const badge = focus ? active : e.count > 1;
              const mx = (p.x + q.x) / 2;
              const my = (p.y + q.y) / 2;
              return (
                <g
                  key={pairKey(e.a, e.b)}
                  className={`edge${active ? "" : " is-dim"}${lit ? " is-lit" : ""}`}
                  onClick={() => onSelect({ kind: "pair", a: e.a, b: e.b })}
                  onPointerEnter={() => setHover({ kind: "pair", a: e.a, b: e.b })}
                >
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="edge-hit" />
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} className="edge-line" strokeWidth={2.5 + 9.5 * Math.sqrt(e.count / maxEdge)} />
                  {badge && (
                    <>
                      <circle cx={mx} cy={my} r={e.count >= 100 ? 17 : 14} className="edge-badge" />
                      <text x={mx} y={my} className="edge-count">
                        {e.count}
                      </text>
                    </>
                  )}
                </g>
              );
            })}
            {graph.people.map((p) => {
              const at = pos[p.id];
              const r = radius(p);
              const selected =
                (selection?.kind === "person" && selection.id === p.id) ||
                (selection?.kind === "pair" && (selection.a === p.id || selection.b === p.id));
              return (
                <g
                  key={p.id}
                  className={`node${isActivePerson(p.id) ? "" : " is-dim"}${selected ? " is-selected" : ""}${picked.includes(p.id) ? " is-picked" : ""}`}
                  transform={`translate(${at.x} ${at.y})`}
                  onClick={() => onSelect({ kind: "person", id: p.id })}
                  onPointerEnter={() => setHover({ kind: "person", id: p.id })}
                  tabIndex={0}
                  role="button"
                  aria-label={`${p.name}, 관계 ${p.relationCount}개`}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter" || ev.key === " ") onSelect({ kind: "person", id: p.id });
                  }}
                >
                  <circle r={r + 5} className="node-ring" />
                  <circle r={r} fill={p.color} />
                  <text className="node-initial" style={{ fontSize: Math.round(r * 0.62) }}>
                    {p.name.slice(0, 1)}
                  </text>
                </g>
              );
            })}
            {/* 이름표는 원과 선 위에 따로 그린다. 가운데에서 먼 쪽(바깥)에 붙여 선과 덜 겹치게 한다. */}
            {graph.people.map((p, i) => {
              const at = pos[p.id];
              const r = radius(p);
              const dx = i === 0 ? 0 : (at.x - center.x) / (W / 2);
              const up = i > 0 && at.y < center.y - 1;
              const side = narrow ? 0 : dx > 0.35 ? 1 : dx < -0.35 ? -1 : 0;
              const x = side * (r + 10);
              const y1 = side ? -2 : up ? -(r + 26) : r + 20;
              const y2 = side ? 14 : up ? -(r + 10) : r + 36;
              return (
                <g
                  key={p.id}
                  className={`node-label${isActivePerson(p.id) ? "" : " is-dim"}`}
                  transform={`translate(${at.x} ${at.y})`}
                  style={{ textAnchor: side > 0 ? "start" : side < 0 ? "end" : "middle" }}
                  onClick={() => onSelect({ kind: "person", id: p.id })}
                  onPointerEnter={() => setHover({ kind: "person", id: p.id })}
                  aria-hidden="true"
                >
                  <text x={x} y={y1} className="node-name">
                    {p.name}
                  </text>
                  <text x={x} y={y2} className="node-sub">
                    {chapterTitle(p.first[0])}부터 · 관계 {p.relationCount}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
        <figcaption className="graph-legend">
          <span>
            <i className="legend-dot legend-dot-s" />
            <i className="legend-dot legend-dot-l" /> 원 크기 = 그 인물의 관계 수
          </span>
          <span>
            <i className="legend-thin" />
            <i className="legend-thick" /> 선 굵기·숫자 = 두 사람 사이 관계 수
          </span>
          <span>흐린 인물 = 고른 인물과 직접 관계 없음 · 누르면 자세히 볼 수 있어요</span>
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
            dim={!isActivePerson(p.id, selection)}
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
