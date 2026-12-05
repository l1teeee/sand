export const sandVertexShader = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const sandFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;
uniform vec2 uResolution;
uniform float uPixelRatio;

#define LOOP 12.0
#define TAU 6.2831853

const float LS_PEBBLE = -1.234;
const float LS_FIELD = 1.2528;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm2(vec2 p) {
  return 0.6667 * vnoise(p) + 0.3333 * vnoise(p * 2.03 + 17.1);
}

float fbm3(vec2 p) {
  return 0.5714 * vnoise(p) + 0.2857 * vnoise(p * 2.03 + 17.1) + 0.1429 * vnoise(p * 4.11 + 41.7);
}

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// Tapered capsule: radius ra at a, rb at b.
float sdTaper(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

// Dark amoeba in unit space (body radius about 0.75), tapering pseudopods reach about 1.2.
float darkSDF(vec2 pu, float ph) {
  float d = length(pu - 0.10 * vec2(cos(ph), sin(2.0 * ph))) - 0.74;
  vec2 c2 = vec2(0.40 + 0.08 * sin(2.0 * ph), 0.22 + 0.06 * cos(ph));
  d = smin(d, length(pu - c2) - 0.46, 0.5);
  vec2 c3 = vec2(-0.38 + 0.06 * cos(3.0 * ph), -0.34 + 0.08 * sin(ph));
  d = smin(d, length(pu - c3) - 0.42, 0.5);
  for (int k = 0; k < 3; k++) {
    float fk = float(k);
    float a = 0.9 + fk * 2.3 + 0.45 * sin(ph * float(k + 1) + fk * 1.7);
    vec2 dir = vec2(cos(a), sin(a));
    float reach = 1.0 + 0.14 * sin(2.0 * ph + fk * 2.0);
    float arm = sdTaper(pu, dir * 0.3, dir * reach, 0.30, 0.06);
    d = smin(d, arm, 0.35);
  }
  return d;
}

// Cream density of the broken shell in shell space (warped). 0 = ink, 1 = cream.
float shellDensity(vec2 pw0, float s, float o, float k, float ph, float seedB, float cm) {
  vec2 Ld = vec2(-0.6, 0.8);
  vec2 w2 = vec2(vnoise(pw0 * 4.5 + vec2(2.3, 8.1)), vnoise(pw0 * 4.5 + vec2(9.7, 1.4))) - 0.5;
  vec2 w3 = vec2(vnoise(pw0 * 2.0 + vec2(6.2, 3.3)), vnoise(pw0 * 2.0 + vec2(1.1, 7.9))) - 0.5;
  vec2 pw = pw0 + w2 * 0.22 + w3 * 0.24;

  vec2 S[9];
  float W[9];
  float spread = 1.0 + 0.18 * o;
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float a = (fi + (hash21(vec2(fi, 1.7)) - 0.5) * 1.2) * (TAU / 9.0) + 0.45;
    float r = 0.11 + 0.27 * hash21(vec2(fi, 4.1));
    vec2 c = vec2(cos(a), sin(a)) * r * spread;
    float wob = ph * (1.0 + mod(fi, 3.0));
    c += 0.016 * o * vec2(cos(wob + fi * 2.1), sin(wob + fi * 1.3));
    S[i] = c;
    W[i] = 0.055 * hash21(vec2(fi, 6.6));
  }

  int bi = 0;
  float best = 1e9;
  for (int i = 0; i < 9; i++) {
    vec2 d = pw - S[i];
    float pwr = dot(d, d) - W[i];
    if (pwr < best) {
      best = pwr;
      bi = i;
    }
  }
  vec2 sb = S[bi];
  float e = 1e9;
  int bj = 0;
  for (int j = 0; j < 9; j++) {
    if (j != bi) {
      vec2 dd = S[j] - sb;
      float L = max(length(dd), 1e-3);
      vec2 dj = pw - S[j];
      float eij = (dot(dj, dj) - W[j] - best) / (2.0 * L);
      if (eij < e) {
        e = eij;
        bj = j;
      }
    }
  }
  float fi = float(bi);
  float fj = float(bj);
  float key = hash21(vec2(min(fi, fj) + 1.0, max(fi, fj) + 7.0));

  vec2 jb = hash22(vec2(seedB, fi + 20.0)) - 0.5;
  float n1 = vnoise(pw * 6.0 + vec2(3.1, 8.7));
  float n2 = vnoise(pw * 17.0 + vec2(1.9, 4.4) + jb * 0.6);

  // seams: plates fuse where n1 is low, width tapers along the seam
  float seamK = smoothstep(0.35, 0.65, n1);
  float taper = 0.55 + 0.85 * smoothstep(0.35, 0.80, n1);
  float gw = ((0.007 / s) * (1.0 - 0.5 * o) + o * (0.012 + 0.022 * key * key)) * taper * (1.0 - 0.85 * cm);
  float wfe = max((0.003 + 0.013 * smoothstep(0.3, 0.85, n2) + 0.012 * o * n1) * (0.5 + 0.5 * o) + 0.004 * o, 0.006 / s);
  float ero = (n2 - 0.5) * 0.045 * (0.35 + 0.65 * o) * (1.0 - 0.7 * cm);
  float ee = e + ero + 0.05 * (vnoise(pw * 2.5 + vec2(4.7, 1.9)) - 0.5);
  float plateSeam = smoothstep(gw - wfe, gw + wfe, ee);
  float plate = 1.0 - seamK * (1.0 - plateSeam);

  float depth = max(gw - ee, 0.0);
  float spill = (0.15 + 0.5 * o) * smoothstep(0.25, 0.7, n2) * exp(-depth / 0.03) * seamK;

  float vPlate = 0.0;
  if (plate > 0.01) {
    float th = TAU * hash21(vec2(fi, 2.9));
    vec2 dP = vec2(cos(th), sin(th));
    vec2 pP = vec2(-dP.y, dP.x);
    vec2 rel = pw - sb;
    vec2 lc = vec2(dot(rel, dP), dot(rel, pP));
    vec2 off = hash22(vec2(fi, 12.3)) * 40.0 + jb * 0.2;
    float side = (dot(Ld, pP) >= 0.0) ? 1.0 : -1.0;

    // near-parallel crease stripes with a warped phase: long lobes, no closed loops
    float nm = vnoise(lc * vec2(1.3, 3.2) + off * 0.5);
    // low-frequency spacing variation so the stripes are never evenly spaced
    float spacing = 1.0 + 1.5 * (vnoise(lc * vec2(1.6, 2.6) + off * 0.3 + 5.0) - 0.5);
    float phs = lc.y * 6.5 * spacing + 3.2 * vnoise(lc * vec2(1.3, 1.1) + off) + 1.6 * vnoise(lc * vec2(2.5, 2.2) + off * 0.7);
    float r0 = 1.0 - abs(sin(phs * 3.14159));
    float r1 = 1.0 - abs(sin((phs - 0.15 * side) * 3.14159));
    float widen = 0.05 * (1.0 - smoothstep(0.3, 0.8, s));
    float nb = vnoise(lc * vec2(3.0, 0.8) + off);
    float taperN = vnoise(lc * vec2(2.2, 0.9) + off + 9.0);
    float thr = 0.83 - widen + 0.11 * (1.0 - nm) - 0.05 * (nb - 0.5) - 0.03 * cm
              + 0.09 * (1.0 - smoothstep(0.25, 0.75, taperN));
    // only about one stripe in three carries a full dark line; the others are stippled shadow bands
    float mainK = smoothstep(0.58, 0.72, hash21(vec2(floor(phs) * 1.7 + 3.0 * fi, 9.1)));
    // width-taper noise breaks some creases along their length
    float nBreak = vnoise(vec2(lc.x * 2.4 + floor(phs) * 7.3, floor(phs) * 1.9) + off);
    float keep = smoothstep(0.12, 0.34, hash21(vec2(floor(phs) + 7.0 * fi, 3.3)));
    float crease = smoothstep(thr, thr + 0.10, r0) * smoothstep(0.34, 0.52, nb) * smoothstep(0.30, 0.48, nBreak) * keep * mainK;
    float shade = smoothstep(thr - 0.17, thr - 0.02, r1) * (1.0 - crease) * mix(0.45, 1.0, keep) * mix(1.3, 1.0, mainK) * mix(0.3, 1.0, smoothstep(0.25, 0.75, taperN));
    float fr = 1.0 - abs(2.0 * vnoise(vec2(lc.x * 2.6, lc.y * 40.0) + off * 1.3) - 1.0);
    float stri = smoothstep(0.80, 0.97, fr) * (0.3 + 0.7 * nm) * smoothstep(0.35, 0.60, nb);

    float edgeLen = max(length(S[bj] - sb), 1e-3);
    vec2 nd = (S[bj] - sb) / edgeLen;
    float facing = max(dot(nd, -Ld), 0.0);
    float edgeSh = facing * exp(-max(ee, 0.0) / 0.045) * mix(0.25, 1.0, seamK);
    // stripe patterns of neighbouring plates meet without a visible step
    float joinFade = 0.3 + 0.7 * smoothstep(0.0, 0.05, ee);
    crease *= joinFade;
    shade *= joinFade;
    stri *= joinFade;

    // density 1 (solid cream) wherever no crease or shadow term applies
    float lobeAmp = 0.6 + 0.4 * o;
    float v = 1.0;
    v -= crease * 0.85 * lobeAmp;
    v -= shade * 0.55 * lobeAmp * (1.0 - 0.6 * cm);
    v -= stri * 0.22 * (0.4 + 0.6 * o) * (1.0 - 0.7 * cm);
    v -= edgeSh * 0.28 * (1.0 - 0.6 * cm);
    v *= 1.0 - 0.20 * smoothstep(0.70, 0.92, n1) * (1.0 - 0.8 * cm);
    v *= 1.0 - 0.12 * smoothstep(0.75, 0.97, n2) * (1.0 - 0.8 * cm);
    vPlate = clamp(v, 0.0, 1.0);
  }

  float vv = plate * vPlate + (1.0 - plate) * spill;
  return mix(1.0, vv, k);
}

// Drawn structure of the closed mass in mass space: a few tapering creases that break,
// each with a stippled one-sided shadow band, plus two thin-sand patches.
// Returns a density factor, 1 = solid cream.
float closedDensity(vec2 qw, vec2 jb) {
  // x at the crease start, bottom y, top y, lean
  const vec4 CR[4] = vec4[4](
    vec4(-0.10, -0.35, 0.12, 0.16),
    vec4(0.14, -0.32, 0.15, -0.10),
    vec4(-0.26, -0.14, 0.20, 0.12),
    vec4(0.25, -0.06, 0.26, -0.22)
  );
  float dark = 0.0;
  float shade = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec4 c = CR[i];
    float along = (qw.y - c.y) / (c.z - c.y);
    if (along > -0.1 && along < 1.0) {
      float a = clamp(along, 0.0, 1.0);
      float bend = 0.10 * (vnoise(vec2(qw.y * 4.0 + jb.x, fi * 7.0 + 2.0)) - 0.5);
      float dx = qw.x - (c.x + c.w * (qw.y - c.y) + bend);
      float brk = smoothstep(0.30, 0.46, vnoise(vec2(along * 4.5 + fi * 3.7 + jb.y, fi * 2.1 + 1.0)));
      float wmax = 0.019 - 0.0027 * fi;
      float w = wmax * pow(1.0 - a, 0.6) * smoothstep(-0.1, 0.08, along) * brk;
      float line = (1.0 - smoothstep(w * 0.35, w * 1.6 + 0.002, abs(dx))) * smoothstep(0.0, 0.003, w);
      float bandW = 0.06 + 0.04 * fract(fi * 0.37 + 0.2);
      float tb = clamp((dx - w) / bandW, 0.0, 1.0);
      float band = (dx > w) ? (1.0 - tb) * (1.0 - tb) : 0.0;
      band *= (0.35 + 0.65 * (1.0 - a)) * mix(0.4, 1.0, brk) * (0.5 + 0.2 * fract(fi * 0.61 + 0.1));
      band *= smoothstep(-0.10, 0.04, along) * (1.0 - smoothstep(0.85, 1.0, along));
      dark = max(dark, line);
      shade = max(shade, band);
    }
  }
  float nP = vnoise(qw * 8.0 + vec2(3.7, 1.2) + jb);
  float nS = vnoise(qw * 55.0 + jb * 3.0);
  float patch1 = 1.0 - smoothstep(0.05, 0.10, length((qw - vec2(0.06, 0.12)) * vec2(1.0, 1.6)) + (nP - 0.5) * 0.07);
  float patch2 = 1.0 - smoothstep(0.03, 0.065, length((qw - vec2(-0.12, -0.16)) * vec2(1.4, 1.0)) + (nP - 0.5) * 0.06);
  float thin = max(patch1, patch2) * (0.28 + 0.22 * nS);
  float grainy = 0.55 + 0.9 * nS;
  return clamp((1.0 - 0.95 * dark - shade * grainy) * (1.0 - thin), 0.0, 1.0);
}

void main() {
  float shortSide = min(uResolution.x, uResolution.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / shortSide;
  float t = mod(uTime, LOOP);
  float ph = TAU * t / LOOP;
  float seedB = mod(floor(uTime * 12.0), 144.0);
  vec2 jit = hash22(vec2(seedB, 3.7)) - 0.5;

  // portrait screens: keep the structure inside generous margins
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  float fit = mix(0.90, 1.0, smoothstep(0.7, 1.25, aspect));

  // ---- timeline ----
  float u1 = clamp((t - 2.5) / 1.2, 0.0, 1.0);
  float u2 = clamp((t - 6.4) / 2.0, 0.0, 1.0);
  float u3 = clamp((t - 10.3) / 1.7, 0.0, 1.0);
  float E1 = smoothstep(0.0, 1.0, u1);
  float E2 = smoothstep(0.0, 1.0, u2);
  float E3 = smoothstep(0.0, 1.0, u3);
  float tr = sin(3.14159265 * u1) + 0.6 * sin(3.14159265 * u2) + sin(3.14159265 * u3);

  float ls = mix(LS_PEBBLE, LS_FIELD, E1);
  float E2s = smoothstep(0.0, 0.85, u2);
  ls = mix(ls, log(fit), E2s);
  ls = mix(ls, LS_PEBBLE, E3);
  float breathAmp = (1.0 - smoothstep(2.4, 3.0, t)) + smoothstep(11.4, 12.0, t);
  float s = exp(ls) * (1.0 + 0.03 * sin(TAU * t / 3.0) * breathAmp);

  float k = max(1.0 - smoothstep(0.35, 0.95, u1), smoothstep(0.02, 0.35, u2));
  float o = smoothstep(0.35, 0.95, u2) * (1.0 - smoothstep(0.0, 0.8, u3));
  float g = smoothstep(0.45, 1.0, u1) * mix(0.5, 1.0, smoothstep(3.7, 4.9, t));
  g *= mix(1.0, 0.6 * fit, E2);
  g *= 1.0 - smoothstep(0.05, 0.65, u3);

  // 1 for the small closed mass (phase A and end of T3), 0 once it swells or opens
  float cm = (1.0 - o) * (1.0 - smoothstep(-1.15, -0.55, ls));

  vec2 radial = p / max(length(p), 1e-3);
  float flowSign = (t < 6.0) ? 1.0 : -1.0;
  vec2 tOff = 0.5 * vec2(cos(ph), sin(ph));

  // ---- progressive draw-in front for the zoom out ----
  float gateK = 1.0;
  if (t > 5.0 && u2 < 1.0) {
    float rgate = mix(0.22, 1.25, smoothstep(0.0, 0.8, u2));
    float nG = vnoise(radial * 2.3 + vec2(4.0, 9.0) + 0.3 * tOff);
    float rg = length(p) * (1.0 + (nG - 0.5) * 0.6);
    float gm = 1.0 - smoothstep(rgate - 0.32, rgate + 0.03, rg);
    // creases are faintly present everywhere as soon as the sand returns
    gm = max(gm, 0.35 * smoothstep(0.08, 0.3, u2));
    gateK = mix(gm, 1.0, smoothstep(0.75, 1.0, u2));
  }

  // ---- shell mask ----
  vec2 q = p / s;
  float clos = 1.0 - o;
  float ax = mix(1.0, 0.92, clos);
  vec2 qj = q + jit * 0.0025 / max(s, 0.26);
  vec2 wq = vec2(fbm2(qj * 2.2 + tOff), fbm2(qj * 2.2 + 31.7 - tOff.yx));
  vec2 qw = qj + (wq - 0.5) * (0.26 + 0.16 * clos);
  vec2 qa = vec2(qw.x * ax, qw.y);
  float lenA = length(qa);
  vec2 dirA = qa / max(lenA, 1e-3);
  float topw = smoothstep(-0.05, 0.25, qw.y) * clos;
  float nE = fbm3(qa * 3.4 + vec2(5.2, 1.3) + 0.4 * tOff);
  float nLobe = vnoise(dirA * 1.5 + vec2(6.0, 2.5) + 0.3 * tOff);
  float nLobe2 = vnoise(dirA * 3.3 + vec2(1.3, 8.2) - 0.3 * tOff);
  float bigS = smoothstep(2.0, 3.5, s);
  // returning ink front in T2: radius in screen units eases out, so it enters the view slowly
  float bigE = 0.55 * bigS;
  if (u2 > 0.0 && u2 < 1.0) {
    float rEnd = 0.36 * fit;
    float rFront = rEnd + (3.2 - rEnd) * pow(1.0 - u2, 3.2);
    bigE = max(rFront / s - 0.36, 0.0);
  }
  float dOutq = lenA - 0.36 + (nE - 0.5) * (0.09 * (1.0 - 0.45 * cm) + 0.12 * topw) + (nLobe - 0.5) * 0.17 * (1.0 - 0.35 * cm)
              + (nLobe2 - 0.5) * 0.07 * (1.0 - 0.35 * cm) - bigE;
  float nW = vnoise(qa * 5.0 + vec2(9.1, 2.3));
  float nWL = vnoise(dirA * 2.4 + vec2(3.3, 5.5) + 0.4 * tOff);
  float frontW = smoothstep(6.4, 7.0, t) * (1.0 - E2);
  // grainy, ragged front: screen-space noise on the outline, valid from its first visible frame
  float nF1 = fbm2(p * 11.0 + vec2(3.0, 6.0) + jit * 0.6);
  float nF2 = vnoise(p * 42.0 + vec2(8.0, 2.0) + jit);
  dOutq += frontW * ((nF1 - 0.5) * 0.17 + (nF2 - 0.5) * 0.07) / s;
  float wfP = 0.003 + 0.012 * smoothstep(0.4, 0.8, nW) + 0.028 * smoothstep(0.55, 0.85, nWL) * (1.0 - 0.7 * cm)
            + 0.05 * clamp(tr, 0.0, 1.0) * nW
            + frontW * (0.05 + 0.05 * smoothstep(0.5, 0.9, nW));
  // closed mass: top edge slightly tight, lower and left edges feathered with a varied width
  float lowLeft = clamp(0.45 + 0.55 * max(1.0 - smoothstep(-0.3, 0.1, qw.y), 1.0 - smoothstep(-0.3, 0.1, qw.x)), 0.0, 1.0);
  float wClosed = 0.006 + 0.014 * smoothstep(0.35, 0.85, nWL) * smoothstep(0.2, 0.7, nW + 0.3 * nWL);
  wfP = mix(wfP * (1.0 - 0.45 * cm), mix(wfP * 0.55, wClosed, lowLeft), cm * (1.0 - topw));
  float wf = wfP / s;
  float mOut = 1.0 - smoothstep(-wf, wf, dOutq);

  // the shell density only matters inside the mask and its feather band
  float vS = 1.0;
  float ke = k * gateK;
  if (ke > 0.003 && dOutq < wf) {
    vS = shellDensity(qw, s, o, ke, ph, seedB, cm);
  }
  float dOutP = dOutq * s;
  // closed mass: the interior saturates to solid cream a little inside the edge
  float solid = cm * (1.0 - smoothstep(-0.02, -0.006, dOutP));
  vS = mix(vS, 1.0 - 0.8 * (1.0 - vS), solid);
  // drawn creases of the closed mass: they live in mass space, so they grow with the swell
  float closedK = clos * (1.0 - smoothstep(0.35, 1.15, ls)) * (t < 6.0 ? 1.0 : smoothstep(0.0, 0.5, u3));
  if (closedK > 0.003 && dOutq < wf) {
    vS *= mix(1.0, closedDensity(qw, jit), closedK);
  }
  // sand thins towards the rim, like a feathered edge
  float rimT = exp(min(dOutP, 0.0) / 0.03) * (0.3 + nE) * 0.42 * (1.0 - 0.9 * cm);
  float vShell = vS * (1.0 - clamp(rimT, 0.0, 0.7)) * mOut;

  // sparse satellite grains and crumbling tendrils outside the edge
  float nHalo = vnoise(q * 24.0 + vec2(4.4, 7.7) + jit);
  float haloW = 0.012 + 0.05 * smoothstep(0.45, 0.8, nWL);
  float halo = 0.32 * exp(-max(dOutP, 0.0) / haloW) * smoothstep(0.45, 0.78, nHalo) * (1.0 - mOut);
  halo *= 1.0 - 0.95 * cm;
  // wisps curl: the strands are bent by a second noise before they are thresholded
  float wspCurl = vnoise(qa * 5.5 + vec2(8.0, 3.0) + 0.4 * tOff) - 0.5;
  float wspN = vnoise(vec2(qa.x * 17.0 + 7.0 * wspCurl, qa.y * 2.6 + 3.0 * tOff.x + 1.6 * wspCurl) + vec2(2.2, 0.0));
  float wspBand = smoothstep(-0.02, 0.0, dOutq) * (1.0 - smoothstep(0.03, 0.17, dOutq));
  float wisp = smoothstep(0.54, 0.78, wspN) * wspBand * topw * mix(0.6, 0.85, cm);
  float vOutside = max(halo, wisp);
  vOutside *= 1.0 - smoothstep(0.40, 0.47, length(p) / fit);

  // ---- cream field texture (smudges, vignette) ----
  float sdA = 2.76 + 1.2 * (vnoise(p * 1.1 + vec2(5.0, 2.0)) - 0.5);
  vec2 sd = vec2(cos(sdA), sin(sdA));
  vec2 sp = vec2(-sd.y, sd.x);
  float sm = vnoise(vec2(dot(p, sd) * 1.6, dot(p, sp) * 9.0) + vec2(3.3, 1.1) + 0.3 * tOff);
  float smear = vnoise(p * 3.2 + vec2(7.0, 2.0));
  float smudge = 0.10 * smoothstep(0.62, 0.9, sm) + 0.05 * smoothstep(0.55, 0.9, smear);
  float vig = 0.07 * smoothstep(0.45, 1.2, length(p));
  float field = (1.0 - smudge * (1.0 - 0.75 * k)) * (1.0 - vig);

  float v = max(vShell * field, vOutside);

  // ---- dark amoeba ----
  float inkLock = 0.0;
  float lightA = 0.0;
  vec2 lightP = vec2(0.0);
  if (g > 0.02) {
    float bf = smoothstep(3.6, 4.5, t) * (1.0 - smoothstep(6.4, 8.0, t));
    float cAmp = 0.035 + 0.05 * bf;
    cAmp *= 1.0 - smoothstep(0.1, 0.8, u3);
    vec2 cD = cAmp * vec2(sin(ph * 2.0 + 0.7), 0.8 * cos(ph * 3.0));
    float rForm = 0.2 * g;
    vec2 pu = (p - cD) / rForm;
    lightP = cD + vec2(-0.14, 0.18) * rForm;
    // seed: an irregular elongated smudge that grows into the full form
    float seedK = 1.0 - smoothstep(0.05, 0.5, g);
    vec2 puR = vec2(0.82 * pu.x + 0.57 * pu.y, -0.57 * pu.x + 0.82 * pu.y);
    pu = mix(pu, vec2(puR.x / 2.6, puR.y * 1.25), seedK);
    if (length(pu) < 2.6 + 4.0 * seedK) {
      vec2 wd = vec2(fbm2(pu * 1.3 + tOff * 1.2 + 4.0), fbm2(pu * 1.3 + 19.0 - tOff.yx));
      vec2 pud = pu + (wd - 0.5) * 0.5;
      float d = darkSDF(pud, ph);
      float nLo = vnoise(pu * 2.4 + tOff * 0.8 + 5.0);
      float nR = fbm2(pu * 7.0 + jit * 0.8 + 8.0);
      vec2 dirU = pu / max(length(pu), 1e-3);
      float trail = smoothstep(-0.2, 0.7, dot(dirU, normalize(vec2(-0.75, -0.35))));
      d += (nLo - 0.5) * 0.4 + (nR - 0.5) * mix(0.16, 0.26, trail);
      float dW = d * rForm;
      float far = smoothstep(0.9, 1.5, length(pu));
      // feather width varies along the outline: tight stretches next to loose ones
      float nEd = vnoise(dirU * 2.2 + vec2(7.0, 3.0) + 0.3 * tOff);
      float looseK = smoothstep(0.42, 0.72, nEd);
      float wdw = 0.004 + 0.026 * looseK * (1.0 - 0.5 * seedK) + 0.008 * smoothstep(0.4, 0.8, nR) * (0.4 + looseK)
                + 0.012 * far * (0.5 + 0.5 * trail) + 0.02 * clamp(tr, 0.0, 1.0) * nR;
      float Dm = 1.0 - smoothstep(-wdw, wdw, dW);

      // fuzzy grainy rim, stippled and clumped
      float outside = step(0.0, dW);
      float clump = 0.4 + 0.9 * vnoise(p * 48.0 + 3.0 + jit);
      float rimGrain = 0.34 * exp(-max(dW, 0.0) / mix(0.01, 0.034, looseK)) * clump * mix(0.6, 1.0, looseK) * (1.0 - 0.85 * seedK);
      // fine wisps trailing behind the form
      float nWd = vnoise(dirU * 7.0 + vec2(1.0, 6.0) + 0.5 * tOff);
      float nWd2 = vnoise(pu * 3.0 + 13.0);
      float wispD = smoothstep(0.56, 0.82, nWd) * smoothstep(0.30, 0.65, nWd2) * trail
                  * exp(-max(dW, 0.0) / 0.045) * 0.75 * (1.0 - seedK);
      // 2-3 fine tendrils: noise stretched along the drift direction, only near the edge
      vec2 dT = vec2(-0.906, -0.423);
      vec2 tl = vec2(dot(pu, dT), dot(pu, vec2(-dT.y, dT.x)));
      float nT1 = vnoise(vec2(tl.x * 0.9, tl.y * 5.5) + vec2(2.0, 11.0) + 0.4 * tOff);
      float nT2 = vnoise(vec2(tl.x * 1.6, tl.y * 11.0) + vec2(5.0, 1.0) + jit * 0.3);
      float tendril = smoothstep(0.64, 0.80, nT1) * smoothstep(0.34, 0.6, nT2) * trail
                    * exp(-max(dW, 0.0) / 0.07) * 0.75 * (1.0 - seedK);
      wispD = max(wispD, tendril);
      // one-sided shadow ring where the dark form meets the structure
      float ring = o * smoothstep(0.0, 0.02, dW) * (1.0 - smoothstep(0.035, 0.12, dW))
                 * smoothstep(-0.1, 0.7, dot(dirU, vec2(0.55, -0.83))) * (0.5 + nR);

      v *= 1.0 - clamp(rimGrain * outside + wispD * outside + 0.45 * ring, 0.0, 1.0);
      v *= 1.0 - Dm;
      inkLock = Dm;
    }
    lightA = smoothstep(0.55, 1.0, u1) * (1.0 - smoothstep(0.0, 0.6, u3));
  }
  if (lightA > 0.0 && length(p - lightP) < 0.09) {
    vec2 rl = p - lightP;
    float rlLen = max(length(rl), 1e-4);
    // outline perturbed by a low-frequency noise of the direction plus a finer grain noise
    float nL1 = vnoise(rl / rlLen * 1.7 + vec2(5.0, 9.0) + 0.5 * tOff);
    float nL2 = vnoise(rl * 520.0 + vec2(2.0, 4.0) + jit);
    float rad = 0.012 * (1.0 + 0.08 * sin(ph * 12.0)) * (0.8 + 0.2 * min(g, 1.0));
    float nL3 = fbm2(rl * 150.0 + vec2(6.0, 2.0) + 0.5 * tOff);
    vec2 rlS = vec2(rl.x * 0.84 + rl.y * 0.2, rl.y * 1.12 - rl.x * 0.15);
    float dl = length(rlS) * (1.0 + 0.8 * (nL1 - 0.5) + 0.7 * (nL3 - 0.5) + 0.25 * (nL2 - 0.5));
    float vL = (1.0 - smoothstep(rad * 0.4, rad * 1.25, dl)) * lightA;
    v = max(v, vL);
  }
  v = clamp(v, 0.0, 1.0);

  // ---- stipple ----
  vec2 cell = floor(gl_FragCoord.xy / (1.25 * uPixelRatio));
  float flyAmt = clamp(tr, 0.0, 1.0) * 5.0 * smoothstep(0.0, 0.05, length(p));
  vec2 cellS = cell + floor(radial * flowSign * flyAmt * hash21(cell * 0.37 + 11.0));
  vec2 sv = vec2(seedB * 1.37, seedB * 0.71);
  float h = hash21(cellS + sv);
  float hc = hash21(floor(cellS / 2.5) + sv * 1.9 + 101.0);
  float hm = h * 0.72 + hc * 0.28;
  float grain = (v > 0.0) ? smoothstep(hm - 0.07, hm + 0.07, v * 1.04) * smoothstep(0.0, 0.06, v) : 0.0;
  float c = mix(grain, 1.0, smoothstep(0.93, 0.985, v));
  c = mix(c, v, 0.05);

  vec3 inkCol = vec3(0.043, 0.039, 0.035);
  vec3 creamCol = vec3(0.914, 0.890, 0.827);
  float mot = vnoise(mat2(0.8, -0.6, 0.6, 0.8) * p * 5.0 + vec2(2.0, 5.0) + 0.5 * tOff);
  float mot2 = vnoise(mat2(0.6, 0.8, -0.8, 0.6) * p * 17.0 + vec2(8.0, 1.0));
  // mottle stays within 2/255; the interior of the dark form is uniform ink
  float inkVar = (0.07 * (mot - 0.5) + 0.04 * (mot2 - 0.5)) * (1.0 - inkLock);
  vec3 inkM = inkCol * (0.96 + inkVar);
  vec3 creamM = creamCol * (0.9905 + 0.0085 * mot);
  vec3 col = mix(inkM, creamM, c);
  // per-grain-cell dither of about +-1.5/255 breaks up 8-bit contour lines
  col += (hash21(cell * 1.7 + sv + 211.0) - 0.5) * (3.0 / 255.0);
  gl_FragColor = vec4(col, 1.0);
}
`;
