// @ts-nocheck
import { Filter, GlProgram, GpuProgram, Matrix, TextureMatrix, UniformGroup, type FilterSystem, type RenderSurface, type Sprite, type Texture } from 'pixi.js';

// Clipping by the picture of another sprite, as Pixi's MaskFilter does, plus an inset: the mask is shrunk by
// some pixels (an erosion: the least alpha of a ring of samples), so a light clipped to a drawing stays off its
// outline and its soft halo, which are part of the drawing's alpha too.

const vertex = `in vec2 aPosition;
out vec2 vTextureCoord;
out vec2 vMaskCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
uniform mat3 uFilterMatrix;

void main(void)
{
    vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
    position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
    position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
    gl_Position = vec4(position, 0.0, 1.0);
    vTextureCoord = aPosition * (uOutputFrame.zw * uInputSize.zw);
    vMaskCoord = (uFilterMatrix * vec3(vTextureCoord, 1.0)).xy;
}
`;

const fragment = `in vec2 vMaskCoord;
in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform sampler2D uMaskTexture;
uniform vec4 uMaskClamp;
uniform vec2 uInset;
out vec4 finalColor;

float maskAt(vec2 p)
{
    float inside = step(3.5, step(uMaskClamp.x, p.x) + step(uMaskClamp.y, p.y) + step(p.x, uMaskClamp.z) + step(p.y, uMaskClamp.w));
    return texture(uMaskTexture, p).a * inside;
}

void main(void)
{
    float a = maskAt(vMaskCoord);
    for (int i = 0; i < 12; i++) {
        float turn = float(i) * 0.5235988;
        vec2 d = vec2(cos(turn), sin(turn)) * uInset;
        a = min(a, min(maskAt(vMaskCoord + d), maskAt(vMaskCoord + 0.5 * d)));
    }
    finalColor = texture(uTexture, vTextureCoord) * a;
}
`;

const wgsl = `struct GlobalFilterUniforms {
  uInputSize:vec4<f32>,
  uInputPixel:vec4<f32>,
  uInputClamp:vec4<f32>,
  uOutputFrame:vec4<f32>,
  uGlobalFrame:vec4<f32>,
  uOutputTexture:vec4<f32>,
};

struct ClipUniforms {
  uFilterMatrix:mat3x3<f32>,
  uMaskClamp:vec4<f32>,
  uInset:vec2<f32>,
};

@group(0) @binding(0) var<uniform> gfu: GlobalFilterUniforms;
@group(0) @binding(1) var uTexture: texture_2d<f32>;
@group(0) @binding(2) var uSampler : sampler;

@group(1) @binding(0) var<uniform> clipUniforms : ClipUniforms;
@group(1) @binding(1) var uMaskTexture: texture_2d<f32>;

struct VSOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv : vec2<f32>,
  @location(1) maskUv : vec2<f32>,
};

@vertex
fn mainVertex(@location(0) aPosition : vec2<f32>) -> VSOutput {
  var position = aPosition * gfu.uOutputFrame.zw + gfu.uOutputFrame.xy;
  position.x = position.x * (2.0 / gfu.uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * gfu.uOutputTexture.z / gfu.uOutputTexture.y) - gfu.uOutputTexture.z;
  let uv = aPosition * (gfu.uOutputFrame.zw * gfu.uInputSize.zw);
  return VSOutput(vec4(position, 0.0, 1.0), uv, (clipUniforms.uFilterMatrix * vec3(uv, 1.0)).xy);
}

fn maskAt(p: vec2<f32>) -> f32 {
  let c = clipUniforms.uMaskClamp;
  let inside = step(3.5, step(c.x, p.x) + step(c.y, p.y) + step(p.x, c.z) + step(p.y, c.w));
  return textureSampleLevel(uMaskTexture, uSampler, p, 0.0).a * inside;
}

@fragment
fn mainFragment(@location(0) uv: vec2<f32>, @location(1) maskUv: vec2<f32>) -> @location(0) vec4<f32> {
  var a = maskAt(maskUv);
  for (var i = 0; i < 12; i++) {
    let turn = f32(i) * 0.5235988;
    let d = vec2(cos(turn), sin(turn)) * clipUniforms.uInset;
    a = min(a, min(maskAt(maskUv + d), maskAt(maskUv + 0.5 * d)));
  }
  return textureSample(uTexture, uSampler, uv) * a;
}
`;

export class ClipFilter extends Filter {
  /** The sprite whose picture clips. It is drawn as usual: this filter only reads it. */
  readonly sprite: Sprite;
  /** How far in to shrink the mask, in pixels of the mask's texture. Set it every frame the scale may change. */
  texels = 0;
  private readonly textureMatrix: TextureMatrix;

  constructor(sprite: Sprite) {
    const textureMatrix = new TextureMatrix(sprite.texture);
    const clipUniforms = new UniformGroup({
      uFilterMatrix: { value: new Matrix(), type: 'mat3x3<f32>' },
      uMaskClamp: { value: textureMatrix.uClampFrame, type: 'vec4<f32>' },
      uInset: { value: new Float32Array(2), type: 'vec2<f32>' },
    });
    super({
      glProgram: GlProgram.from({ vertex, fragment, name: 'auren-clip-filter' }),
      gpuProgram: GpuProgram.from({ vertex: { source: wgsl, entryPoint: 'mainVertex' }, fragment: { source: wgsl, entryPoint: 'mainFragment' } }),
      clipToViewport: false,
      resources: { clipUniforms, uMaskTexture: sprite.texture.source },
    });
    this.sprite = sprite;
    this.textureMatrix = textureMatrix;
  }

  apply(filterManager: FilterSystem, input: Texture, output: RenderSurface, clearMode: boolean) {
    const texture = this.sprite.texture;
    this.textureMatrix.texture = texture;
    this.textureMatrix.update();
    const uniforms = this.resources.clipUniforms.uniforms;
    filterManager.calculateSpriteMatrix(uniforms.uFilterMatrix, this.sprite).prepend(this.textureMatrix.mapCoord);
    uniforms.uInset[0] = this.texels / texture.source.pixelWidth;
    uniforms.uInset[1] = this.texels / texture.source.pixelHeight;
    this.resources.uMaskTexture = texture.source;
    filterManager.applyFilter(this, input, output, clearMode);
  }

  destroy() {
    this.textureMatrix.destroy();
    super.destroy();
  }
}
