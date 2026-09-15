import './mouse-preview.css';

/** A quiet illustration for the connection screen, never a connected device. */
export function MousePreview() {
  return <div className="mouse-preview" aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/images/mouse/ceramic.webp" alt="" width={559} height={419} draggable={false}/>
  </div>;
}
