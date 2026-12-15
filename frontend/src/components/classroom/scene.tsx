import type { Classmate } from "@/lib/classroom";

import { Seat } from "./seat";

// The room is drawn in layers that sit on top of each other: wall, wall furniture, floor, back row,
// front row. Everything is positioned in percentages, so the room keeps its proportions from a
// laptop up to a wide monitor without a fixed design canvas.

function wrap(text: string, width: number) {
  const clean = text.trim();
  if (clean.length <= width) return [clean];
  const cut = clean.lastIndexOf(" ", width);
  const head = clean.slice(0, cut === -1 ? width : cut);
  const rest = clean.slice(head.length).trim();
  return [head, rest.length > width ? `${rest.slice(0, width - 1)}…` : rest];
}

function Window({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 280" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#bcdcea" />
          <stop offset="70%" stopColor="#e7f3f7" />
          <stop offset="100%" stopColor="#f6f1e2" />
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="308" height="248" rx="8" fill="#f7f2e7" />
      <rect x="18" y="18" width="284" height="224" rx="4" fill="url(#sky)" />
      <ellipse cx="88" cy="76" rx="40" ry="15" fill="#fff" opacity="0.85" />
      <ellipse cx="116" cy="66" rx="30" ry="13" fill="#fff" opacity="0.85" />
      <ellipse cx="228" cy="122" rx="34" ry="12" fill="#fff" opacity="0.7" />
      <path d="M18,182 C60,168 96,176 130,170 C170,163 210,174 250,166 L302,166 L302,242 L18,242 Z" fill="#cfe0c2" opacity="0.75" />
      <path d="M18,206 C70,196 120,204 168,197 C214,190 258,198 302,192 L302,242 L18,242 Z" fill="#b9d0aa" opacity="0.7" />
      <rect x="18" y="128" width="284" height="9" fill="#f7f2e7" />
      <rect x="152" y="18" width="10" height="224" fill="#f7f2e7" />
      <rect x="6" y="6" width="308" height="248" rx="8" fill="none" stroke="#c59a68" strokeWidth="10" />
      <rect x="0" y="252" width="320" height="18" rx="5" fill="#c59a68" />
      <rect x="0" y="252" width="320" height="6" rx="3" fill="#d9b184" opacity="0.7" />
      {/* plant on the sill */}
      <g transform="translate(236 196)">
        <path d="M0,0 C-10,-26 -2,-44 8,-52 C10,-30 8,-12 4,0 Z" fill="#5f8f63" />
        <path d="M4,0 C18,-22 32,-26 42,-24 C34,-6 20,2 8,4 Z" fill="#74a477" />
        <path d="M2,2 C-16,-8 -24,-22 -24,-32 C-10,-28 0,-16 4,-2 Z" fill="#4f7d55" />
        <path d="M-12,0 L20,0 L16,26 L-8,26 Z" fill="#c4734a" />
        <rect x="-14" y="-2" width="36" height="7" rx="3" fill="#d4855a" />
      </g>
    </svg>
  );
}

function Clock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <circle cx="50" cy="52" r="42" fill="#3c332c" opacity="0.08" />
      <circle cx="50" cy="50" r="40" fill="#fffdf7" stroke="#8d7256" strokeWidth="5" />
      {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((angle) => (
        <rect
          key={angle}
          x="49"
          y="14"
          width="2"
          height={angle % 90 === 0 ? 7 : 4}
          fill="#8d7256"
          transform={`rotate(${angle} 50 50)`}
        />
      ))}
      <rect x="49" y="26" width="3.4" height="26" rx="1.7" fill="#3c332c" transform="rotate(-52 50 50)" />
      <rect x="48.6" y="30" width="2.6" height="21" rx="1.3" fill="#3c332c" transform="rotate(28 50 50)" />
      <circle cx="50" cy="50" r="3.4" fill="#c0553f" />
    </svg>
  );
}

function Poster({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 200 240" className={className} aria-hidden="true">
      <rect x="6" y="8" width="188" height="226" rx="3" fill="#3b2a1a" opacity="0.1" />
      <rect x="2" y="2" width="188" height="226" rx="3" fill="#fdf9ee" stroke="#d8c8ab" strokeWidth="3" />
      <circle cx="96" cy="62" r="26" fill="#f2d06b" />
      {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
        <rect
          key={angle}
          x="95"
          y="22"
          width="2.4"
          height="9"
          rx="1.2"
          fill="#e0a43a"
          transform={`rotate(${angle} 96 62)`}
        />
      ))}
      <path d="M96,214 L96,132" stroke="#5f8f63" strokeWidth="5" strokeLinecap="round" />
      <path d="M96,170 C74,166 62,152 60,134 C80,136 92,148 96,164 Z" fill="#74a477" />
      <path d="M96,156 C118,152 130,138 132,120 C112,122 100,134 96,150 Z" fill="#5f8f63" />
      <rect x="24" y="210" width="144" height="7" rx="3.5" fill="#c99a63" />
      <circle cx="96" cy="16" r="4" fill="#c0553f" />
    </svg>
  );
}

function Notice({ title, className }: { title: string; className?: string }) {
  const lines = wrap(title, 16);
  return (
    <svg viewBox="0 0 300 190" className={className} aria-hidden="true">
      <rect x="4" y="4" width="292" height="182" rx="8" fill="#c59a6b" />
      <rect x="12" y="12" width="276" height="166" rx="5" fill="#dcbb90" />
      {/* today card */}
      <g transform="rotate(-2 90 90)">
        <rect x="28" y="26" width="128" height="104" rx="4" fill="#fffdf3" />
        <rect x="28" y="26" width="128" height="16" rx="4" fill="#f2d06b" />
        <text x="40" y="60" fontSize="10" letterSpacing="0.16em" fill="#8a6a48" fontFamily="var(--font-sans)">
          TODAY
        </text>
        {lines.map((line, index) => (
          <text
            key={line + index}
            x="40"
            y={80 + index * 20}
            fontSize="15"
            fill="#3b332b"
            fontFamily="var(--font-marker)"
          >
            {line}
          </text>
        ))}
        <circle cx="92" cy="30" r="4.5" fill="#c0553f" />
      </g>
      {/* two pinned cards */}
      <g transform="rotate(3 220 80)">
        <rect x="168" y="28" width="112" height="66" rx="4" fill="#eef4ea" />
        <text x="182" y="54" fontSize="10" letterSpacing="0.14em" fill="#6d7a68" fontFamily="var(--font-sans)">
          ASK
        </text>
        <text x="182" y="74" fontSize="14" fill="#3b332b" fontFamily="var(--font-marker)">
          ask away
        </text>
        <circle cx="224" cy="32" r="4" fill="#5c7fae" />
      </g>
      <g transform="rotate(-3 210 146)">
        <rect x="160" y="112" width="112" height="52" rx="4" fill="#fdf3e6" />
        <path d="M172,132 L206,132 M172,146 L232,146" stroke="#d9b48c" strokeWidth="4" strokeLinecap="round" />
        <circle cx="216" cy="116" r="4" fill="#c0553f" />
      </g>
    </svg>
  );
}

function Shelf({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 150" className={className} aria-hidden="true">
      <rect x="10" y="54" width="200" height="10" rx="3" fill="#a1713f" />
      <rect x="10" y="54" width="200" height="3" rx="1.5" fill="#c99a63" />
      <rect x="10" y="112" width="200" height="10" rx="3" fill="#a1713f" />
      <rect x="10" y="112" width="200" height="3" rx="1.5" fill="#c99a63" />
      <path d="M28,64 L28,86 L48,64 Z" fill="#8d5f34" opacity="0.8" />
      <path d="M192,64 L192,86 L172,64 Z" fill="#8d5f34" opacity="0.8" />
      <path d="M28,122 L28,144 L48,122 Z" fill="#8d5f34" opacity="0.8" />
      <path d="M192,122 L192,144 L172,122 Z" fill="#8d5f34" opacity="0.8" />
      {/* books standing on the top board */}
      <rect x="22" y="22" width="12" height="32" rx="2" fill="#c0553f" />
      <rect x="36" y="28" width="10" height="26" rx="2" fill="#5c7fae" />
      <rect x="48" y="17" width="14" height="37" rx="2" fill="#e0a43a" />
      <rect x="64" y="25" width="11" height="29" rx="2" fill="#5f8f63" />
      <rect x="77" y="30" width="9" height="24" rx="2" fill="#8a6a9c" />
      {/* plant on the top board */}
      <g transform="translate(158 54)">
        <path d="M0,0 C-9,-20 -3,-36 5,-43 C8,-25 6,-9 3,0 Z" fill="#5f8f63" />
        <path d="M3,0 C15,-18 28,-22 37,-20 C30,-5 18,2 6,4 Z" fill="#74a477" />
        <path d="M-9,0 L17,0 L13,22 L-5,22 Z" fill="#c4734a" />
      </g>
      {/* flat books on the lower board */}
      <rect x="24" y="102" width="54" height="7" rx="2" fill="#5c7fae" />
      <rect x="27" y="95" width="48" height="7" rx="2" fill="#c0553f" />
      <rect x="30" y="88" width="42" height="7" rx="2" fill="#e9dcc4" />
      <rect x="104" y="98" width="46" height="8" rx="2" fill="#8a6a9c" />
      <circle cx="176" cy="100" r="11" fill="#dfe9f2" stroke="#5c7fae" strokeWidth="2" />
      <path d="M176,89 L176,111 M165,100 L187,100" stroke="#5c7fae" strokeWidth="1.5" opacity="0.7" />
    </svg>
  );
}

function Bench({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 150" className={className} aria-hidden="true">
      <ellipse cx="150" cy="144" rx="138" ry="6" fill="#3b2a1a" opacity="0.14" />
      <rect x="30" y="24" width="9" height="88" rx="4" fill="#a1713f" />
      <rect x="261" y="24" width="9" height="88" rx="4" fill="#a1713f" />
      <rect x="26" y="26" width="248" height="11" rx="5" fill="#b07a46" />
      <rect x="26" y="46" width="248" height="11" rx="5" fill="#b07a46" />
      <rect x="26" y="26" width="248" height="3" rx="1.5" fill="#c99a63" opacity="0.7" />
      <rect x="16" y="96" width="268" height="13" rx="5" fill="#c99a63" />
      <rect x="16" y="109" width="268" height="6" rx="3" fill="#96633a" />
      <rect x="34" y="115" width="11" height="26" rx="4" fill="#96633a" />
      <rect x="255" y="115" width="11" height="26" rx="4" fill="#96633a" />
      <g transform="rotate(-7 96 78)">
        <rect x="66" y="56" width="54" height="40" rx="11" fill="#5c7fae" />
        <rect x="66" y="56" width="54" height="12" rx="6" fill="#4d6c96" />
        <path d="M80,56 q14,-16 26,0" fill="none" stroke="#4d6c96" strokeWidth="5" strokeLinecap="round" />
      </g>
      <rect x="192" y="86" width="46" height="8" rx="2" fill="#c0553f" />
      <rect x="196" y="78" width="38" height="8" rx="2" fill="#e0a43a" />
    </svg>
  );
}

function Floor({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 1000 300" preserveAspectRatio="none" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d8bd97" />
          <stop offset="55%" stopColor="#cfae85" />
          <stop offset="100%" stopColor="#bf9769" />
        </linearGradient>
      </defs>
      <rect width="1000" height="300" fill="url(#floor)" />
      {[0, 90, 180, 270, 360, 450, 540, 630, 720, 810, 900].map((x) => (
        <path
          key={x}
          d={`M${500 + (x - 500) * 0.34},0 L${x - 90},300`}
          stroke="#a8814f"
          strokeWidth="1.5"
          opacity="0.28"
        />
      ))}
      <path d="M0,0 L1000,0" stroke="#9c7645" strokeWidth="4" opacity="0.35" />
      <path d="M120,0 L-40,300 L150,300 L260,0 Z" fill="#fff6d8" opacity="0.22" />
      <path d="M250,0 L150,300 L300,300 L360,0 Z" fill="#fff6d8" opacity="0.14" />
    </svg>
  );
}

export function Scene({ students, title }: { students: Classmate[]; title: string }) {
  const byId = (id: string) => students.find((student) => student.id === id);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden bg-[#efe4d4] select-none"
    >
      <div className="absolute inset-0 bg-[linear-gradient(180deg,#f4ecdf_0%,#f0e5d4_55%,#ecdfcb_100%)]" />
      <div className="absolute inset-x-0 top-[60%] h-[6px] bg-[#dccbb2]" />
      <div className="absolute inset-x-0 top-[calc(60%+6px)] h-[18px] bg-[#e4d3ba]" />
      <div className="absolute inset-x-0 top-[calc(60%+24px)] h-px bg-[#cdb896]" />

      <Window className="absolute top-[6%] left-[3.5%] w-[27%] max-w-[360px] min-w-[150px] max-sm:top-[7%] max-sm:left-[4%] max-sm:w-[52%]" />
      <Clock className="absolute top-[6%] left-[34%] w-[clamp(48px,6.2vw,88px)] max-sm:hidden" />
      <Poster className="absolute top-[12%] left-[43%] w-[clamp(70px,9vw,130px)] max-sm:hidden" />
      <Notice
        title={title}
        className="absolute top-[7%] right-[4%] w-[26%] max-w-[330px] min-w-[150px] max-sm:hidden"
      />
      <Shelf className="absolute top-[34%] right-[3.5%] w-[15%] max-w-[200px] min-w-[100px] max-sm:hidden" />
      <Bench className="absolute bottom-[37.5%] left-[1%] w-[20%] max-w-[280px] min-w-[120px] max-sm:hidden" />

      <Floor className="absolute inset-x-0 bottom-0 h-[40%]" />

      {byId("priya") && (
        <div className="absolute bottom-[30%] left-[43%] w-[clamp(140px,18vw,250px)] opacity-95 max-sm:bottom-[32%] max-sm:left-[62%] max-sm:w-[32%]">
          <Seat student={byId("priya")!} />
        </div>
      )}
      {byId("maya") && (
        <div className="absolute bottom-[1%] left-[0.5%] w-[clamp(160px,21vw,285px)] max-sm:left-0 max-sm:w-[35%]">
          <Seat student={byId("maya")!} />
        </div>
      )}
      {byId("theo") && (
        <div className="absolute bottom-[4%] left-[26%] w-[clamp(160px,21vw,285px)] max-sm:bottom-[5%] max-sm:left-[31%] max-sm:w-[35%]">
          <Seat student={byId("theo")!} />
        </div>
      )}
    </div>
  );
}
