import type { Chapter } from "../types";

interface Props {
  chapters: Chapter[];
  selected: number[];
  onChange: (ids: number[]) => void;
  characterName: string;
}

export default function ChapterPanel({ chapters, selected, onChange, characterName }: Props) {
  const allSelected = chapters.length > 0 && selected.length === chapters.length;

  function toggle(id: number) {
    onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  }

  return (
    <section className="panel chapter-panel">
      <div className="panel-head">
        <h2 className="panel-title">읽은 범위</h2>
        <button
          type="button"
          className="btn-link"
          disabled={chapters.length === 0}
          onClick={() => onChange(allSelected ? [] : chapters.map((c) => c.id))}
        >
          {allSelected ? "모두 해제" : "모두 선택"}
        </button>
      </div>
      <ul className="chapter-list">
        {chapters.map((c) => (
          <li key={c.id}>
            <label className="chapter-item">
              <input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} />
              <span className="chapter-title">{c.title}</span>
              <span className="chapter-meta">
                {c.titleEn} · {c.paragraphs}문단
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="panel-note">
        {selected.length === 0
          ? `읽은 장을 고르면 ${characterName}은(는) 그 범위만 기억합니다.`
          : `${selected.length}개 장 선택됨 · 범위를 바꾸면 새 대화가 시작됩니다.`}
      </p>
    </section>
  );
}
