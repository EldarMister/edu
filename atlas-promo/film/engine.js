// Рисует кадр ролика: плоские части экрана в объёме. Каждый кадр — среднее многих проб: пробы разнесены во времени (смазка
// движения), по диафрагме (глубина резкости) и внутри пикселя (гладкие края).
export const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; };
export const move = (x, y, z = 0) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export const size = (s, sy = s, sz = s) => new Float32Array([s, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, 0, 1]);
const rad = Math.PI / 180;
export const rotX = (d) => { const c = Math.cos(d * rad), s = Math.sin(d * rad); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
export const rotY = (d) => { const c = Math.cos(d * rad), s = Math.sin(d * rad); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
export const rotZ = (d) => { const c = Math.cos(d * rad), s = Math.sin(d * rad); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); };
export const all = (...m) => m.reduce(mul);

const VERT = `#version 300 es
in vec2 corner;
uniform mat4 m; uniform vec4 box; uniform float z, pad, far, focus; uniform vec2 view, lens, shake, blur; uniform vec4 uv;
out vec2 p, t; out vec3 w3;
void main() {
  vec2 half_ = box.zw * .5 + pad;
  p = corner * half_;
  t = mix(uv.xy, uv.zw, p / max(box.zw, vec2(.001)) + .5);
  vec4 q = m * vec4(box.xy + p, z, 1.);
  q.xy += blur;
  w3 = q.xyz;
  float d = far - q.z;
  // Точка смотрит из разных мест объектива; плоскость фокуса при этом стоит на месте.
  vec2 s = lens * far * (d / (far - focus) - 1.) + q.xy * far + shake * d;
  gl_Position = vec4(s / (view * .5) * vec2(1., -1.), 0., d);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 p, t; in vec3 w3; out vec4 o;
uniform vec4 box, color, color2; uniform float radius, alpha, soft, line, z; uniform int mode; uniform sampler2D tex; uniform vec3 paper; uniform vec4 wipe;
float sd(vec2 q, vec2 b, float r) { vec2 d = abs(q) - b + r; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - r; }
void main() {
  vec2 b = box.zw * .5; float r = min(radius, min(b.x, b.y)); float d = sd(p, b, r); float aa = max(fwidth(d), .0001) * .75;
  float cover = 1. - smoothstep(-aa, aa, d);
  vec4 c = color;
  if (mode == 1) { c = texture(tex, t, -.7) * color; }
  else if (mode == 2) { float k = clamp(.5 - d / (soft * 2.), 0., 1.); cover = k * k * (3. - 2. * k); }
  else if (mode == 3) { vec3 x = texture(tex, t, -.7).rgb; float dark = dot(paper, vec3(1.)); float a = dark > 1.5 ? 1. - min(x.r, min(x.g, x.b)) : clamp((max(x.r, max(x.g, x.b)) - paper.r) / (1. - paper.r), 0., 1.); c = vec4((dark > 1.5 ? vec3(0.) : vec3(1.)) * a, a); }
  else if (mode == 4) { cover = 1. - smoothstep(-aa, aa, abs(d + line * .5) - line * .5); if (soft > 0.) cover *= 1.; }
  else if (mode == 5) {
    // Боковина корпуса: светлее там, где край повёрнут к свету.
    vec2 e = vec2(.5, 0.); vec2 n = normalize(vec2(sd(p + e.xy, b, r) - sd(p - e.xy, b, r), sd(p + e.yx, b, r) - sd(p - e.yx, b, r)) + 1e-5);
    float l = pow(clamp(dot(n, normalize(vec2(-.45, -.9))) * .5 + .5, 0., 1.), 1.6); float back = pow(clamp(dot(n, normalize(vec2(.9, .4))), 0., 1.), 6.);
    c = vec4(mix(color.rgb, color2.rgb, clamp(l + back * .55, 0., 1.)), 1.);
  }
  else if (mode == 6) { float k = length(p / b); c = color * pow(clamp(1. - k, 0., 1.), 2.2); cover = 1.; }
  else if (mode == 7) { vec3 x = texture(tex, t, -.7).rgb; float a = 1. - min(x.r, min(x.g, x.b)); c = vec4(x - (1. - a), a); } // цветной знак без белого фона
  // Граница, которой новый экран сменяет старый: круг растёт из точки.
  if (wipe.w > .5) { float dd = length(p - wipe.xy) - wipe.z; float a2 = max(fwidth(dd), .0001); cover *= 1. - smoothstep(-a2, a2, dd); }
  o = c * cover * alpha;
}`;
const FULL = `#version 300 es
in vec2 corner; out vec2 t; void main() { t = corner * .5 + .5; gl_Position = vec4(corner, 0., 1.); }`;
const ADD = `#version 300 es
precision highp float; in vec2 t; out vec4 o; uniform sampler2D tex; uniform float k; void main() { o = vec4(pow(texture(tex, t).rgb, vec3(2.2)) * k, 1.); }`;
const LAST = `#version 300 es
precision highp float; in vec2 t; out vec4 o; uniform sampler2D tex; uniform float seed, fade;
float h(vec2 q) { vec3 a = fract(vec3(q.xyx) * .1031 + seed); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
void main() { vec3 c = pow(texture(tex, t).rgb, vec3(1. / 2.2)) * fade; float n = h(gl_FragCoord.xy) + h(gl_FragCoord.xy + 17.3) - 1.; o = vec4(c + n * 1.3 / 255., 1.); }`;

export function engine(canvas, W, H) {
  canvas.width = W; canvas.height = H;
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('Нет точных буферов');
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const program = (v, f) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'corner'); gl.linkProgram(p);
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const { name } = gl.getActiveUniform(p, i); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const main = program(VERT, FRAG), add = program(FULL, ADD), last = program(FULL, LAST);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const target = (inner, type) => {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, inner, W, H, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb };
  };
  const one = target(gl.RGBA8, gl.UNSIGNED_BYTE), sum = target(gl.RGBA16F, gl.HALF_FLOAT);
  gl.enable(gl.BLEND);

  function texture() {
    const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return { tex, fill(image) {
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
    } };
  }

  const I = move(0, 0, 0);
  function quad(q, far, focus, lens, shake, blurAt) {
    const { u } = main; const a = q.alpha ?? 1; if (a <= 0.001) return;
    const mode = { solid: 0, image: 1, shadow: 2, ink: 3, ring: 4, edge: 5, light: 6, gold: 7 }[q.mode ?? (q.tex ? 'image' : 'solid')];
    gl.uniformMatrix4fv(u.m, false, q.m ?? I);
    gl.uniform4f(u.box, q.x, q.y, q.w, q.h);
    gl.uniform1f(u.z, q.z ?? 0); gl.uniform1f(u.radius, q.r ?? 0); gl.uniform1f(u.alpha, a);
    gl.uniform1f(u.soft, q.soft ?? 0); gl.uniform1f(u.line, q.line ?? 0); gl.uniform1i(u.mode, mode);
    gl.uniform1f(u.pad, mode === 2 ? (q.soft ?? 0) * 1.2 : mode === 6 ? 0 : 1.5);
    const c = q.color ?? [1, 1, 1, 1]; const ca = c[3] ?? 1; gl.uniform4f(u.color, c[0] * ca, c[1] * ca, c[2] * ca, ca);
    const c2 = q.color2 ?? c; gl.uniform4f(u.color2, c2[0], c2[1], c2[2], 1);
    gl.uniform4f(u.uv, ...(q.uv ?? [0, 0, 1, 1])); gl.uniform3f(u.paper, ...(q.paper ?? [1, 1, 1]));
    gl.uniform4f(u.wipe, ...(q.wipe ? [...q.wipe, 1] : [0, 0, 0, 0]));
    const b = q.blur ?? 0; gl.uniform2f(u.blur, blurAt[0] * b, blurAt[1] * b);
    gl.bindTexture(gl.TEXTURE_2D, q.tex?.tex ?? null);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** `scene(t)` — что в кадре в этот миг: { quads, back, focus, aperture, fade }. */
  function frame(scene, t, { samples, shutter = 0.5, fps, seed = 0 }) {
    gl.viewport(0, 0, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sum.fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    let fade = 1;
    const part = (s, k, o = 0) => (s * k + o) % 1; const TAU = Math.PI * 2; // равномерные, но не повторяющиеся точки
    for (let s = 0; s < samples; s++) {
      const at = t + ((s + 0.5) / samples - 0.5) * (shutter / fps);
      const f = scene(at, t); fade = f.fade ?? 1;
      const rr = Math.sqrt(part(s, 0.7548776662, 0.5)), ar = part(s, 0.5698402909, 0.5) * TAU;
      const rk = Math.sqrt(part(s, 0.8191725134, 0.3)), ak = part(s, 0.6710436067, 0.7) * TAU;
      const lens = [Math.cos(ar) * rr * (f.aperture ?? 0), Math.sin(ar) * rr * (f.aperture ?? 0)];
      const blurAt = [Math.cos(ak) * rk, Math.sin(ak) * rk];
      const shake = [part(s, 0.5497004779, 0.2) - 0.5, part(s, 0.3247179572, 0.6) - 0.5];
      gl.bindFramebuffer(gl.FRAMEBUFFER, one.fb);
      const b = f.back ?? [0, 0, 0]; gl.clearColor(b[0], b[1], b[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(main.p); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const far = f.far ?? 2600; const z = f.zoom ?? 1;
      gl.uniform2f(main.u.view, W / z, H / z); gl.uniform1f(main.u.far, far); gl.uniform1f(main.u.focus, f.focus ?? 0);
      gl.uniform2f(main.u.lens, ...lens); gl.uniform2f(main.u.shake, shake[0] / z, shake[1] / z);
      for (const q of f.quads) quad(q, far, f.focus ?? 0, lens, shake, blurAt);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sum.fb); gl.useProgram(add.p); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindTexture(gl.TEXTURE_2D, one.tex); gl.uniform1f(add.u.k, 1 / samples); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(last.p); gl.blendFunc(gl.ONE, gl.ZERO);
    gl.bindTexture(gl.TEXTURE_2D, sum.tex); gl.uniform1f(last.u.seed, (seed % 97) * 0.0137); gl.uniform1f(last.u.fade, fade);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  const out = new Uint8Array(W * H * 4);
  const pixels = () => { gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out); return out; };
  return { gl, texture, frame, pixels };
}
