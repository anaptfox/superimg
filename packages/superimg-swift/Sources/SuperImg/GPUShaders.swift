#if canImport(Metal) && canImport(CoreImage)
extension SuperImgGPURenderer {
    // Keep the uniform layout in sync with GPUQuad. All fields have 16-byte alignment.
    static let shaders = """
    #include <metal_stdlib>
    using namespace metal;
    struct Quad {
        float4 box, linear, translationAndSize, clip, style, uv, axis, stops, colors[4];
    };
    struct Vertex {
        float4 position [[position]];
        float2 local;
        float2 world;
        float4 segment [[flat]];
    };
    vertex Vertex quadVertex(uint i [[vertex_id]], uint instance [[instance_id]],
                             constant Quad &q [[buffer(0)]], constant float4 *lines [[buffer(1)]]) {
        float2 corner = float2(i & 1, i >> 1);
        // Per instance, strokes use one float4, glyphs use three (bounds, UV, tint).
        bool glyph = q.style.x == 5;
        float4 line = lines[glyph ? 3*instance : instance];
        float2 p = q.box.xy + corner * q.box.zw;
        if (q.style.x == 3) {
            float2 pad = float2(q.style.y + 1);
            p = mix(min(line.xy,line.zw)-pad, max(line.xy,line.zw)+pad, corner);
        }
        float2 local = p;
        if (glyph) {
            p = line.xy + corner * line.zw;
            float4 uv = lines[3*instance + 1];
            local = uv.xy + corner * uv.zw;
            line = lines[3*instance + 2];
        }
        float2 world = q.linear.xy*p.x + q.linear.zw*p.y + q.translationAndSize.xy;
        float2 ndc = world / q.translationAndSize.zw * float2(2,-2) + float2(-1,1);
        return { float4(ndc,0,1), local, world, line };
    }
    float rounded(float2 p, float4 box, float r) {
        float2 h = box.zw * 0.5;
        r = clamp(r, 0.f, min(h.x,h.y));
        float2 d = abs(p-box.xy-h)-h+r;
        return length(max(d,0.f)) + min(max(d.x,d.y),0.f) - r;
    }
    float coverage(float d) { return saturate(0.5f - d/max(fwidth(d),0.00001f)); }
    fragment float4 quadFragment(Vertex v [[stage_in]], constant Quad &q [[buffer(0)]],
                                  texture2d<float> image [[texture(0)]],
                                  texture3d<float> cube [[texture(1)]]) {
        float alpha = q.style.z;
        if (q.style.w >= 0) alpha *= coverage(rounded(v.world, q.clip, q.style.w));
        if (q.style.x == 5) {
            constexpr sampler atlasFilter(filter::linear, address::clamp_to_edge);
            float mask = image.sample(atlasFilter,v.local).r;
            return float4(v.segment.rgb,1) * (alpha * mask * v.segment.a);
        }
        float2 p = v.local;
        float2 unit = (p-q.box.xy)/max(q.box.zw,0.00001f);
        float d = rounded(p,q.box,q.style.y);
        if (q.style.x == 1) d = length(unit*2-1)-1;
        if (q.style.x == 3) {
            float2 a = p-v.segment.xy, b = v.segment.zw-v.segment.xy;
            d = length(a - b*saturate(dot(a,b)/max(dot(b,b),1e-9f))) - q.style.y;
        }
        alpha *= coverage(d);
        if (q.style.x == 2 || q.style.x == 4) {
            constexpr sampler smoothFilter(filter::linear, address::clamp_to_edge);
            constexpr sampler pixelFilter(filter::nearest, address::clamp_to_edge);
            float2 uv = unit*q.uv.xy + q.uv.zw;
            if (any(uv < 0) || any(uv > 1)) return 0;
            float4 sample = q.style.x == 4 ? image.sample(pixelFilter,uv) : image.sample(smoothFilter,uv);
            float side = float(cube.get_width());
            if (side > 1 && sample.a > 0) {
                float3 rgb = saturate(sample.rgb / sample.a);
                float3 coord = (rgb * (side - 1) + 0.5f) / side;
                sample.rgb = cube.sample(smoothFilter, coord).rgb * sample.a;
            }
            return alpha * sample;
        }
        float4 color = q.colors[0];
        if (q.stops.y >= 0) {
            float t = q.uv.z > 0.5f
                ? length(p - q.axis.xy) * q.axis.z
                : dot(p - q.axis.xy, q.axis.zw);
            for (int i=1; i<4 && q.stops[i]>=0; i++) {
                float weight = saturate((t-q.stops[i-1])/max(q.stops[i]-q.stops[i-1],1e-7f));
                color = mix(color,q.colors[i],weight);
            }
        }
        return float4(color.rgb,1) * (color.a * alpha);
    }
    """
}
#endif
