import React from "react";
import { useCurrentFrame } from "remotion";
import { CharacterProps, Expression, Look, Pose, pal } from "./kit";

type Pt = [number, number];
type Hand = "rest" | "open" | "point" | "fist" | "chin";
type Arm = { e: Pt; w: Pt; a: number; h: Hand; z: 0 | 1 | 2; flip?: boolean };
type PoseDef = { f: Arm; b: Arm; lean?: number; tilt?: number };
type Brow = [dy: number, tilt: number];
type Mouth = { w: number; curve: number; open: number; tilt?: number; dx?: number; wave?: boolean; round?: boolean; smile?: boolean };
type Face = { brows: [Brow, Brow]; lids: [number, number]; low: number; mouth: Mouth; tilt: number; pupil: number; sparkle?: boolean; iris?: number; lean?: number };
// Owl wings rotate as one piece about the shoulder: a = direction (deg), s = length factor, bend = tip-feather bend.
type Wing = { a: number; h: Hand; z: 0 | 1 | 2; s?: number; bend?: number };
type WingPose = { f: Wing; b: Wing; lean?: number; tilt?: number };
type Rig = {
  k: number;
  shoulder: Pt;
  upper: number;
  fore: number;
  palm: number;
  fw: number;
  fl: number;
  skin: [string, string];
  paw: [string, string];
  sep: [string, string];
};

// Finger fans per hand shape: [angle offset from hand direction, length factor].
const FINGERS: Record<Hand, [number, number][]> = {
  rest: [[-16, 0.8], [0, 0.95], [16, 0.8]],
  open: [[-38, 0.95], [0, 1.08], [38, 0.95]],
  point: [[0, 1.45], [62, 0.42], [96, 0.38]],
  fist: [[-40, 0.4], [8, 0.44], [56, 0.4]],
  chin: [[-26, 0.72], [4, 0.8], [34, 0.72]],
};

// Expressions in character-neutral units: brow dy in brow units, mouth in mouth units.
const FACES: Record<Expression, Face> = {
  neutral: { brows: [[0, 0], [0, 0]], lids: [0.1, 0.1], low: 0, mouth: { w: 0.8, curve: 0.12, open: 0 }, tilt: 0, pupil: 1 },
  happy: { brows: [[-0.4, 0], [-0.4, 0]], lids: [0, 0], low: 0.26, mouth: { w: 1.2, curve: 0.3, open: 0.4 }, tilt: 5, pupil: 1 },
  excited: { brows: [[-0.85, -3], [-0.85, -3]], lids: [0, 0], low: 0, mouth: { w: 1.25, curve: 0.12, open: 0.9 }, tilt: -3, pupil: 1.12 },
  skeptical: { brows: [[0.3, 14], [-0.6, -16]], lids: [0.52, 0.4], low: 0, mouth: { w: 0.95, curve: 0, open: 0, tilt: -0.14, dx: 0.25 }, tilt: -4, pupil: 0.95 },
  confused: { brows: [[-0.7, -16], [0.2, 14]], lids: [0.08, 0.32], low: 0, mouth: { w: 0.9, curve: 0, open: 0, dx: -0.15, wave: true }, tilt: -10, pupil: 1 },
  surprised: { brows: [[-1.05, -4], [-1.05, -4]], lids: [0, 0], low: 0, mouth: { w: 0.5, curve: 0, open: 1, round: true }, tilt: 0, pupil: 0.7 },
};

const LOOK: Record<Look, Pt> = { viewer: [0, 0], left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

// Design space: origin at the feet centre, facing screen-right, y up is negative. Owl coords share
// the approved style frame's units (scaled by rig.k to ~560 px); Pip's likewise (~440 px).
const OWL_POSES: Record<Pose, WingPose> = {
  idle: { f: { a: 100, h: "rest", z: 1, s: 0.95 }, b: { a: 80, h: "rest", z: 1, s: 0.95 } },
  explain: { f: { a: -32, h: "open", z: 1, bend: -18 }, b: { a: 80, h: "rest", z: 1, s: 0.95 }, tilt: 4 },
  point: { f: { a: -14, h: "point", z: 1, s: 1.05 }, b: { a: 80, h: "rest", z: 1, s: 0.95 }, lean: 3 },
  present: { f: { a: -26, h: "open", z: 1, bend: -18 }, b: { a: 206, h: "open", z: 1, bend: -18 }, tilt: 4 },
  think: { f: { a: -124, h: "chin", z: 2, s: 0.62, bend: -20 }, b: { a: 18, h: "fist", z: 1, s: 0.9 }, tilt: 7 },
  shocked: { f: { a: -40, h: "open", z: 1, bend: -14 }, b: { a: 220, h: "open", z: 1, bend: -14 }, lean: -4 },
  celebrate: { f: { a: -50, h: "open", z: 1, bend: -28, s: 1.05 }, b: { a: 230, h: "open", z: 1, bend: -28, s: 1.05 }, tilt: -3 },
  armsCrossed: { b: { a: 32, h: "fist", z: 1, s: 0.95, bend: 20 }, f: { a: 148, h: "fist", z: 1, s: 0.95, bend: 20 } },
};

// Owl-only acting on top of the shared table, so excited and surprised read apart.
const OWL_FACES: Partial<Record<Expression, Partial<Face>>> = {
  excited: {
    brows: [[-0.75, 0], [-0.75, 0]], lids: [0, 0], low: 0.3, pupil: 1.15, sparkle: true,
    mouth: { w: 1, curve: 0.4, open: 0.75, smile: true },
  },
  surprised: {
    brows: [[-1.45, -2], [-1.45, -2]], lids: [0, 0], low: 0, pupil: 0.5, iris: 1.1, lean: -5,
    mouth: { w: 0.5, curve: 0, open: 0.6, round: true },
  },
};

const PIP_POSES: Record<Pose, PoseDef> = {
  idle: {
    f: { e: [86, -150], w: [96, -90], a: 96, h: "rest", z: 1 },
    b: { e: [-86, -150], w: [-96, -90], a: 84, h: "rest", z: 1, flip: true },
  },
  explain: {
    f: { e: [112, -168], w: [168, -212], a: -40, h: "open", z: 1 },
    b: { e: [-86, -150], w: [-96, -90], a: 84, h: "rest", z: 1, flip: true },
    tilt: 4,
  },
  point: {
    f: { e: [116, -244], w: [190, -276], a: -20, h: "point", z: 1 },
    b: { e: [-86, -150], w: [-96, -90], a: 84, h: "rest", z: 1, flip: true },
    lean: 3,
  },
  present: {
    f: { e: [112, -176], w: [176, -198], a: -16, h: "open", z: 1 },
    b: { e: [-6, -150], w: [112, -166], a: -8, h: "open", z: 0 },
    lean: 3,
    tilt: 5,
  },
  think: {
    f: { e: [78, -128], w: [36, -226], a: -122, h: "chin", z: 2 },
    b: { e: [-64, -110], w: [62, -150], a: -18, h: "fist", z: 1 },
    tilt: 7,
  },
  shocked: {
    f: { e: [108, -292], w: [112, -372], a: -72, h: "open", z: 1 },
    b: { e: [-108, -292], w: [-112, -372], a: -108, h: "open", z: 1, flip: true },
    lean: -7,
  },
  celebrate: {
    f: { e: [96, -318], w: [124, -418], a: -64, h: "open", z: 1 },
    b: { e: [-96, -318], w: [-124, -418], a: -116, h: "open", z: 1, flip: true },
    tilt: -3,
  },
  armsCrossed: {
    b: { e: [-72, -96], w: [60, -206], a: -42, h: "fist", z: 1 },
    f: { e: [72, -96], w: [-60, -206], a: 222, h: "fist", z: 1, flip: true },
  },
};

const OWL_K = 0.75;
const OWL_SHOULDER: Pt = [115, -320];
const WL = 200;
const WING = `M0 -48 C70 -64 150 -52 ${WL} -24 L${WL} 22 C150 44 70 70 0 64 Z`;
const SCALLOPS: [number, number, number, number][] = [[40, 62, 42, 26], [98, 52, 38, 24], [150, 38, 32, 20]];
const COVERTS = "M24 20 Q50 44 76 24 Q102 44 128 22 Q150 38 170 16";
const TIP_W = 30, TIP_L = 58;

const PIP_RIG: Rig = {
  k: 0.88,
  shoulder: [46, -216],
  upper: 46,
  fore: 42,
  palm: 23,
  fw: 15,
  fl: 27,
  skin: [pal.orange, pal.orangeDeep],
  paw: [pal.navy, pal.navy],
  sep: [pal.night, pal.night],
};


const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const P = (p: Pt) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;

// Blink once per 90-129 frames for 5 frames; the phase offset (< 50) keeps frame 0 open.
const useMotion = (x: number, talking: boolean) => {
  const f = useCurrentFrame();
  const h = hash(x);
  const period = 90 + Math.floor(h * 40);
  const phase = (f + Math.floor(hash(x + 17.3) * 50)) % period;
  const blink = phase >= 60 && phase < 65 ? [0.55, 1, 1, 1, 0.55][phase - 60] : 0;
  const s = h * 6.283;
  const raw = 0.5 + 0.45 * Math.sin(f * 0.83 + s) + 0.32 * Math.sin(f * 0.31 + 2 * s) + 0.2 * Math.sin(f * 1.93 + 0.5 * s);
  return {
    blink,
    talk: talking ? clamp01((raw - 0.25) / 0.95) : 0,
    breath: 1 + 0.013 * Math.sin((f / 60) * 2 * Math.PI + s),
    bob: talking ? 4 * Math.sin(f * 0.47 + s) : 0,
  };
};

const Line: React.FC<{ a: Pt; b: Pt; w: number; c: string }> = ({ a, b, w, c }) => (
  <path d={`M${P(a)} L${P(b)}`} stroke={c} strokeWidth={w} strokeLinecap="round" fill="none" />
);

// Pip's two-segment arm with a paw.
const ArmView: React.FC<{ rig: Rig; arm: Arm; back: boolean }> = ({ rig, arm, back }) => {
  const i = back ? 1 : 0;
  // A limb tucked behind the body roots further in so its shoulder cap stays hidden.
  const sx = rig.shoulder[0] * (arm.z === 0 ? 0.7 : 1);
  const sh: Pt = [back ? -sx : sx, rig.shoulder[1]];
  const rad = (arm.a * Math.PI) / 180;
  const pc: Pt = [arm.w[0] + Math.cos(rad) * rig.palm * 0.5, arm.w[1] + Math.sin(rad) * rig.palm * 0.5];
  const tips = FINGERS[arm.h].map(([da, len]): Pt => {
    const r = ((arm.a + (arm.flip ? -da : da)) * Math.PI) / 180;
    return [pc[0] + Math.cos(r) * rig.fl * len, pc[1] + Math.sin(r) * rig.fl * len];
  });
  return (
    <g>
      <Line a={sh} b={arm.e} w={rig.upper} c={rig.skin[i]} />
      <Line a={arm.e} b={arm.w} w={rig.fore} c={rig.skin[i]} />
      {tips.map((t, j) => (
        <g key={j}>
          <Line a={pc} b={t} w={rig.fw + 7} c={rig.sep[i]} />
          <Line a={pc} b={t} w={rig.fw} c={rig.paw[i]} />
        </g>
      ))}
      <circle cx={pc[0]} cy={pc[1]} r={rig.palm} fill={rig.paw[i]} />
    </g>
  );
};

const WingView: React.FC<{ wing: Wing; back: boolean }> = ({ wing, back }) => {
  const fill = back ? pal.violetDeep : pal.violet;
  const sep = back ? pal.navy : pal.violetDeep;
  const sx = OWL_SHOULDER[0] * (wing.z === 0 ? 0.7 : 1);
  const flip = Math.cos((wing.a * Math.PI) / 180) < 0 ? -1 : 1;
  const tips = FINGERS[wing.h].map(([da, k]): Pt => {
    const r = ((da + (wing.bend ?? 0)) * Math.PI) / 180;
    return [WL - 14 + Math.cos(r) * TIP_L * k, Math.sin(r) * TIP_L * k];
  });
  const pivot: Pt = [WL - 14, 0];
  const shapes = (c: string, out: number) => (
    <g>
      {SCALLOPS.map(([x, y, rx, ry], j) => <ellipse key={j} cx={x} cy={y} rx={rx + out} ry={ry + out} fill={c} />)}
      <path d={WING} fill={c} stroke={c} strokeWidth={out * 2} strokeLinejoin="round" />
      {tips.map((t, j) => <Line key={j} a={pivot} b={t} w={TIP_W + out * 2} c={c} />)}
    </g>
  );
  return (
    <g transform={`translate(${back ? -sx : sx} ${OWL_SHOULDER[1]}) rotate(${wing.a}) scale(${wing.s ?? 1} ${flip})`}>
      {!back && shapes(pal.night, 6)}
      {!back && <ellipse cx={-8} cy={8} rx={34} ry={60} fill={fill} />}
      {SCALLOPS.map(([x, y, rx, ry], j) => (
        <g key={j}>
          <ellipse cx={x} cy={y} rx={rx + 4} ry={ry + 4} fill={sep} />
          <ellipse cx={x} cy={y} rx={rx} ry={ry} fill={fill} />
        </g>
      ))}
      <path d={WING} fill={fill} />
      <path d={COVERTS} stroke={sep} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {tips.map((t, j) => (
        <g key={j}>
          <Line a={pivot} b={t} w={TIP_W + 7} c={sep} />
          <Line a={pivot} b={t} w={TIP_W} c={fill} />
        </g>
      ))}
      <circle cx={pivot[0]} cy={pivot[1]} r={24} fill={fill} />
    </g>
  );
};

const wingsAt = (pose: WingPose, z: number) => (
  <>
    {pose.b.z === z && <WingView wing={pose.b} back />}
    {pose.f.z === z && <WingView wing={pose.f} back={false} />}
  </>
);

const armsAt = (rig: Rig, pose: PoseDef, z: number) => (
  <>
    {pose.b.z === z && <ArmView rig={rig} arm={pose.b} back />}
    {pose.f.z === z && <ArmView rig={rig} arm={pose.f} back={false} />}
  </>
);

// Lid over an elliptical eye: h=0 open, h=1 closed. bottom=true closes upward (smile squint).
const Lid: React.FC<{ cx: number; cy: number; rx: number; ry: number; h: number; fill: string; lw: number; bottom?: boolean }> = ({
  cx, cy, rx, ry, h, fill, lw, bottom,
}) => {
  if (h < 0.12) return null;
  if (h >= 0.95) {
    return (
      <g>
        <ellipse cx={cx} cy={cy} rx={rx + 1.5} ry={ry + 1.5} fill={fill} />
        <path
          d={`M${cx - rx * 0.9} ${cy + ry * 0.05} Q${cx} ${cy + ry * 0.6} ${cx + rx * 0.9} ${cy + ry * 0.05}`}
          stroke={pal.navy} strokeWidth={lw} strokeLinecap="round" fill="none"
        />
      </g>
    );
  }
  const R = rx + 1.5, Ry = ry + 1.5;
  const ly = bottom ? cy + Ry - 2 * Ry * h : cy - Ry + 2 * Ry * h;
  const w = R * Math.sqrt(Math.max(0, 1 - ((ly - cy) / Ry) ** 2));
  const large = bottom ? (ly < cy ? 1 : 0) : ly > cy ? 1 : 0;
  if (bottom) {
    const arc = `M${cx - w} ${ly} Q${cx} ${ly - Ry * Math.min(0.75, h * 2.6)} ${cx + w} ${ly}`;
    return (
      <g>
        <path d={`${arc} A${R} ${Ry} 0 ${large} 1 ${cx - w} ${ly} Z`} fill={fill} />
        <path d={arc} stroke={pal.navy} strokeWidth={lw * 0.7} strokeLinecap="round" fill="none" />
      </g>
    );
  }
  return (
    <g>
      <path d={`M${cx - w} ${ly} A${R} ${Ry} 0 ${large} 1 ${cx + w} ${ly} Z`} fill={fill} />
      <path d={`M${cx - w} ${ly} L${cx + w} ${ly}`} stroke={pal.navy} strokeWidth={lw} strokeLinecap="round" />
    </g>
  );
};

const Rigged: React.FC<{ p: CharacterProps; k: number; lean: number; breath: number; children: React.ReactNode }> = ({ p, k, lean, breath, children }) => {
  const s = (p.scale ?? 1) * k;
  const dir = p.facing === "left" ? -1 : 1;
  return (
    <g transform={`translate(${p.x} ${p.y}) scale(${s * dir} ${s})`}>
      <g transform={`rotate(${lean}) scale(1 ${breath})`}>{children}</g>
    </g>
  );
};

const lookOf = (p: CharacterProps): Pt => {
  const L = LOOK[p.look ?? "viewer"];
  return [L[0] * (p.facing === "left" ? -1 : 1), L[1]];
};

const BROW = "M-50 14 Q0 -26 50 14";
const BEAK = "M-32 -500 Q0 -510 32 -500 Q18 -476 0 -460 Q-18 -476 -32 -500 Z";

const star = (x: number, y: number, r: number) =>
  `M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z`;

// Beak cavity per mouth style: round "o", wide smile, or plain open; jaw = lower beak y.
const owlBeak = (mouth: Mouth, open: number) => {
  if (mouth.round) {
    const r = 8 + open * 12;
    return { jaw: -466 + r * 1.6, cavity: <ellipse cx={0} cy={-470 + r * 0.6} rx={r * 0.9} ry={r} fill={pal.night} /> };
  }
  if (mouth.smile) {
    const y = -478 + open * 84;
    return {
      jaw: y - 6,
      cavity: (
        <g>
          <path d={`M-40 -486 Q0 -478 40 -486 C40 ${y} -40 ${y} -40 -486 Z`} fill={pal.night} />
          <ellipse cx={0} cy={y - 14} rx={17} ry={4 + open * 7} fill={pal.orange} />
        </g>
      ),
    };
  }
  return {
    jaw: -462 + open * 34,
    cavity: (
      <g>
        <ellipse cx={0} cy={-468 + open * 10} rx={27} ry={10 + open * 22} fill={pal.night} />
        <ellipse cx={0} cy={-458 + open * 22} rx={14} ry={4 + open * 6} fill={pal.orange} />
      </g>
    ),
  };
};

export const Owl: React.FC<CharacterProps> = (p) => {
  const m = useMotion(p.x, !!p.talking);
  const pose = OWL_POSES[p.pose];
  const face: Face = { ...FACES[p.expression], ...OWL_FACES[p.expression] };
  const [lx, ly] = lookOf(p);
  const fx = 10;
  const open = Math.max(face.mouth.open, m.talk * 0.85);
  const tilt = (pose.tilt ?? 0) + face.tilt;
  const ir = face.iris ?? 1;
  const beak = owlBeak(face.mouth, open);
  return (
    <Rigged p={p} k={OWL_K} lean={(pose.lean ?? 0) + (face.lean ?? 0)} breath={m.breath}>
      <ellipse cx={0} cy={0} rx={190} ry={20} fill={pal.night} opacity={0.35} />
      {wingsAt(pose, 0)}
      <ellipse cx={0} cy={-235} rx={165} ry={230} fill={pal.violetDeep} />
      <ellipse cx={14} cy={-243} rx={151} ry={222} fill={pal.violet} />
      <ellipse cx={6} cy={-182} rx={108} ry={150} fill={pal.cream} />
      {[[-30, -250], [30, -250], [0, -200], [-30, -150], [30, -150], [0, -100]].map(([x, y], j) => (
        <path key={j} d={`M${x - 14 + 6} ${y} Q${x + 6} ${y + 16} ${x + 20} ${y}`} stroke={pal.violet} strokeWidth={7} strokeLinecap="round" fill="none" />
      ))}
      <ellipse cx={4} cy={-402} rx={112} ry={24} fill={pal.violetDeep} />
      {[-55, 55].map((x) => [-20, 0, 20].map((d) => <ellipse key={`${x}${d}`} cx={x + d} cy={-6} rx={13} ry={16} fill={pal.gold} />))}
      {wingsAt(pose, 1)}
      <g transform={`translate(${lx * 8} ${ly * 6 + m.bob}) rotate(${tilt} 0 -420)`}>
        <path d="M-110 -630 L-142 -752 L-50 -672 Z" fill={pal.violetDeep} />
        <path d="M110 -630 L142 -752 L50 -672 Z" fill={pal.violet} />
        <circle cx={0} cy={-550} r={140} fill={pal.violetDeep} />
        <circle cx={10} cy={-556} r={130} fill={pal.violet} />
        <path d="M-4 -684 C-16 -710 -12 -728 4 -740 C6 -720 14 -710 26 -706 C16 -698 10 -690 10 -684 Z" fill={pal.violet} />
        {[-1, 1].map((side, i) => {
          const cx = side * 60 + fx, cy = -550;
          const ix = cx + 5 + lx * 6, iy = cy + 2 + ly * 6;
          const px = ix + lx * 13, py = iy + ly * 12;
          const [bdy, btilt] = face.brows[i];
          const lid = Math.max(face.lids[i], m.blink);
          return (
            <g key={side}>
              <circle cx={cx} cy={cy} r={78} fill={pal.cream} />
              <circle cx={ix} cy={iy} r={44 * ir} fill={pal.gold} />
              <circle cx={px} cy={py} r={27 * face.pupil} fill={pal.night} />
              {face.sparkle ? (
                <g fill={pal.cream}>
                  <path d={star(px - 8, py - 10, 15)} />
                  <circle cx={px + 10} cy={py + 9} r={5} />
                </g>
              ) : (
                <circle cx={px - 9} cy={py - 11} r={9} fill={pal.cream} />
              )}
              {m.blink < 0.95 && <Lid cx={ix} cy={iy} rx={45 * ir} ry={45 * ir} h={face.low} fill={pal.cream} lw={7} bottom />}
              <Lid cx={ix} cy={iy} rx={45 * ir} ry={45 * ir} h={lid} fill={pal.cream} lw={8} />
              <circle cx={cx} cy={cy} r={62} fill="none" stroke={pal.navy} strokeWidth={11} />
              <path
                d={BROW}
                transform={`translate(${cx} ${-654 + bdy * 34}) rotate(${btilt * -side})`}
                stroke={pal.navy} strokeWidth={17} strokeLinecap="round" fill="none"
              />
            </g>
          );
        })}
        <path d={`M${fx - 10} -562 Q${fx} -572 ${fx + 10} -562`} stroke={pal.navy} strokeWidth={9} strokeLinecap="round" fill="none" />
        <g transform={`translate(${fx + (face.mouth.dx ?? 0) * 20} 0) rotate(${(face.mouth.tilt ?? 0) * 60} 0 -480)`}>
          {open > 0.05 && beak.cavity}
          <path d={`M-18 ${beak.jaw} Q0 ${beak.jaw + 14} 18 ${beak.jaw} Q0 ${beak.jaw + 6} -18 ${beak.jaw} Z`} fill={pal.gold} />
          <path d={BEAK} fill={pal.gold} />
        </g>
      </g>
      <path d="M-52 -410 L0 -386 L-52 -360 Z M52 -410 L0 -386 L52 -360 Z" fill={pal.orange} />
      <circle cx={0} cy={-386} r={13} fill={pal.gold} />
      {wingsAt(pose, 2)}
    </Rigged>
  );
};

const FOX_MOUTH = 30;

const FoxMouth: React.FC<{ mouth: Mouth; open: number; x: number; y: number }> = ({ mouth, open, x, y }) => {
  const M = FOX_MOUTH;
  const w = (open > 0.05 ? Math.max(mouth.w, 0.85) : mouth.w) * M;
  const t = (mouth.tilt ?? 0) * M;
  const L: Pt = [-w / 2, -t], R: Pt = [w / 2, t];
  const cu = mouth.curve * M;
  const stroke = { stroke: pal.navy, strokeWidth: 7, strokeLinecap: "round" as const, fill: "none" };
  let body: React.ReactNode;
  if (mouth.round && open > 0.05) {
    body = <ellipse cx={0} cy={open * 6} rx={w / 2} ry={open * M * 0.55} fill={pal.night} />;
  } else if (open > 0.05) {
    const cl = cu + open * M * 1.15;
    body = (
      <g>
        <path d={`M${P(L)} Q0 ${cu} ${P(R)} C${w / 2} ${cl} ${-w / 2} ${cl} ${P(L)} Z`} fill={pal.night} />
        {open > 0.4 && <ellipse cx={0} cy={0.75 * cl - open * M * 0.2} rx={w * 0.24} ry={open * M * 0.17} fill={pal.orange} />}
      </g>
    );
  } else if (mouth.wave) {
    body = <path d={`M${P(L)} C${-w / 6} ${-10} ${w / 6} ${10} ${P(R)}`} {...stroke} />;
  } else {
    body = <path d={`M${P(L)} Q0 ${cu} ${P(R)}`} {...stroke} />;
  }
  return <g transform={`translate(${x + (mouth.dx ?? 0) * M} ${y})`}>{body}</g>;
};

export const Pip: React.FC<CharacterProps> = (p) => {
  const m = useMotion(p.x, !!p.talking);
  const pose = PIP_POSES[p.pose];
  const face = FACES[p.expression];
  const [lx, ly] = lookOf(p);
  const fx = 8;
  const open = Math.max(face.mouth.open, m.talk * 0.8);
  const tilt = (pose.tilt ?? 0) + face.tilt;
  const f = useCurrentFrame();
  const sway = 4 * Math.sin((f / 75) * 2 * Math.PI + hash(p.x) * 6);
  return (
    <Rigged p={p} k={PIP_RIG.k} lean={pose.lean ?? 0} breath={m.breath}>
      <ellipse cx={0} cy={0} rx={110} ry={16} fill={pal.night} opacity={0.35} />
      <g transform={`rotate(${sway} -40 -40)`}>
        <path d="M-55 -13 C-125 -13 -137 -88 -121 -148 C-111 -186 -89 -212 -65 -222 C-75 -178 -75 -108 -37 -58 Z" fill={pal.orange} />
        <path d="M-121 -148 C-111 -186 -89 -212 -65 -222 C-71 -202 -73 -180 -73 -158 C-89 -162 -107 -158 -121 -148 Z" fill={pal.cream} />
      </g>
      {armsAt(PIP_RIG, pose, 0)}
      <path d="M-73 -6 C-83 -98 -75 -188 -45 -238 L45 -238 C75 -188 83 -98 73 -6 Z" fill={pal.orange} />
      <ellipse cx={4} cy={-136} rx={58} ry={108} fill={pal.cream} />
      <rect x={-57} y={-28} width={46} height={28} rx={12} fill={pal.navy} />
      <rect x={11} y={-28} width={46} height={28} rx={12} fill={pal.navy} />
      {armsAt(PIP_RIG, pose, 1)}
      <g transform={`translate(${lx * 5} ${ly * 4 + m.bob}) rotate(${tilt} 0 -250)`}>
        <path d="M-85 -398 L-77 -506 L-15 -442 Z" fill={pal.orange} />
        <path d="M-75 -413 L-69 -478 L-33 -440 Z" fill={pal.navy} />
        <path d="M85 -398 L77 -506 L15 -442 Z" fill={pal.orange} />
        <path d="M75 -413 L69 -478 L33 -440 Z" fill={pal.navy} />
        <path d="M0 -443 C60 -443 97 -403 97 -348 L113 -306 L77 -294 C60 -263 30 -248 0 -248 C-30 -248 -60 -263 -77 -294 L-113 -306 L-97 -348 C-97 -403 -60 -443 0 -443 Z" fill={pal.orange} />
        <g transform={`translate(${fx} 0)`}>
          <path d="M0 -340 C30 -340 55 -328 77 -294 C60 -263 30 -248 0 -248 C-30 -248 -60 -263 -77 -294 C-55 -328 -30 -340 0 -340 Z" fill={pal.cream} />
          {[-1, 1].map((side, i) => {
            const cx = side * 37, cy = -362;
            const px = cx + 2 + lx * 9, py = cy + 3 + ly * 7;
            const [bdy, btilt] = face.brows[i];
            return (
              <g key={side}>
                <ellipse cx={cx} cy={cy} rx={24} ry={21} fill={pal.cream} />
                <circle cx={px} cy={py} r={12 * face.pupil} fill={pal.night} />
                <circle cx={px - 4} cy={py - 5} r={3.5} fill={pal.cream} />
                {m.blink < 0.95 && <Lid cx={cx} cy={cy} rx={24} ry={21} h={face.low} fill={pal.orange} lw={6} bottom />}
                <Lid cx={cx} cy={cy} rx={24} ry={21} h={Math.max(face.lids[i], m.blink)} fill={pal.orange} lw={6} />
                <path
                  d="M-25 5 Q0 -8 25 5"
                  transform={`translate(${cx} ${-400 + bdy * 20}) rotate(${btilt * -side})`}
                  stroke={pal.navy} strokeWidth={11} strokeLinecap="round" fill="none"
                />
              </g>
            );
          })}
          <path d="M-17 -324 L17 -324 Q15 -308 0 -304 Q-15 -308 -17 -324 Z" fill={pal.navy} />
          <FoxMouth mouth={face.mouth} open={open} x={0} y={-282} />
        </g>
      </g>
      {armsAt(PIP_RIG, pose, 2)}
    </Rigged>
  );
};
