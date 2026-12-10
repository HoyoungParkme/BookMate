import notesFromUnderground from "./data/notes-from-underground-graph.json";
import whiteNights from "./data/white-nights-graph.json";

/** [장, 문단] */
export type Pos = [number, number];

interface RawCharacter {
  id: string;
  nameEn: string;
  first: number[];
  names: { label: string; from: number[] }[];
}
interface RawRelation {
  source: string;
  target: string;
  label: string;
  at: number[];
}
interface RawGraph {
  bookId: string;
  characters: RawCharacter[];
  relations: RawRelation[];
}

export interface Person {
  id: string;
  name: string;
  nameEn: string;
  first: Pos;
  color: string;
  relationCount: number;
  partners: Partner[];
}
export interface Partner {
  id: string;
  count: number;
  latest: string;
}
export interface Relation {
  source: string;
  target: string;
  label: string;
  at: Pos;
}
export interface Edge {
  a: string;
  b: string;
  count: number;
}
export interface GraphView {
  people: Person[];
  relations: Relation[];
  edges: Edge[];
  byId: Record<string, Person>;
}

const PALETTE = ["#a4432a", "#2d4a63", "#8a5a12", "#3d6b4f", "#6a3f6e", "#5b6470", "#9a6b3c", "#41656b", "#7d4b3a", "#4f5d2f"];

const GRAPHS: Record<string, RawGraph> = {
  "white-nights": whiteNights as RawGraph,
  "notes-from-underground": notesFromUnderground as RawGraph,
};

export function hasGraph(bookId: string): boolean {
  return bookId in GRAPHS;
}

const within = (at: number[], readTo: number) => at[0] <= readTo;

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** 고른 장(readTo)까지 나온 인물과 관계만 남긴다. 이름은 그 시점에 독자가 아는 이름으로 보여 준다. */
export function graphUntil(bookId: string, readTo: number): GraphView | null {
  const raw = GRAPHS[bookId];
  if (!raw) return null;
  const relations: Relation[] = raw.relations
    .filter((r) => within(r.at, readTo))
    .map((r) => ({ ...r, at: [r.at[0], r.at[1]] as Pos }));

  const edgeMap = new Map<string, Edge>();
  for (const r of relations) {
    const key = pairKey(r.source, r.target);
    const e = edgeMap.get(key) ?? { a: r.source, b: r.target, count: 0 };
    e.count += 1;
    edgeMap.set(key, e);
  }

  const people: Person[] = raw.characters
    .filter((c) => within(c.first, readTo))
    .map((c) => {
      const names = c.names.filter((n) => within(n.from, readTo));
      const mine = relations.filter((r) => r.source === c.id || r.target === c.id);
      const partnerMap = new Map<string, Partner>();
      for (const r of mine) {
        const other = r.source === c.id ? r.target : r.source;
        const p = partnerMap.get(other) ?? { id: other, count: 0, latest: "" };
        p.count += 1;
        p.latest = r.label;
        partnerMap.set(other, p);
      }
      return {
        id: c.id,
        name: (names[names.length - 1] ?? c.names[0]).label,
        nameEn: c.nameEn,
        first: [c.first[0], c.first[1]] as Pos,
        color: PALETTE[raw.characters.indexOf(c) % PALETTE.length],
        relationCount: mine.length,
        partners: [...partnerMap.values()].sort((a, b) => b.count - a.count),
      };
    })
    .sort((a, b) => b.relationCount - a.relationCount);

  const byId = Object.fromEntries(people.map((p) => [p.id, p]));
  const edges = [...edgeMap.values()].filter((e) => byId[e.a] && byId[e.b]);
  return { people, relations, edges, byId };
}

/** 관계도 배치: 관계가 가장 많은 인물을 가운데, 나머지를 타원 위에 둔다. */
export function layout(people: Person[], width: number, height: number): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  if (people.length === 0) return out;
  const cx = width / 2;
  const cy = height / 2;
  out[people[0].id] = { x: cx, y: cy };
  const rest = people.slice(1);
  const rx = width / 2 - (width < 500 ? 62 : 90);
  const ry = height / 2 - 60;
  rest.forEach((p, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / rest.length;
    out[p.id] = { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) };
  });
  return out;
}
