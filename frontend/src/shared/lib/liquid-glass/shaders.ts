export const MAX_SHAPES = 8;
export const PROFILE_SAMPLES = 32;

export const VERTEX = /* glsl */ `#version 300 es
void main() {
    vec2 corner = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    gl_Position = vec4(corner, 0.0, 1.0);
}`;

export const FRAGMENT = /* glsl */ `#version 300 es
precision highp float;

#define MAX_SHAPES ${MAX_SHAPES}
#define PROFILE_SAMPLES ${PROFILE_SAMPLES}

uniform sampler2D uTexture;
uniform bool uHasTexture;
uniform bool uProbe;
uniform vec2 uSize;
uniform float uDpr;
uniform vec2 uOrigin;
uniform vec2 uPageScale;
uniform vec2 uUvScale;
uniform vec2 uUvOffset;
uniform float uTexelsPerPx;
uniform float uMaxLod;
uniform int uCount;
uniform vec4 uShapes[MAX_SHAPES];
uniform float uRadii[MAX_SHAPES];
uniform float uProfile[PROFILE_SAMPLES];
uniform float uMerge;
uniform float uBezel;
uniform float uBend;
uniform float uDispersion;
uniform float uBlur;
uniform float uSaturation;
uniform float uSpecular;
uniform float uZoom;
uniform float uAdapt;
uniform float uShadow;
uniform vec2 uLight;
uniform vec4 uTint;
uniform vec4 uUnderlay;
uniform vec3 uPage;

out vec4 outColor;

float roundedBox(vec2 p, vec4 shape, float radius) {
    vec2 q = abs(p - shape.xy) - shape.zw + radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float smoothUnion(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

float field(vec2 p) {
    float d = roundedBox(p, uShapes[0], uRadii[0]);
    for (int i = 1; i < MAX_SHAPES; i++) {
        if (i >= uCount) break;
        d = smoothUnion(d, roundedBox(p, uShapes[i], uRadii[i]), max(uMerge, 0.001));
    }
    return d;
}

float profile(float depth) {
    float x = clamp(depth, 0.0, 1.0) * float(PROFILE_SAMPLES - 1);
    int i = int(floor(x));
    int j = min(i + 1, PROFILE_SAMPLES - 1);
    return mix(uProfile[i], uProfile[j], fract(x));
}

vec3 backdrop(vec2 p, float lod) {
    if (!uHasTexture) return uPage;
    vec2 uv = (uOrigin + p * uPageScale) * uUvScale + uUvOffset;
    vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    vec3 color = textureLod(uTexture, uv, min(lod, uMaxLod)).rgb;
    return mix(uPage, color, inside.x * inside.y);
}

vec3 frosted(vec2 p) {
    float lod = log2(max(uBlur * uTexelsPerPx * uPageScale.x, 1.0));
    vec2 a = vec2(0.6, 0.25) * uBlur;
    vec2 b = vec2(-a.y, a.x);
    return (backdrop(p + a, lod) + backdrop(p - a, lod) + backdrop(p + b, lod) + backdrop(p - b, lod)) * 0.25;
}

float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
    vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
    vec4 hero = uShapes[0];
    float surroundLod = log2(max(max(hero.z, hero.w) * uTexelsPerPx * uPageScale.x, 1.0));
    float surround = luma(mix(backdrop(hero.xy, surroundLod), uUnderlay.rgb, uUnderlay.a));

    if (uProbe) {
        outColor = vec4(vec3(surround), 1.0);
        return;
    }

    float d = field(p);
    float cover = clamp(0.5 - d * uDpr, 0.0, 1.0);
    float shadowDistance = field(p - vec2(0.0, 6.0));
    float shadow = uShadow * (1.0 - smoothstep(-4.0, 22.0, shadowDistance)) * (1.0 - cover);

    if (cover <= 0.0) {
        outColor = vec4(0.0, 0.0, 0.0, shadow * 0.35);
        return;
    }

    vec2 e = vec2(0.5, 0.0);
    vec2 gradient = vec2(field(p + e.xy) - field(p - e.xy), field(p + e.yx) - field(p - e.yx));
    vec2 normal = gradient / max(length(gradient), 1e-5);
    float depth = clamp(-d / max(uBezel, 0.001), 0.0, 1.0);
    float pull = uBend * uBezel * profile(depth);
    vec2 focus = mix(p, hero.xy, uZoom);

    vec3 color = vec3(0.0);
    vec3 weights = vec3(0.0);
    for (int i = 0; i < 6; i++) {
        float k = float(i) / 5.0;
        float spread = 1.0 + uDispersion * (k - 0.5) * 0.6;
        vec3 w = vec3(smoothstep(0.35, 1.0, k), 1.0 - abs(k - 0.5) * 1.6, 1.0 - smoothstep(0.0, 0.65, k));
        color += frosted(focus - normal * pull * spread) * w;
        weights += w;
    }
    color /= weights;

    color = mix(color, uUnderlay.rgb, uUnderlay.a);
    color = mix(vec3(luma(color)), color, uSaturation);
    color = mix(color, vec3(smoothstep(0.3, 0.7, surround)), 0.14 * uAdapt);
    color = mix(color, uTint.rgb, uTint.a);

    float facing = dot(normal, uLight);
    float rim = 1.0 - smoothstep(0.0, 1.5, -d);
    float lit = pow(max(facing, 0.0), 1.6) + 0.45 * pow(max(-facing, 0.0), 1.6);
    float glow = pow(1.0 - depth, 3.0) * (0.4 + 0.6 * max(facing, 0.0)) * 0.22;
    color += uSpecular * (rim * lit + glow);

    outColor = vec4(min(color, 1.0) * cover, cover);
}`;
