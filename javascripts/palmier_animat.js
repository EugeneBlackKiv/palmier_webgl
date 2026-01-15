import { mat4 } from 'https://wgpu-matrix.org/dist/3.x/wgpu-matrix.module.js'

export class PalmierAnimat extends HTMLElement {
  constructor() {
    super()
    this.attachShadow({ mode: 'open' })
    this.shadowRoot.innerHTML = `
      <canvas width="804" height="804" id="gl-canvas"></canvas>
    `
  }

  connectedCallback() {
    this.main().catch((err) => console.error('Eroare critică Palmier:', err))
  }

  // --- HELPER COMPILARE ---
  createShader(gl, type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source.trim())
    gl.compileShader(shader)

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const msg = gl.getShaderInfoLog(shader)
      gl.deleteShader(shader)
      throw new Error(
        `Eroare compilare ${type === gl.VERTEX_SHADER ? 'VERTEX' : 'FRAGMENT'}: ${msg}`
      )
    }
    return shader
  }

  async loadTexture(gl, url, unit) {
    const response = await fetch(url)
    const blob = await response.blob()
    const source = await createImageBitmap(blob)
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR
    )
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  createGrid(size) {
    const vertices = [],
      indices = []
    for (let y = 0; y <= size; y++) {
      for (let x = 0; x <= size; x++) {
        vertices.push(
          (x / size) * 2 - 1,
          (y / size) * 2 - 1,
          x / size,
          1 - y / size
        )
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const r1 = y * (size + 1),
          r2 = (y + 1) * (size + 1)
        indices.push(r1 + x, r1 + x + 1, r2 + x, r1 + x + 1, r2 + x + 1, r2 + x)
      }
    }
    return { v: new Float32Array(vertices), i: new Uint16Array(indices) }
  }

  async main() {
    const canvas = this.shadowRoot.getElementById('gl-canvas')
    const gl = canvas.getContext('webgl2', { alpha: true })
    if (!gl) return

    // --- SHADERE ---
    const vs = `#version 300 es
      precision highp float;
      layout(location = 0) in vec2 pos;
      layout(location = 1) in vec2 uv;
      uniform mat4 uProj;
      uniform float uTime;
      uniform sampler2D tMask1;
      uniform sampler2D tMask2;
      uniform sampler2D tMask3;
      out vec2 vUv;
      void main() {
        float m1 = texture(tMask1, uv).r;
        float m2 = texture(tMask2, uv).r;
        float m3 = texture(tMask3, uv).r;
        float wL = sin(uTime * 0.2 + pos.y * 1.2) * 0.1 * m2;
        float wS = sin(uTime * 3.0 + pos.y * 1.2) * 0.01 * m1;
        float wLeaf = sin(uTime * 1.8 + pos.y * 1.2) * 0.02 * m3;
        vec2 p = vec2(pos.x + wL + wS + (wLeaf * 0.3), pos.y + wLeaf);
        gl_Position = uProj * vec4(p, 0.0, 1.0);
        vUv = uv;
      }`

    const fs = `#version 300 es
      precision highp float;
      in vec2 vUv;
      uniform sampler2D tCol;
      out vec4 color;
      void main() {
        color = texture(tCol, vUv);
      }`

    // --- INIȚIALIZARE PROGRAM ---
    const program = gl.createProgram()
    const vShader = this.createShader(gl, gl.VERTEX_SHADER, vs)
    const fShader = this.createShader(gl, gl.FRAGMENT_SHADER, fs)

    gl.attachShader(program, vShader)
    gl.attachShader(program, fShader)
    gl.linkProgram(program)

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program))
    }
    gl.useProgram(program)

    // --- GEOMETRIE ---
    const grid = this.createGrid(120)
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)

    const vbo = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo)
    gl.bufferData(gl.ARRAY_BUFFER, grid.v, gl.STATIC_DRAW)

    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8)

    const ebo = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.i, gl.STATIC_DRAW)

    // --- TEXTURI ---
    await Promise.all([
      this.loadTexture(gl, './images/palm.webp', 0),
      this.loadTexture(gl, './images/palm-mask.webp', 1),
      this.loadTexture(gl, './images/palm-mask-large.webp', 2),
      this.loadTexture(gl, './images/palm-mask-leaf.webp', 3),
    ])

    // --- UNIFORMS ---
    const uProjLoc = gl.getUniformLocation(program, 'uProj')
    const uTimeLoc = gl.getUniformLocation(program, 'uTime')
    gl.uniform1i(gl.getUniformLocation(program, 'tCol'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'tMask1'), 1)
    gl.uniform1i(gl.getUniformLocation(program, 'tMask2'), 2)
    gl.uniform1i(gl.getUniformLocation(program, 'tMask3'), 3)

    const projMat = mat4.ortho(-1, 1, -1, 1, -1, 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

    const render = (time) => {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniformMatrix4fv(uProjLoc, false, projMat)
      gl.uniform1f(uTimeLoc, time / 1000)
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, grid.i.length, gl.UNSIGNED_SHORT, 0)
      requestAnimationFrame(render)
    }
    render(0)
  }
}
customElements.define('palmier-animat', PalmierAnimat)
