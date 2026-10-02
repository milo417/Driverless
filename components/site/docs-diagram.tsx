type DiagramKind = 'how-it-works' | 'setting-write' | 'hosting' | 'contribution-flow' | 'support';

export function DocsDiagram({
  kind,
  language,
  alt,
  caption
}: {
  kind: DiagramKind;
  language: string;
  alt: string;
  caption: string;
}) {
  const path = `/diagrams/${kind}-${language}`;
  return (
    <figure className="docs-flow-diagram">
      <picture>
        <source media="(max-width:980px)" srcSet={`${path}-mobile.svg`} />
        <img src={`${path}-desktop.svg`} alt={alt} loading="lazy" />
      </picture>
      <figcaption>{caption}</figcaption>
    </figure>
  );
}
