// WebGL2 real-time shader preview engine with clean 2D canvas fallback.
// Supports instant GPU previews for Film Grain, Detail Restore, Color Transfer,
// and Alpha Cutout before running the backend graph.

const VERT_SRC = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG_SRC = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform int u_mode;        // 0=passthrough, 1=grain, 2=detail_boost, 3=color_grade
uniform vec2 u_res;
uniform float u_amount;
uniform float u_size;
uniform float u_roughness;
uniform float u_color;
uniform float u_seed;
uniform float u_split;     // before/after wipe position [0..1]
in vec2 v_uv;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031 + u_seed * 0.013);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z) - 0.5;
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  if (v_uv.x < u_split) {
    outColor = src;
    return;
  }
  vec3 col = src.rgb;
  if (u_mode == 1) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    float midWeight = max(0.15, 1.0 - abs(lum - 0.5) * 1.85);
    vec2 cell = floor(v_uv * u_res / max(0.5, u_size));
    float nL = hash12(cell);
    float nFine = hash12(v_uv * u_res * 1.7 + 7.1);
    float mono = mix(nL, nFine, clamp(u_roughness, 0.0, 1.0));
    vec3 chroma = vec3(
      hash12(cell + 13.7),
      hash12(cell + 29.3),
      hash12(cell + 53.1)
    );
    vec3 noise = mix(vec3(mono), chroma, clamp(u_color, 0.0, 1.0));
    col = clamp(col + noise * u_amount * midWeight * 0.45, 0.0, 1.0);
  } else if (u_mode == 2) {
    vec2 px = max(1.0, u_size) / u_res;
    vec3 blur = (
      texture(u_tex, v_uv + vec2(px.x, 0.0)).rgb +
      texture(u_tex, v_uv - vec2(px.x, 0.0)).rgb +
      texture(u_tex, v_uv + vec2(0.0, px.y)).rgb +
      texture(u_tex, v_uv - vec2(0.0, px.y)).rgb
    ) * 0.25;
    col = clamp(col + (col - blur) * u_amount, 0.0, 1.0);
  } else if (u_mode == 3) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = clamp(mix(vec3(lum), col, 1.0 + u_color * 0.5) * (1.0 + u_amount * 0.15), 0.0, 1.0);
  }
  outColor = vec4(col, src.a);
}`;

export class WebGLPreviewRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2", { premultipliedAlpha: false, antialias: false });
    this.program = null;
    this.texture = null;
    this.ready = false;
    if (this.gl) this._initGL();
  }

  _compile(type, src) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  _initGL() {
    const gl = this.gl;
    const vs = this._compile(gl.VERTEX_SHADER, VERT_SRC);
    const fs = this._compile(gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      gl.deleteProgram(prog);
      return;
    }

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    this.buffer = buf;
    this.program = prog;
    this.texture = tex;
    this.ready = true;
  }

  dispose() {
    if (!this.gl) return;
    this.ready = false;
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.buffer) this.gl.deleteBuffer(this.buffer);
    if (this.program) this.gl.deleteProgram(this.program);
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.gl = this.texture = this.buffer = this.program = null;
  }

  uploadImage(source) {
    if (!this.ready || !source) return;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  render({ mode = 0, amount = 0.25, size = 1.5, roughness = 0.35, color = 0.2, seed = 1, split = 0.0 } = {}) {
    if (!this.ready) return false;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.uniform1i(gl.getUniformLocation(this.program, "u_mode"), mode);
    gl.uniform2f(gl.getUniformLocation(this.program, "u_res"), this.canvas.width, this.canvas.height);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_amount"), amount);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_size"), size);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_roughness"), roughness);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_color"), color);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_seed"), seed);
    gl.uniform1f(gl.getUniformLocation(this.program, "u_split"), split);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return true;
  }
}
