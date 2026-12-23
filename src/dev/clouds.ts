// أداة تطوير فقط: بترسم سحاب ركامي بمحاكاة حجمه (ray marching) على كارت الشاشة، وتحفظه صورة واحدة خفيفة.
// اللعبة نفسها بتستخدم الصورة بس (public/assets/world/clouds.webp)، فالموبايل ما بيحسبش أي حاجة من دي.
// التشغيل: من صفحة السيرفر المحلي: (await import('/src/dev/clouds.ts')).makeClouds(3072, 768, true)
// الصورة: نص قبة السما اللي قدامنا. العرض = 180 درجة، والارتفاع من الأفق لـ 60 درجة.
// أحمر/أزرق = الإضاءة على السحابة، أخضر = كثافتها (الألوان الحقيقية بتيجي من وقت اليوم في Game.ts)

const FRAG = `#version 300 es
precision highp float;
uniform vec2 res;
uniform vec2 offset;
uniform float seed;
out vec4 o;
const float PI = 3.14159265;
const float H0 = 0.62;
const float H1 = 2.15;
const vec3 SUN = normalize(vec3(-0.78, 0.6, 0.12));

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// كور متلاصقة: هي اللي بتدي شكل القرنبيط بتاع السحاب الركامي
float puffs(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  float d = 1.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 g = vec3(x, y, z);
    vec3 r = g + hash3(i + g) - f;
    d = min(d, dot(r, r));
  }
  return 1.0 - sqrt(d);
}
float fbm(vec3 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s / 0.9375;
}
float cover(vec2 q) {
  float n = fbm(vec3(q * 0.98, seed));
  float big = noise(vec3(q * 0.27, seed + 9.0));
  // فوق راسنا مباشرة السما مفتوحة، فبنشوف السحاب من جنبه مش من بطنه
  float over = 1.0 - smoothstep(1.1, 2.6, length(q));
  return smoothstep(0.4, 0.8, n + (big - 0.5) * 0.34 - over * 0.4);
}
float density(vec3 p, bool fine) {
  float h = (p.y - H0) / (H1 - H0);
  if (h < 0.0 || h > 1.0) return 0.0;
  float c = cover(p.xz);
  // قبة مدوّرة ارتفاعها من قوة السحابة في المكان ده، وعليها كور كبيرة فوسط فصغيرة
  float d = c * 1.15 - 0.42 - 1.05 * pow(h, 1.25);
  if (d < -0.62) return 0.0;
  vec3 q = p + 0.12 * vec3(noise(p * 2.3), noise(p * 2.3 + 11.0), noise(p * 2.3 + 23.0));
  d += (puffs(q * 2.0 + seed) - 0.42) * 0.8;
  if (d < -0.34) return 0.0;
  d += (puffs(q * 4.7 + seed) - 0.45) * 0.42;
  if (d < -0.16) return 0.0;
  if (fine) {
    d += (puffs(q * 10.5) - 0.45) * 0.21;
    d += (puffs(q * 22.0) - 0.45) * 0.11 + (puffs(q * 44.0) - 0.45) * 0.05;
  }
  // قاعدة شبه مفرودة وأطرافها مهلهلة
  d *= smoothstep(0.0, 0.05 + 0.05 * noise(p * 3.0), h);
  return clamp(d * 8.0, 0.0, 1.0);
}
float toSun(vec3 p) {
  float t = 0.0, s = 0.06;
  for (int i = 0; i < 6; i++) { p += SUN * s; t += density(p, i < 3) * s; s *= 1.55; }
  return t;
}
void main() {
  vec2 uv = (gl_FragCoord.xy + offset) / res;
  float az = (uv.x - 0.5) * PI;
  float el = max(uv.y * PI / 3.0, 0.012);
  vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  // تكوّر الأرض: السحاب البعيد ينزل ناحية الأفق
  float bend = 0.03;
  float t0 = H0 / (d.y + bend), t1 = min(H1 / (d.y + bend), t0 + 12.0);
  float jitter = hash(vec3(gl_FragCoord.xy + offset, 7.0));
  const int N = 220;
  float dt = (t1 - t0) / float(N), t = t0 + dt * jitter;
  float T = 1.0, L = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = d * t;
    p.y += bend * t;
    float dn = density(p, true);
    if (dn > 0.002) {
      float ext = dn * 20.0;
      float sh = toSun(p);
      float h = (p.y - H0) / (H1 - H0);
      float beam = exp(-sh * 9.0) * 0.76 + exp(-sh * 1.9) * 0.24;
      float powder = 1.0 - 0.55 * exp(-dn * 5.0);
      float ambient = 0.14 + 0.3 * smoothstep(0.0, 0.55, h);
      float li = beam * powder * 0.95 + ambient;
      float a = 1.0 - exp(-ext * dt);
      L += T * a * li;
      T *= 1.0 - a;
      if (T < 0.01) { T = 0.0; break; }
    }
    t += dt;
  }
  float A = 1.0 - T;
  float light = A > 0.001 ? L / A : 0.0;
  // خيوط سحاب عالي خفيفة (سمحاق)
  vec3 hi = d * (6.0 / (d.y + 0.06));
  vec2 q = hi.xz * vec2(0.1, 0.26);
  float w = fbm(vec3(q + fbm(vec3(q * 1.7, 3.0)) * 1.1, seed + 40.0));
  float cirrus = smoothstep(0.52, 0.95, w) * 0.42 * smoothstep(0.03, 0.25, uv.y);
  float A2 = A + cirrus * (1.0 - A);
  light = A2 > 0.001 ? (light * A + 0.92 * cirrus * (1.0 - A)) / A2 : 0.9;
  // السحاب البعيد يدوب في ضباب الأفق، وآخر الصورة من فوق يختفي بهدوء
  A2 *= smoothstep(0.0, 0.05, uv.y) * (1.0 - smoothstep(0.9, 1.0, uv.y));
  o = vec4(clamp(light, 0.0, 1.0), clamp(A2, 0.0, 1.0), clamp(light, 0.0, 1.0), 1.0);
}`

export async function makeClouds(w: number, h: number, save: boolean, seed = 3): Promise<{ canvas: HTMLCanvasElement; kb: number }> {
  const T = 128 // مربعات صغيرة عشان كارت الشاشة ما يعلّقش
  const c = document.createElement('canvas')
  c.width = c.height = T
  const gl = c.getContext('webgl2', { preserveDrawingBuffer: true })!
  const sh = (type: number, src: string): WebGLShader => {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    return s
  }
  const pr = gl.createProgram()!
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0,1);}'))
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FRAG))
  gl.linkProgram(pr)
  gl.useProgram(pr)
  const u = (n: string): WebGLUniformLocation | null => gl.getUniformLocation(pr, n)
  gl.uniform2f(u('res'), w, h)
  gl.uniform1f(u('seed'), seed)
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const g = out.getContext('2d')!
  for (let y = 0; y < h; y += T)
    for (let x = 0; x < w; x += T) {
      gl.uniform2f(u('offset'), x, y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.finish()
      g.drawImage(c, x, h - y - T)
      if (x % (T * 4) === 0) await new Promise((r) => setTimeout(r))
    }
  const blob = await new Promise<Blob>((r) => out.toBlob((b) => r(b!), 'image/webp', 0.86))
  if (save) await fetch('/__save?path=assets/world/clouds.webp', { method: 'POST', body: blob })
  return { canvas: out, kb: Math.round(blob.size / 1024) }
}

/** معاينة: الصورة ملوّنة على سما زرقا */
export function preview(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = src.width
  c.height = src.height
  const g = c.getContext('2d')!
  const s = src.getContext('2d')!.getImageData(0, 0, c.width, c.height)
  const d = g.createImageData(c.width, c.height)
  for (let i = 0; i < s.data.length; i += 4) {
    const y = 1 - Math.floor(i / 4 / c.width) / c.height
    const [l, a] = [s.data[i] / 255, s.data[i + 1] / 255]
    const sky = [205 - 145 * Math.min(1, y * 1.5), 228 - 95 * Math.min(1, y * 1.5), 246 - 26 * y]
    const cl = [150 + 105 * l, 166 + 89 * l, 192 + 63 * l]
    for (let k = 0; k < 3; k++) d.data[i + k] = sky[k] * (1 - a) + cl[k] * a
    d.data[i + 3] = 255
  }
  g.putImageData(d, 0, 0)
  return c
}
