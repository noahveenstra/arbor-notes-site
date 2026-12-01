// liquid-glass-web 0.1.4, commit cce668cb757f542069386634cf4eb53df2e0fcd5 (MIT).
function submitProgram(gl, vs, fs) {
    const shaders = [];
    const make = (type, src)=>{
        const shader = gl.createShader(type);
        if (!shader) throw new Error("Failed to allocate WebGL2 shader");
        gl.shaderSource(shader, src);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const log = gl.getShaderInfoLog(shader) ?? "shader compile error";
            gl.deleteShader(shader);
            throw new Error(log);
        }
        shaders.push(shader);
        return shader;
    };
    const p = gl.createProgram();
    if (!p) throw new Error("Failed to allocate WebGL2 program");
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    return {
        p,
        shaders
    };
}
function checkedProgram(gl, p, shaders) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        const failed = shaders.find((shader)=>!gl.getShaderParameter(shader, gl.COMPILE_STATUS));
        const msg = (failed ? gl.getShaderInfoLog(failed) : gl.getProgramInfoLog(p)) ?? "link error";
        for (const s of shaders)gl.deleteShader(s);
        gl.deleteProgram(p);
        throw new Error(msg);
    }
    for (const s of shaders)gl.deleteShader(s);
    const locations = new Map();
    return {
        p,
        u (name) {
            if (!locations.has(name)) locations.set(name, gl.getUniformLocation(p, name));
            return locations.get(name) ?? null;
        }
    };
}
export function createProgram(gl, vs, fs) {
    const { p, shaders } = submitProgram(gl, vs, fs);
    return checkedProgram(gl, p, shaders);
}
export function createTexture(gl, w, h, opts) {
    const texture = gl.createTexture();
    if (!texture) throw new Error("Failed to allocate WebGL2 texture");
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, opts.internal, w, h, 0, opts.format, opts.type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, opts.filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, opts.filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return texture;
}
