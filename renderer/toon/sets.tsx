import React from "react";
import { useCurrentFrame } from "remotion";
import { FLOOR_Y, pal, SetName } from "./kit";

const SLAB_TOP = FLOOR_Y - 10;
const SLAB_BOT = FLOOR_Y + 24;
const BAND_TOP = FLOOR_Y + 52;
const BAND_BOT = 1548;

type StarSpec = { x: number; y: number; r: number; c: string; phase: number };

const makeStars = (count: number, seed: number, yMin: number, yMax: number, xMin = 24, xMax = 1056): StarSpec[] =>
  Array.from({ length: count }, (_, i) => {
    const x = xMin + ((i * 197 + seed * 61) % (xMax - xMin));
    const y = yMin + ((i * i * 37 + i * 113 + seed * 19) % (yMax - yMin));
    const r = 2 + ((i * 7 + seed) % 4);
    const c = i % 5 === 0 ? pal.gold : i % 3 === 0 ? pal.ice : pal.cream;
    return { x, y, r, c, phase: i * 1.37 + seed };
  });

const TwinkleStars: React.FC<{ stars: StarSpec[]; frame: number; base?: number; amp?: number }> = ({
  stars,
  frame,
  base = 0.35,
  amp = 0.55,
}) => (
  <g>
    {stars.map((s, i) => (
      <circle
        key={i}
        cx={s.x}
        cy={s.y}
        r={s.r}
        fill={s.c}
        opacity={base + amp * (0.5 + 0.5 * Math.sin(frame * 0.09 + s.phase))}
      />
    ))}
  </g>
);

const Kitchen: React.FC = () => (
  <g>
    <rect width={1080} height={1920} fill={pal.night} />
    {/* pendant light cone */}
    <polygon points="580,286 686,286 850,1392 410,1392" fill={pal.navy} opacity={0.62} />
    <rect x={629} y={0} width={6} height={226} fill={pal.navy} />
    <path d="M588 286 L607 228 L657 228 L676 286 Z" fill={pal.violet} />
    <ellipse cx={632} cy={286} rx={43} ry={9} fill={pal.gold} />
    {/* night window */}
    <rect x={106} y={206} width={326} height={336} rx={22} fill={pal.navy} />
    {[
      [128, 228],
      [272, 228],
      [128, 388],
      [272, 388],
    ].map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width={132} height={138} rx={8} fill={pal.night} />
    ))}
    <circle cx={352} cy={294} r={34} fill={pal.gold} />
    <circle cx={367} cy={282} r={30} fill={pal.night} />
    {[
      [166, 266, 4],
      [224, 298, 3],
      [316, 348, 3],
      [188, 438, 3],
      [368, 448, 4],
      [238, 486, 3],
      [150, 360, 2],
    ].map(([x, y, r], i) => (
      <circle key={i} cx={x} cy={y} r={r} fill={pal.cream} />
    ))}
    <rect x={92} y={536} width={354} height={22} rx={8} fill={pal.navy} />
    {/* plant on sill */}
    <path d="M168 536 L172 502 L208 502 L212 536 Z" fill={pal.orange} />
    <path d="M190 502 C170 472 160 452 166 432 C186 448 194 472 190 502 Z" fill={pal.teal} />
    <path d="M190 502 C205 468 222 454 236 450 C232 476 214 494 190 502 Z" fill={pal.teal} />
    {/* shelf */}
    <rect x={742} y={302} width={258} height={16} rx={6} fill={pal.navy} />
    <path d="M768 318 L798 318 L768 346 Z" fill={pal.navy} />
    <path d="M974 318 L944 318 L974 346 Z" fill={pal.navy} />
    <rect x={768} y={238} width={46} height={64} rx={10} fill={pal.teal} />
    <rect x={772} y={228} width={38} height={14} rx={4} fill={pal.ice} />
    <rect x={830} y={228} width={22} height={74} rx={4} fill={pal.orange} />
    <rect x={856} y={242} width={22} height={60} rx={4} fill={pal.gold} />
    <rect x={882} y={234} width={20} height={68} rx={4} fill={pal.violet} />
    <rect x={940} y={238} width={14} height={30} fill={pal.ice} />
    <circle cx={947} cy={280} r={23} fill={pal.ice} />
    <rect x={926} y={278} width={42} height={18} fill={pal.teal} />
    {/* counter */}
    <rect x={0} y={SLAB_TOP} width={1080} height={SLAB_BOT - SLAB_TOP} fill={pal.navy} />
    <ellipse cx={632} cy={FLOOR_Y - 2} rx={250} ry={12} fill={pal.ice} opacity={0.12} />
    <rect x={0} y={SLAB_BOT} width={1080} height={8} fill={pal.ice} opacity={0.45} />
    {[70, 390, 710].map((x, i) => (
      <g key={x}>
        <rect x={x} y={BAND_TOP} width={300} height={BAND_BOT - BAND_TOP} rx={14} fill={pal.navy} opacity={0.6} />
        <rect x={[216, 536, 856][i]} y={BAND_TOP + 34} width={8} height={28} rx={4} fill={pal.gold} />
      </g>
    ))}
  </g>
);

const Lab: React.FC = () => (
  <g>
    <rect width={1080} height={1920} fill={pal.night} />
    {/* overhead lab light cone */}
    <polygon points="486,184 594,184 700,1392 380,1392" fill={pal.navy} opacity={0.45} />
    <rect x={536} y={0} width={8} height={146} fill={pal.navy} />
    <rect x={470} y={146} width={140} height={26} rx={10} fill={pal.navy} />
    <rect x={488} y={172} width={104} height={10} rx={5} fill={pal.ice} />
    <ellipse cx={540} cy={188} rx={140} ry={14} fill={pal.ice} opacity={0.07} />
    {/* left shelf with glassware */}
    <rect x={70} y={340} width={330} height={16} rx={6} fill={pal.navy} />
    <path d="M100 356 L128 356 L100 384 Z" fill={pal.navy} />
    <path d="M370 356 L342 356 L370 384 Z" fill={pal.navy} />
    {/* erlenmeyer flask */}
    <rect x={108} y={258} width={32} height={8} rx={3} fill={pal.ice} />
    <rect x={112} y={262} width={24} height={44} fill={pal.ice} opacity={0.9} />
    <path d="M112 306 L136 306 L164 340 L84 340 Z" fill={pal.ice} opacity={0.9} />
    <path d="M106 324 L142 324 L164 340 L84 340 Z" fill={pal.teal} />
    {/* round flask */}
    <rect x={196} y={256} width={18} height={40} fill={pal.ice} opacity={0.9} />
    <circle cx={205} cy={316} r={26} fill={pal.violet} />
    <circle cx={195} cy={306} r={6} fill={pal.ice} opacity={0.8} />
    {/* beaker */}
    <rect x={258} y={278} width={62} height={10} rx={4} fill={pal.ice} />
    <rect x={262} y={282} width={54} height={58} rx={6} fill={pal.ice} opacity={0.9} />
    <rect x={266} y={302} width={46} height={34} rx={4} fill={pal.gold} />
    {/* test tube rack */}
    <rect x={334} y={326} width={62} height={14} rx={4} fill={pal.violetDeep} />
    {[
      [342, pal.teal],
      [358, pal.orange],
      [374, pal.violet],
    ].map(([x, c]) => (
      <g key={x as number}>
        <rect x={x as number} y={278} width={10} height={52} rx={5} fill={pal.ice} opacity={0.85} />
        <rect x={x as number} y={302} width={10} height={24} rx={5} fill={c as string} />
      </g>
    ))}
    {/* right cabinet unit */}
    <rect x={770} y={200} width={250} height={400} rx={22} fill={pal.navy} />
    {[214, 340, 466].map((y, i) => (
      <rect key={y} x={784} y={y} width={222} height={i === 2 ? 118 : 110} rx={10} fill={pal.night} opacity={0.55} />
    ))}
    {/* microscope */}
    <rect x={812} y={314} width={92} height={10} rx={5} fill={pal.ice} />
    <path d="M892 316 C914 284 908 244 888 226 L876 240 C890 256 890 286 876 316 Z" fill={pal.teal} />
    <rect x={844} y={218} width={16} height={20} rx={6} fill={pal.gold} />
    <rect x={836} y={236} width={32} height={52} rx={8} fill={pal.violet} />
    <rect x={846} y={288} width={12} height={10} rx={4} fill={pal.ice} />
    <rect x={804} y={300} width={68} height={8} rx={4} fill={pal.ice} opacity={0.8} />
    <rect x={952} y={264} width={12} height={28} fill={pal.ice} opacity={0.85} />
    <circle cx={958} cy={300} r={20} fill={pal.violetDeep} />
    {/* middle shelf binders */}
    <rect x={796} y={372} width={44} height={78} rx={8} fill={pal.violet} />
    <rect x={846} y={388} width={40} height={62} rx={8} fill={pal.teal} />
    <rect x={892} y={378} width={38} height={72} rx={8} fill={pal.orange} />
    <rect x={936} y={404} width={30} height={46} rx={6} fill={pal.gold} />
    {/* bottom shelf plant + books */}
    <rect x={800} y={552} width={48} height={32} rx={8} fill={pal.ice} opacity={0.85} />
    <path d="M824 552 C806 520 800 496 806 476 C822 494 828 520 824 552 Z" fill={pal.teal} />
    <path d="M824 552 C838 522 854 508 870 504 C864 530 846 546 824 552 Z" fill={pal.teal} />
    <rect x={900} y={570} width={96} height={14} rx={4} fill={pal.gold} />
    <rect x={908} y={556} width={80} height={14} rx={4} fill={pal.violet} />
    <rect x={918} y={542} width={60} height={14} rx={4} fill={pal.teal} />
    {/* bench */}
    <rect x={0} y={SLAB_TOP} width={1080} height={SLAB_BOT - SLAB_TOP} fill={pal.navy} />
    <ellipse cx={540} cy={FLOOR_Y - 2} rx={260} ry={12} fill={pal.ice} opacity={0.1} />
    <rect x={0} y={SLAB_BOT} width={1080} height={8} fill={pal.ice} opacity={0.45} />
    {[70, 390, 710].map((x, i) => (
      <g key={x}>
        <rect x={x} y={BAND_TOP} width={300} height={BAND_BOT - BAND_TOP} rx={14} fill={pal.navy} opacity={0.6} />
        <rect x={[216, 536, 856][i]} y={BAND_TOP + 34} width={8} height={28} rx={4} fill={pal.teal} />
      </g>
    ))}
  </g>
);

const Street: React.FC = () => (
  <g>
    <rect width={1080} height={1920} fill={pal.night} />
    {/* sky */}
    {[
      [120, 150, 3],
      [300, 210, 2],
      [470, 140, 3],
      [620, 250, 2],
      [700, 160, 3],
      [960, 120, 2],
      [180, 330, 2],
      [540, 350, 2],
      [1000, 330, 3],
      [400, 420, 2],
      [260, 400, 2],
      [700, 390, 2],
    ].map(([x, y, r], i) => (
      <circle key={i} cx={x} cy={y} r={r} fill={pal.cream} opacity={0.8} />
    ))}
    <circle cx={862} cy={238} r={56} fill={pal.gold} />
    <circle cx={884} cy={226} r={50} fill={pal.night} />
    {/* far skyline: darkest, calm layer behind stage */}
    {[
      [0, 140, 520],
      [120, 110, 560],
      [220, 160, 470],
      [360, 130, 540],
      [470, 150, 500],
      [600, 130, 430],
      [710, 150, 510],
      [840, 130, 470],
      [950, 140, 540],
    ].map(([x, w, top]) => (
      <rect key={x} x={x} y={top} width={w} height={1400 - top} fill={pal.navy} opacity={0.24} />
    ))}
    {/* far rooftop silhouettes */}
    <rect x={655} y={378} width={4} height={52} fill={pal.navy} opacity={0.3} />
    <rect x={645} y={394} width={24} height={4} rx={2} fill={pal.navy} opacity={0.3} />
    <rect x={750} y={432} width={54} height={44} rx={6} fill={pal.navy} opacity={0.3} />
    <polygon points="744,434 777,408 810,434" fill={pal.navy} opacity={0.3} />
    <rect x={758} y={474} width={5} height={36} fill={pal.navy} opacity={0.3} />
    <rect x={791} y={474} width={5} height={36} fill={pal.navy} opacity={0.3} />
    <rect x={250} y={448} width={44} height={22} rx={4} fill={pal.navy} opacity={0.3} />
    <rect x={520} y={478} width={40} height={22} rx={4} fill={pal.navy} opacity={0.3} />
    {/* far rooftop billboard */}
    <rect x={372} y={486} width={86} height={42} rx={6} fill={pal.navy} opacity={0.38} />
    <rect x={382} y={496} width={66} height={8} rx={3} fill={pal.gold} opacity={0.65} />
    <rect x={382} y={512} width={42} height={8} rx={3} fill={pal.ice} opacity={0.5} />
    <rect x={388} y={528} width={4} height={12} fill={pal.navy} opacity={0.38} />
    <rect x={438} y={528} width={4} height={12} fill={pal.navy} opacity={0.38} />
    {/* far dim windows, top band only */}
    {[
      [40, 552, pal.ice, 0.4],
      [156, 592, pal.gold, 0.42],
      [250, 500, pal.gold, 0.5],
      [310, 500, pal.ice, 0.45],
      [250, 540, pal.ice, 0.38],
      [396, 572, pal.gold, 0.48],
      [436, 572, pal.ice, 0.42],
      [502, 530, pal.ice, 0.45],
      [552, 530, pal.gold, 0.5],
      [592, 530, pal.ice, 0.4],
      [636, 462, pal.gold, 0.5],
      [676, 462, pal.ice, 0.45],
      [636, 504, pal.ice, 0.4],
      [744, 542, pal.gold, 0.45],
      [796, 542, pal.ice, 0.5],
      [872, 502, pal.gold, 0.5],
      [916, 502, pal.ice, 0.45],
      [986, 572, pal.gold, 0.45],
      [1030, 572, pal.ice, 0.42],
    ].map(([x, y, c, o], i) => (
      <rect key={i} x={x as number} y={y as number} width={12} height={16} rx={3} fill={c as string} opacity={o as number} />
    ))}
    {/* mid facades on flanks */}
    <rect x={0} y={310} width={210} height={1090} fill={pal.navy} opacity={0.5} />
    <rect x={0} y={286} width={210} height={24} rx={4} fill={pal.navy} opacity={0.5} />
    <rect x={870} y={270} width={210} height={1130} fill={pal.navy} opacity={0.5} />
    <rect x={870} y={246} width={210} height={24} rx={4} fill={pal.navy} opacity={0.5} />
    {/* right roof billboard */}
    <rect x={924} y={190} width={78} height={50} rx={8} fill={pal.navy} opacity={0.55} />
    <rect x={938} y={240} width={5} height={30} fill={pal.navy} opacity={0.55} />
    <rect x={984} y={240} width={5} height={30} fill={pal.navy} opacity={0.55} />
    <rect x={936} y={202} width={54} height={8} rx={3} fill={pal.gold} opacity={0.85} />
    <rect x={936} y={218} width={34} height={8} rx={3} fill={pal.ice} opacity={0.7} />
    {/* mid windows: top band */}
    {[
      [96, 350, pal.gold],
      [150, 350, pal.ice],
      [96, 445, pal.ice],
      [150, 445, pal.gold],
      [96, 540, pal.gold],
      [150, 540, pal.teal],
      [96, 635, pal.ice],
      [150, 635, pal.gold],
      [904, 310, pal.gold],
      [950, 310, pal.ice],
      [904, 405, pal.ice],
      [950, 405, pal.gold],
      [904, 500, pal.gold],
      [950, 500, pal.teal],
      [904, 595, pal.ice],
      [950, 595, pal.gold],
    ].map(([x, y, c], i) => (
      <rect key={i} x={x as number} y={y as number} width={24} height={32} rx={4} fill={c as string} opacity={0.85} />
    ))}
    {/* dim lower flank windows */}
    {[
      [96, 760, pal.ice],
      [904, 720, pal.gold],
      [904, 860, pal.ice],
    ].map(([x, y, c], i) => (
      <rect key={i} x={x as number} y={y as number} width={24} height={32} rx={4} fill={c as string} opacity={0.3} />
    ))}
    {/* near edge facades */}
    <rect x={0} y={200} width={72} height={1200} fill={pal.violetDeep} opacity={0.45} />
    <rect x={1008} y={160} width={72} height={1240} fill={pal.violetDeep} opacity={0.45} />
    {[
      [21, 250, pal.gold],
      [1029, 220, pal.gold],
      [21, 340, pal.ice],
      [1029, 310, pal.ice],
      [21, 430, pal.teal],
      [1029, 400, pal.gold],
      [21, 520, pal.gold],
      [1029, 490, pal.teal],
      [21, 610, pal.ice],
      [1029, 580, pal.gold],
    ].map(([x, y, c], i) => (
      <rect key={i} x={x as number} y={y as number} width={30} height={40} rx={4} fill={c as string} opacity={0.85} />
    ))}
    {[
      [21, 800, pal.gold],
      [1029, 780, pal.ice],
      [21, 1000, pal.ice],
      [1029, 980, pal.gold],
    ].map(([x, y, c], i) => (
      <rect key={i} x={x as number} y={y as number} width={30} height={40} rx={4} fill={c as string} opacity={0.35} />
    ))}
    {/* edge street details: shop awning left, neon sign right */}
    <rect x={0} y={1276} width={72} height={18} rx={4} fill={pal.orange} opacity={0.85} />
    <rect x={0} y={1294} width={72} height={8} fill={pal.cream} opacity={0.5} />
    <rect x={14} y={1318} width={44} height={52} rx={5} fill={pal.gold} opacity={0.55} />
    <rect x={1026} y={1118} width={32} height={92} rx={10} fill={pal.teal} opacity={0.75} />
    <rect x={1034} y={1130} width={16} height={16} rx={4} fill={pal.cream} opacity={0.85} />
    <rect x={1034} y={1156} width={16} height={16} rx={4} fill={pal.gold} />
    <rect x={1034} y={1182} width={16} height={16} rx={4} fill={pal.cream} opacity={0.85} />
    {/* lamppost light cone over centre stage */}
    <polygon points="522,252 578,252 700,1392 400,1392" fill={pal.navy} opacity={0.58} />
    {/* lamppost */}
    <rect x={523} y={1372} width={54} height={22} rx={6} fill={pal.navy} />
    <rect x={545} y={250} width={10} height={1124} fill={pal.navy} />
    <rect x={542} y={196} width={16} height={14} rx={4} fill={pal.navy} />
    <path d="M528 214 L572 214 L586 250 L514 250 Z" fill={pal.violet} />
    <ellipse cx={550} cy={250} rx={34} ry={7} fill={pal.gold} />
    {/* sidewalk + curb + road */}
    <rect x={0} y={SLAB_TOP} width={1080} height={34} fill={pal.navy} />
    <ellipse cx={550} cy={FLOOR_Y - 2} rx={200} ry={12} fill={pal.ice} opacity={0.1} />
    <rect x={0} y={SLAB_TOP + 34} width={1080} height={8} fill={pal.ice} opacity={0.45} />
    <rect x={0} y={SLAB_TOP + 42} width={1080} height={BAND_BOT - SLAB_TOP - 42} fill={pal.navy} opacity={0.4} />
    {[90, 330, 570, 810].map((x) => (
      <rect key={x} x={x} y={SLAB_TOP + 96} width={64} height={6} rx={3} fill={pal.gold} opacity={0.35} />
    ))}
    {[240, 540, 840].map((x) => (
      <rect key={x} x={x} y={SLAB_TOP} width={4} height={34} fill={pal.night} opacity={0.35} />
    ))}
  </g>
);

const SPACE_STARS = makeStars(54, 1, 80, 620);
const SPACE_EDGE_STARS: StarSpec[] = [
  { x: 34, y: 820, r: 3, c: pal.cream, phase: 0.4 },
  { x: 1046, y: 760, r: 3, c: pal.ice, phase: 1.9 },
  { x: 46, y: 1120, r: 2.5, c: pal.cream, phase: 2.8 },
  { x: 1040, y: 1180, r: 2.5, c: pal.gold, phase: 3.6 },
  { x: 64, y: 980, r: 2, c: pal.cream, phase: 4.4 },
];

const Space: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <g>
      <rect width={1080} height={1920} fill={pal.night} />
      {/* soft nebula shapes */}
      <circle cx={110} cy={180} r={390} fill={pal.navy} opacity={0.45} />
      <circle cx={910} cy={250} r={330} fill={pal.violetDeep} opacity={0.26} />
      <TwinkleStars stars={SPACE_STARS} frame={frame} />
      <TwinkleStars stars={SPACE_EDGE_STARS} frame={frame} base={0.4} amp={0.4} />
      {/* ringed planet */}
      <circle cx={840} cy={300} r={84} fill={pal.violet} />
      <ellipse cx={840} cy={300} rx={150} ry={36} fill="none" stroke={pal.gold} strokeWidth={10} transform="rotate(-16 840 300)" opacity={0.9} />
      <circle cx={810} cy={268} r={16} fill={pal.ice} opacity={0.25} />
      {/* crescent moon */}
      <circle cx={210} cy={270} r={52} fill={pal.cream} />
      <circle cx={232} cy={258} r={46} fill={pal.night} />
      {/* planet horizon */}
      <path d={`M0 ${FLOOR_Y + 70} Q540 ${FLOOR_Y - 70} 1080 ${FLOOR_Y + 70} L1080 1560 L0 1560 Z`} fill={pal.navy} />
      <path
        d={`M0 ${FLOOR_Y + 70} Q540 ${FLOOR_Y - 70} 1080 ${FLOOR_Y + 70} L1080 ${FLOOR_Y + 80} Q540 ${FLOOR_Y - 60} 0 ${FLOOR_Y + 80} Z`}
        fill={pal.ice}
        opacity={0.35}
      />
      <ellipse cx={110} cy={1500} rx={46} ry={10} fill={pal.night} opacity={0.35} />
      <ellipse cx={976} cy={1516} rx={38} ry={8} fill={pal.night} opacity={0.35} />
      <ellipse cx={34} cy={1540} rx={30} ry={7} fill={pal.violetDeep} opacity={0.35} />
    </g>
  );
};

const Pine: React.FC<{ cx: number; top: number; s: number; fill: string; opacity?: number }> = ({
  cx,
  top,
  s,
  fill,
  opacity = 1,
}) => {
  const t = (dy: number) => top + dy * s;
  return (
    <g fill={fill} opacity={opacity}>
      <rect x={cx - 8 * s} y={t(900)} width={16 * s} height={1470 - t(900)} />
      <polygon points={`${cx},${t(0)} ${cx - 38 * s},${t(230)} ${cx + 38 * s},${t(230)}`} />
      <polygon points={`${cx},${t(120)} ${cx - 52 * s},${t(450)} ${cx + 52 * s},${t(450)}`} />
      <polygon points={`${cx},${t(330)} ${cx - 64 * s},${t(720)} ${cx + 64 * s},${t(720)}`} />
      <polygon points={`${cx},${t(580)} ${cx - 74 * s},${t(980)} ${cx + 74 * s},${t(980)}`} />
    </g>
  );
};

const NATURE_STARS = makeStars(24, 3, 90, 560, 60, 1020);
const FIREFLIES: Array<[number, number, number]> = [
  [180, 470, 5],
  [340, 560, 4],
  [620, 520, 5],
  [780, 430, 4],
  [940, 560, 5],
  [500, 300, 4],
  [140, 680, 4],
  [48, 860, 5],
  [1040, 920, 5],
  [36, 1180, 4],
  [1020, 1240, 4],
];

const Nature: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <g>
      <rect width={1080} height={1920} fill={pal.night} />
      <TwinkleStars stars={NATURE_STARS} frame={frame} base={0.3} amp={0.5} />
      {/* crescent moon */}
      <circle cx={866} cy={246} r={52} fill={pal.gold} />
      <circle cx={888} cy={234} r={46} fill={pal.night} />
      {/* distant ridges */}
      <path
        d="M0 590 Q180 480 340 570 Q470 500 620 590 Q760 520 900 580 Q990 540 1080 600 L1080 1560 L0 1560 Z"
        fill={pal.navy}
        opacity={0.32}
      />
      <path
        d="M0 700 Q200 600 420 680 Q640 610 840 690 Q960 650 1080 680 L1080 1560 L0 1560 Z"
        fill={pal.navy}
        opacity={0.55}
      />
      {/* edge hills + low bushes */}
      <path d="M0 1500 L0 1170 Q90 1220 150 1500 Z" fill={pal.navy} />
      <path d="M1080 1500 L1080 1130 Q990 1190 930 1500 Z" fill={pal.navy} />
      <ellipse cx={26} cy={1420} rx={80} ry={62} fill={pal.navy} />
      <ellipse cx={1062} cy={1416} rx={74} ry={64} fill={pal.navy} />
      <ellipse cx={20} cy={1372} rx={44} ry={30} fill={pal.navy} opacity={0.7} />
      <ellipse cx={1064} cy={1366} rx={40} ry={30} fill={pal.navy} opacity={0.7} />
      {/* pines at edges */}
      <Pine cx={92} top={690} s={0.55} fill={pal.navy} opacity={0.8} />
      <Pine cx={992} top={720} s={0.5} fill={pal.navy} opacity={0.8} />
      <Pine cx={34} top={380} s={1} fill={pal.navy} />
      <Pine cx={1048} top={350} s={1} fill={pal.navy} />
      {/* ground */}
      <path d={`M0 ${FLOOR_Y + 52} Q540 ${FLOOR_Y - 52} 1080 ${FLOOR_Y + 52} L1080 1560 L0 1560 Z`} fill={pal.navy} />
      <path
        d={`M0 ${FLOOR_Y + 52} Q540 ${FLOOR_Y - 52} 1080 ${FLOOR_Y + 52} L1080 ${FLOOR_Y + 61} Q540 ${FLOOR_Y - 43} 0 ${FLOOR_Y + 61} Z`}
        fill={pal.teal}
        opacity={0.35}
      />
      {/* grass tufts at edges */}
      {[
        "M20 1448 L28 1422 L36 1448 Z",
        "M44 1456 L52 1434 L60 1456 Z",
        "M1022 1458 L1030 1434 L1038 1458 Z",
        "M1048 1450 L1056 1426 L1064 1450 Z",
      ].map((d, i) => (
        <path key={i} d={d} fill={pal.teal} opacity={0.5} />
      ))}
      {/* fireflies */}
      {FIREFLIES.map(([bx, by, r], i) => {
        const dx = 14 * Math.sin(frame * 0.05 + i * 1.3);
        const dy = 10 * Math.cos(frame * 0.04 + i * 0.8);
        const glow = 0.55 + 0.35 * Math.sin(frame * 0.08 + i * 2.1);
        return (
          <g key={i} transform={`translate(${dx} ${dy})`} opacity={glow}>
            <circle cx={bx} cy={by} r={r * 2.2} fill={pal.gold} opacity={0.12} />
            <circle cx={bx} cy={by} r={r} fill={pal.gold} />
          </g>
        );
      })}
    </g>
  );
};

const Void: React.FC = () => (
  <g>
    <rect width={1080} height={1920} fill={pal.night} />
    {/* large soft shapes */}
    <circle cx={800} cy={280} r={330} fill={pal.navy} opacity={0.5} />
    <circle cx={170} cy={230} r={220} fill={pal.navy} opacity={0.35} />
    <circle cx={20} cy={820} r={270} fill={pal.violetDeep} opacity={0.2} />
    <circle cx={1060} cy={1020} r={180} fill={pal.teal} opacity={0.1} />
    <circle cx={540} cy={420} r={250} fill="none" stroke={pal.ice} strokeWidth={3} opacity={0.14} />
    {/* sparse accents */}
    <circle cx={540} cy={170} r={8} fill={pal.gold} />
    <circle cx={300} cy={520} r={5} fill={pal.teal} />
    <circle cx={920} cy={610} r={6} fill={pal.ice} opacity={0.8} />
    <circle cx={40} cy={560} r={5} fill={pal.gold} opacity={0.7} />
    {/* ground */}
    <rect x={0} y={SLAB_TOP} width={1080} height={SLAB_BOT - SLAB_TOP} fill={pal.navy} />
    <ellipse cx={540} cy={FLOOR_Y - 2} rx={320} ry={12} fill={pal.violet} opacity={0.12} />
    <rect x={0} y={SLAB_BOT} width={1080} height={8} fill={pal.ice} opacity={0.4} />
    <rect x={0} y={SLAB_BOT + 8} width={1080} height={BAND_BOT - SLAB_BOT - 8} fill={pal.navy} opacity={0.38} />
  </g>
);

export const Set: React.FC<{ name: SetName }> = ({ name }) => {
  switch (name) {
    case "kitchen":
      return <Kitchen />;
    case "lab":
      return <Lab />;
    case "street":
      return <Street />;
    case "space":
      return <Space />;
    case "nature":
      return <Nature />;
    case "void":
      return <Void />;
  }
};
