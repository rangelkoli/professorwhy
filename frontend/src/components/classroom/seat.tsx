import type { Classmate } from "@/lib/classroom";

import "./classroom.css";

const WOOD = "#b07a46";
const WOOD_TOP = "#c99a63";
const WOOD_DARK = "#96633a";
const INK = "#2b2320";
const MOUTH = "#7d4a3c";

// Arms are the same shirt as the body, so a touch of shading keeps them readable against it.
const ARM_SHADE = { filter: "brightness(0.85)" };

// One desk, one chair, one student, drawn front-on from the teacher's side of the room. The desk is
// split around the notebook and the hands so everything sits in the right depth order.
export function Seat({ student }: { student: Classmate }) {
  const { look, state } = student;
  const raised = state === "hand";
  const writing = state === "notes";
  const speaking = state === "speaking";

  // A hairline around each sleeve keeps the arm from disappearing into the same-coloured body.
  const arm = (d: string, width: number) => (
    <>
      <path d={d} fill="none" stroke={INK} strokeOpacity="0.13" strokeWidth={width + 2.5} strokeLinecap="round" />
      <path d={d} fill="none" stroke={look.shirt} strokeWidth={width} strokeLinecap="round" style={ARM_SHADE} />
    </>
  );

  return (
    <svg
      viewBox="0 0 260 300"
      className="h-auto w-full overflow-visible"
      role="img"
      aria-label={`${student.name}, ${student.seat.toLowerCase()}`}
    >
      <ellipse cx="130" cy="294" rx="116" ry="10" fill="#3b2a1a" opacity="0.16" />

      {/* chair */}
      <rect x="84" y="112" width="92" height="98" rx="18" fill="#a1713f" />
      <rect x="84" y="112" width="92" height="98" rx="18" fill="#000" opacity="0.06" />
      <rect x="90" y="120" width="80" height="10" rx="5" fill="#b5814c" opacity="0.7" />

      {/* body */}
      <g
        className="classroom-breathe"
        style={{ animationDelay: student.id === "theo" ? "-2.4s" : student.id === "priya" ? "-4.8s" : "-1.2s" }}
      >
        <path
          d="M80,212 C80,170 96,151 112,148 L148,148 C164,151 180,170 180,212 Z"
          fill={look.shirt}
        />
        <path d="M80,212 C80,170 96,151 112,148 L124,148 L124,212 Z" fill="#000" opacity="0.05" />
        <path d="M118,148 L130,164 L142,148 Z" fill={look.shirt} opacity="0.7" />
        <path d="M120,150 L130,162 L140,150" fill="none" stroke={look.skinShade} strokeWidth="3" />
        <rect x="121" y="132" width="18" height="20" rx="7" fill={look.skinShade} />
        <circle cx="99" cy="108" r="6.5" fill={look.skin} />
        <circle cx="161" cy="108" r="6.5" fill={look.skin} />
        <ellipse cx="130" cy="104" rx="32" ry="35" fill={look.skin} />

        {/* hair */}
        {look.style === "bun" && (
          <>
            <circle cx="130" cy="47" r="13" fill={look.hair} />
            <path
              d="M98,104 C95,72 110,56 130,56 C150,56 165,72 162,104 C159,84 148,78 130,78 C112,78 101,84 98,104 Z"
              fill={look.hair}
            />
          </>
        )}
        {look.style === "curls" && (
          <>
            <path
              d="M97,104 C94,74 110,58 130,58 C150,58 166,74 163,104 C158,86 148,80 130,80 C112,80 102,86 97,104 Z"
              fill={look.hair}
            />
            {[
              [110, 68, 15],
              [130, 59, 16],
              [150, 68, 15],
              [100, 88, 11],
              [160, 88, 11],
            ].map(([cx, cy, r]) => (
              <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={r} fill={look.hair} />
            ))}
          </>
        )}
        {look.style === "ponytail" && (
          <>
            <ellipse cx="168" cy="118" rx="11" ry="23" fill={look.hair} transform="rotate(16 168 118)" />
            <rect x="159" y="94" width="9" height="10" rx="4" fill="#e7c15c" />
            <path
              d="M98,104 C95,72 110,56 130,56 C150,56 165,72 162,104 C159,84 148,78 130,78 C112,78 101,84 98,104 Z"
              fill={look.hair}
            />
          </>
        )}

        {/* face */}
        <circle cx="109" cy="115" r="5" fill="#e08a6e" opacity="0.2" />
        <circle cx="151" cy="115" r="5" fill="#e08a6e" opacity="0.2" />
        <g className="classroom-eyes">
          <ellipse cx="117" cy="102" rx="3.4" ry="4.4" fill={INK} />
          <ellipse cx="143" cy="102" rx="3.4" ry="4.4" fill={INK} />
          <circle cx="118.2" cy="100.4" r="1.1" fill="#fff" opacity="0.9" />
          <circle cx="144.2" cy="100.4" r="1.1" fill="#fff" opacity="0.9" />
        </g>
        <path d="M112,92 Q117,89 122,92" fill="none" stroke={look.hair} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
        <path d="M138,92 Q143,89 148,92" fill="none" stroke={look.hair} strokeWidth="2" strokeLinecap="round" opacity="0.85" />
        <path d="M130,106 Q132,112 129,114" fill="none" stroke={look.skinShade} strokeWidth="2" strokeLinecap="round" />
        {raised || speaking ? (
          <ellipse cx="130" cy="123" rx="4.4" ry="5.2" fill={MOUTH} />
        ) : (
          <path
            d={writing ? "M122,123 Q130,125 138,123" : "M122,122 Q130,128 138,122"}
            fill="none"
            stroke={MOUTH}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        )}
      </g>

      {/* desktop and what sits on it */}
      <path d="M26,194 L234,194 L250,217 L10,217 Z" fill={WOOD_TOP} />
      <path d="M26,194 L234,194 L236,199 L24,199 Z" fill="#d9b184" opacity="0.55" />
      {writing && (
        <g>
          <path d="M164,196 L236,196 L242,212 L170,212 Z" fill="#fbf8f1" stroke="#ded3c0" strokeWidth="1" />
          {[201, 205, 209].map((y) => (
            <path key={y} d={`M178,${y} L232,${y - 1}`} stroke="#a9bdd2" strokeWidth="1.2" strokeLinecap="round" />
          ))}
        </g>
      )}
      {!writing && (
        <g transform="rotate(-3 124 204)">
          <rect x="104" y="202" width="32" height="5" rx="2.5" fill="#e9c46a" />
          <path d="M104,202 l-8,2.5 8,2.5 Z" fill="#e9d6b8" />
          <rect x="130" y="202" width="6" height="5" rx="2.5" fill="#c0553f" />
        </g>
      )}

      {/* arms */}
      {arm("M84,174 C72,190 68,204 74,209", 17)}
      <circle cx="77" cy="211" r="8.5" fill={look.skin} />

      {raised ? (
        <g className="classroom-arm-up">
          {arm("M176,172 C190,169 200,160 201,148", 17)}
          {arm("M201,148 C203,134 204,120 205,106", 14)}
          <rect x="198" y="98" width="14" height="7" rx="3" fill="#000" opacity="0.09" />
          <rect x="196" y="72" width="18" height="26" rx="9" fill={look.skin} />
          <path d="M197,82 q-7,-1 -6,6 q1,5 7,3" fill={look.skin} />
          <path d="M202,79 v12 M208,79 v12" stroke={look.skinShade} strokeWidth="1.2" opacity="0.35" strokeLinecap="round" />
        </g>
      ) : writing ? (
        <g className="classroom-writing">
          {arm("M174,174 C188,178 196,188 202,196", 17)}
          <g transform="rotate(-8 196 204)">
            <rect x="180" y="201.5" width="28" height="5" rx="2.5" fill="#f2b73c" />
            <path d="M180,201.5 l-9,2.5 9,2.5 Z" fill="#e9d6b8" />
            <rect x="202" y="201.5" width="6" height="5" rx="2.5" fill="#e05a47" />
          </g>
          <circle cx="207" cy="204" r="8" fill={look.skin} />
          <circle cx="200" cy="199" r="3.4" fill={look.skin} />
        </g>
      ) : (
        <>
          {arm("M176,174 C188,190 192,204 186,209", 17)}
          <circle cx="183" cy="211" r="8.5" fill={look.skin} />
        </>
      )}

      {/* desk front */}
      <path d="M10,217 L250,217 L250,289 Q250,297 242,297 L18,297 Q10,297 10,289 Z" fill={WOOD} />
      <rect x="10" y="217" width="240" height="7" fill={WOOD_DARK} />
      <path d="M18,238 C80,241 180,241 242,238" fill="none" stroke="#000" strokeWidth="1" opacity="0.06" />
      <path d="M18,276 C90,279 170,279 242,276" fill="none" stroke="#000" strokeWidth="1" opacity="0.05" />
      <g className="max-sm:hidden">
      <rect x="76" y="241" width="108" height="30" rx="6" fill="#fffdf6" stroke={look.shirt} strokeOpacity="0.55" />
      <rect x="76" y="240" width="108" height="30" rx="6" fill="#fffdf6" stroke="#e7dcc9" />
      <circle cx="93" cy="255" r="3" fill={look.shirt} />
      <text
        x="136"
        y="259"
        textAnchor="middle"
        fontSize="11"
        fontWeight="600"
        letterSpacing="0.04em"
        fill="#4a3f35"
        fontFamily="var(--font-sans)"
      >
        {student.name}
      </text>
      </g>

      {(raised || speaking) && (
        <g className="classroom-bubble">
          <path d="M158,52 L164,68 L174,54 Z" fill="#fffdf8" stroke="#e2d8c6" strokeWidth="1.5" />
          <rect x="146" y="24" width="46" height="36" rx="13" fill="#fffdf8" stroke="#e2d8c6" strokeWidth="1.5" />
          <text
            x="169"
            y="50"
            textAnchor="middle"
            fontSize="19"
            fontWeight="600"
            fill="#8a6a48"
            fontFamily="var(--font-marker)"
          >
            {raised ? "?" : "…"}
          </text>
        </g>
      )}
    </svg>
  );
}
