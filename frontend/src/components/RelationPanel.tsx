import { pairKey, type GraphView } from "../graph";
import type { GraphSelection } from "./RelationView";

interface Props {
  graph: GraphView | null;
  selection: GraphSelection;
  chapterTitle: (id: number) => string;
  onSelect: (s: GraphSelection) => void;
  open: boolean;
  onClose: () => void;
}

/** 오른쪽(관계도 탭): 고른 인물의 관계 목록이나 두 사람의 관계 흐름 */
export default function RelationPanel({ graph, selection, chapterTitle, onSelect, open, onClose }: Props) {
  return (
    <aside className={`panel${open ? " is-open" : ""}`} aria-label="인물 관계 자세히 보기">
      <div className="panel-tabs">
        <span className="panel-tab is-active">{selection?.kind === "pair" ? "두 사람의 관계 흐름" : "인물의 관계"}</span>
        <button type="button" className="panel-close" onClick={onClose} aria-label="닫기">
          ×
        </button>
      </div>
      <div className="panel-body">
        {!graph || !selection ? (
          <p className="panel-lead">관계도에서 인물이나 선을 누르면 여기에 자세한 관계가 표시됩니다.</p>
        ) : selection.kind === "pair" ? (
          <PairFlow graph={graph} a={selection.a} b={selection.b} chapterTitle={chapterTitle} />
        ) : (
          <PersonRelations graph={graph} id={selection.id} chapterTitle={chapterTitle} onSelect={onSelect} />
        )}
      </div>
    </aside>
  );
}

function PairFlow({ graph, a, b, chapterTitle }: { graph: GraphView; a: string; b: string; chapterTitle: (id: number) => string }) {
  const key = pairKey(a, b);
  const items = graph.relations.filter((r) => pairKey(r.source, r.target) === key);
  const chapters = [...new Set(items.map((r) => r.at[0]))];
  const name = (id: string) => graph.byId[id]?.name ?? id;
  if (items.length === 0) return <p className="panel-lead">고른 범위에서는 두 사람 사이의 관계가 아직 나오지 않았어요.</p>;
  return (
    <>
      <div className="flow-head">
        <h3>
          {name(a)} · {name(b)}
        </h3>
        <p>
          관계 {items.length}개 · {chapterTitle(chapters[0])}부터 {chapterTitle(chapters[chapters.length - 1])}까지
        </p>
      </div>
      {chapters.map((ch) => {
        const inCh = items.filter((r) => r.at[0] === ch);
        return (
          <section key={ch} className="flow">
            <h4 className="flow-chapter">
              {chapterTitle(ch)} · {inCh.length}개
            </h4>
            <ol className="flow-list">
              {inCh.map((r, i) => (
                <li key={i} className="flow-item">
                  <p className="flow-who">
                    <span>
                      {name(r.source)} → {name(r.target)}
                    </span>
                    <span>{r.at[1]}문단</span>
                  </p>
                  <p className="flow-label">{r.label}</p>
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </>
  );
}

function PersonRelations({
  graph,
  id,
  chapterTitle,
  onSelect,
}: {
  graph: GraphView;
  id: string;
  chapterTitle: (id: number) => string;
  onSelect: (s: GraphSelection) => void;
}) {
  const person = graph.byId[id];
  if (!person) return null;
  return (
    <>
      <div className="flow-head">
        <h3>{person.name}</h3>
        <p>
          {chapterTitle(person.first[0])} {person.first[1]}문단에서 처음 등장 · 상대 {person.partners.length}명
        </p>
      </div>
      {person.partners.length === 0 && <p className="panel-lead">고른 범위에서는 아직 다른 인물과의 관계가 없어요.</p>}
      <ol className="flow-list">
        {person.partners.map((pt) => (
          <li key={pt.id} className="flow-item">
            <p className="flow-who">
              <span>{graph.byId[pt.id]?.name ?? pt.id}</span>
              <span>관계 {pt.count}개</span>
            </p>
            <p className="flow-label">최근: {pt.latest}</p>
            <button type="button" className="btn-link flow-more" onClick={() => onSelect({ kind: "pair", a: id, b: pt.id })}>
              관계 흐름 보기
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
