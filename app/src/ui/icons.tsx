// Small diagrams for the joint pickers (40 × 28 viewBox). "a" and "b" are the two parts being joined.

export const JointIcons = {
  // Side panel (a) seen edge-on, wall (b) with a narrower tab passing through it.
  tbolt: (
    <>
      <rect className="ic-a" x="4" y="2" width="7" height="24" />
      <rect className="ic-b" x="11" y="10" width="25" height="8" />
      <rect className="ic-b" x="4" y="12" width="7" height="4" />
      <line className="ic-line" x1="8" y1="14" x2="26" y2="14" />
      <rect className="ic-dot" x="20" y="11" width="2.4" height="6" />
    </>
  ),
  glue: (
    <>
      <rect className="ic-a" x="4" y="2" width="7" height="24" />
      <rect className="ic-b" x="11" y="10" width="25" height="8" />
      <rect className="ic-b" x="4" y="12" width="7" height="4" />
      <path className="ic-dot" d="M22 1.5c2 3 3 4 3 5.5a3 3 0 0 1-6 0c0-1.5 1-2.5 3-5.5z" />
    </>
  ),
  // Wall runs right through to the outside face: flush.
  finger: (
    <>
      <rect className="ic-a" x="4" y="2" width="7" height="8" />
      <rect className="ic-a" x="4" y="18" width="7" height="8" />
      <rect className="ic-b" x="4" y="10" width="32" height="8" />
    </>
  ),
  butt: (
    <>
      <rect className="ic-a" x="6" y="3" width="6" height="18" />
      <rect className="ic-b" x="6" y="21" width="30" height="5" />
    </>
  ),
  cornerFinger: (
    <>
      <path className="ic-a" d="M6 3h6v18H9v5H6z" />
      <path className="ic-b" d="M9 21h27v5H9z" />
    </>
  ),
  hinge: (
    <>
      <path className="ic-a" d="M6 3h6v9a8 8 0 0 0 8 8h16v6H20A14 14 0 0 1 6 12z" />
      <path className="ic-line" d="M7.6 17.4l3.4-1.6M10.2 21.2l2.8-2.6M14 24.2l1.8-3.2" />
    </>
  ),
  flange: (
    <>
      <rect className="ic-a" x="3" y="6" width="16" height="6" />
      <rect className="ic-b" x="21" y="6" width="16" height="6" />
      <rect className="ic-a" x="12" y="12" width="7" height="10" />
      <rect className="ic-b" x="21" y="12" width="7" height="10" />
      <line className="ic-line" x1="9" y1="17" x2="31" y2="17" />
    </>
  ),
  tongue: (
    <>
      <path className="ic-a" d="M3 8h16v4h5v4h-5v4H3z" />
      <path className="ic-b" d="M21 8h16v12H21v-4h3v-4h-3z" />
    </>
  ),
  // A flange lug pair seen from the side: a screw from the right-hand lug into a brass insert in the left.
  inserts: (
    <>
      <rect className="ic-a" x="3" y="6" width="16" height="6" />
      <rect className="ic-b" x="21" y="6" width="16" height="6" />
      <rect className="ic-a" x="12" y="12" width="7" height="10" />
      <rect className="ic-b" x="21" y="12" width="7" height="10" />
      <rect className="ic-line" x="14" y="15" width="5" height="4" />
      <line className="ic-line" x1="15" y1="17" x2="31" y2="17" />
    </>
  ),
  // Two wall sections meeting with interlocking fingers, seen face-on.
  printFinger: (
    <>
      <path className="ic-a" d="M3 8h17v4h-4v4h4v4H3z" />
      <path className="ic-b" d="M37 8H20v4h-4v4h4v4h17z" />
    </>
  ),
  // Two wall sections butted together on pins.
  pins: (
    <>
      <rect className="ic-a" x="3" y="8" width="16" height="12" />
      <rect className="ic-b" x="21" y="8" width="16" height="12" />
      <line className="ic-line" x1="13" y1="12" x2="27" y2="12" />
      <line className="ic-line" x1="13" y1="16" x2="27" y2="16" />
    </>
  ),
  square: <path className="ic-a" d="M6 3h6v17h24v6H6z" />,
  rounded: <path className="ic-a" d="M6 3h6v9a8 8 0 0 0 8 8h16v6H20A14 14 0 0 1 6 12z" />,
};
