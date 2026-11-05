// Interface icons (16 × 16, drawn with currentColor).
const PATHS = {
  undo: <path d="M5.5 3.5 2.5 6.5l3 3M2.5 6.5h7a4 4 0 0 1 0 8H7" />,
  redo: <path d="M10.5 3.5l3 3-3 3M13.5 6.5h-7a4 4 0 0 0 0 8H9" />,
  auto: <><circle cx="8" cy="8" r="5.5" /><path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" stroke="none" /></>,
  light: <><circle cx="8" cy="8" r="2.75" /><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" /></>,
  dark: <path d="M13 9.6A5.5 5.5 0 1 1 6.4 3a4.5 4.5 0 0 0 6.6 6.6z" />,
  chevron: <path d="M4.5 6.5 8 10l3.5-3.5" />,
  collapse: <path d="M3 5.5h3.5V2M13 5.5H9.5V2M3 10.5h3.5V14M13 10.5H9.5V14" />,
  expand: <path d="M2.5 6V2.5H6M13.5 6V2.5H10M2.5 10v3.5H6M13.5 10v3.5H10" />,
  layers: <path d="M8 2.5 14 5.5 8 8.5 2 5.5zM2 8.5l6 3 6-3M2 11l6 3 6-3" />,
  image: <><rect x="2.5" y="3" width="11" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="M2.8 11.5 6.5 8.5l2.3 2 2-1.6 2.7 2.3" /></>,
  fix: <path d="M10.2 2.6a3.2 3.2 0 0 0-3.9 4.1L2.6 10.4a1.4 1.4 0 0 0 2 2l3.7-3.7a3.2 3.2 0 0 0 4.1-3.9l-1.9 1.9-1.8-.4-.4-1.8z" />,
};

export function UiIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="ui-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>
  );
}

/** The app mark: a stepped case seen from the side, on a tile with two panel-screw holes. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 24 24" width="24" height="24" aria-hidden>
      <rect className="logo-tile" width="24" height="24" rx="4" />
      <path className="logo-case" d="M5 18.5h14V7.5l-3.6 1.3v3.4l-4.4 1.3v-2.6L5 13z" />
      <circle className="logo-hole" cx="5" cy="4" r="1.1" />
      <circle className="logo-hole" cx="19" cy="4" r="1.1" />
    </svg>
  );
}
