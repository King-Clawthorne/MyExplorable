function createBloomGPU(width, height, wavelengthToRgb) {
	const canvas = document.createElement("canvas");
	const gl = canvas.getContext("webgl2", {antialias: false, depth: false, alpha: false});
	if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;

	const vertex = `#version 300 es
    void main() {
		vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
		gl_Position = vec4(2.0 * p - 1.0, 0, 1);
    }`;

	function program(body) {
		const p = gl.createProgram();
		for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float; precision highp int;\n" + body]]) {
			const shader = gl.createShader(type);
			gl.shaderSource(shader, source);
			gl.compileShader(shader);
			if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
				throw Error(gl.getShaderInfoLog(shader));
			gl.attachShader(p, shader);
			gl.deleteShader(shader);
		}

		gl.linkProgram(p);
		if (!gl.getProgramParameter(p, gl.LINK_STATUS))
			throw Error(gl.getProgramInfoLog(p));
		return p;
	}

	const product = program(`
    uniform vec2 grid, extent, point, sourceSize;
    uniform float radius, spread, strength;
    uniform bool spectral;
    uniform vec3 weights[31];
    layout(location=0) out vec4 re;
    layout(location=1) out vec4 im;

    float boxSpectrum(float cycles, float count) {
		if (cycles == 0. || count == 1.) return 1.;
		float angle = 3.141592654 * cycles;
		return sin(count * angle) / (count * sin(angle));
    }
	
    void main() {
		vec2 bin = floor(gl_FragCoord.xy);
		bin -= step(grid * .5, bin) * grid;
		vec2 f = bin / (2. * extent);
		vec3 a = vec3(0), b = vec3(0);
		for (int i=0; i<31; ++i) {
			float lambda = spectral ? 400. + 10.*float(i) : 550.;
			float q = length(f) * max(.8, radius + spread * (lambda - 550.) / 300.) / 1.21966989;
			if (q < 1.) {
				float otf = .636619772 * (acos(q) - q * sqrt(1.-q*q));
				float phase = -6.283185307 * dot(bin, point);
				vec3 weight = spectral ? weights[i] : vec3(1.);
				a += weight * otf * cos(phase);
				b += weight * otf * sin(phase);
			}
			
			if (!spectral) break;
		}
		
		float source = strength;
		if (sourceSize.y > 0. && (any(notEqual(a, vec3(0.))) || any(notEqual(b, vec3(0.))))) {
			float sum = 0., area = 0.;
			for (int y = 0; y <= int(sourceSize.y); ++y) {
				float count = 2.*floor(sourceSize.x*(1.-float(y)/(2.*sourceSize.y)))+1.;
				float mass = count * (y == 0 ? 1. : 2.);
				sum += mass * boxSpectrum(bin.x/grid.x, count) * cos(6.283185307 * bin.y * float(y) / grid.y);
				area += mass;
			}
			
			source *= sum / area;
		}
		
		re = vec4(a * source, 1); im = vec4(b * source, 1);
    }`);

	const butterfly = program(`
    uniform sampler2D realPart, imagPart;
    uniform int axis, span, lengthAxis;
    layout(location=0) out vec4 re;
    layout(location=1) out vec4 im;

    void main() {
		ivec2 p = ivec2(gl_FragCoord.xy);
		int k = p[axis], halfSpan = span / 2;
		int j = k % halfSpan;
		ivec2 a = p, b = p;
		a[axis] = (k / span) * halfSpan + j;
		b[axis] = a[axis] + lengthAxis / 2;
		float angle = 6.283185307 * float(k % span) / float(span);
		vec3 r = texelFetch(realPart,b,0).rgb, i = texelFetch(imagPart,b,0).rgb;
		re = vec4(.5*(texelFetch(realPart,a,0).rgb + cos(angle)*r - sin(angle)*i),1);
		im = vec4(.5*(texelFetch(imagPart,a,0).rgb + sin(angle)*r + cos(angle)*i),1);
    }`);

	const display = program(`
    uniform sampler2D realPart, imagPart;
    uniform vec2 screen, extent, grid;
    uniform float exposure;
    uniform bool spectrum;
    out vec4 color;

    vec3 sampleValue(ivec2 p) {
		p = (p % ivec2(grid) + ivec2(grid)) % ivec2(grid);
		vec3 r = texelFetch(realPart,p,0).rgb;
		if (!spectrum) return pow(1.-exp(-max(r,vec3(0))*exposure),vec3(.62));
		float i = texelFetch(imagPart,p,0).r;
		float v = pow(log(1.+length(vec2(r.r,i)))/log(2.), .8);
		return vec3(.75,.82,1.)*(18.+225.*v)/255.;
    }
    
    void main() {
		vec2 uv = gl_FragCoord.xy / screen;
		uv.y = 1.-uv.y;
		vec2 pos = spectrum ? (uv-.5)*extent*(.16/extent.y)*2.*extent : (.25+.5*uv)*grid;
		ivec2 p = ivec2(floor(pos));
		vec2 t = fract(pos);
		color = vec4(mix(mix(sampleValue(p),sampleValue(p+ivec2(1,0)),t.x), mix(sampleValue(p+ivec2(0,1)),sampleValue(p+1),t.x),t.y),1);
    }`);

	const targets = Array.from({ length: 2 }, () => {
		const framebuffer = gl.createFramebuffer();
		gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);

		const textures = [0, 1].map((i) => {
			const texture = gl.createTexture();
			gl.bindTexture(gl.TEXTURE_2D, texture);
			gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, width, height);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
			gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
			gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
			return texture;
		});

		gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
		if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
			throw Error("Incomplete FFT framebuffer");
		return { framebuffer, textures };
	});

	const locations = new Map();
	function uniform(p, name) {
		if (!locations.has(p)) locations.set(p, new Map());
		const map = locations.get(p);
		if (!map.has(name)) map.set(name, gl.getUniformLocation(p, name));
		return map.get(name);
	}
	
	gl.useProgram(product);
	gl.uniform3fv(uniform(product, "weights[0]"), Array.from({ length: 31 }, (_, i) => wavelengthToRgb(400 + 10 * i).map((v) => v / (31 * 255))).flat());

	for (const p of [display, butterfly]) {
		gl.useProgram(p);
		gl.uniform1i(uniform(p, "imagPart"), 1);
	}

	function bindInputs(index) {
		targets[index].textures.forEach((texture, i) => {
			gl.activeTexture(gl.TEXTURE0 + i);
			gl.bindTexture(gl.TEXTURE_2D, texture);
		});
	}

	return function render(target, field, exposure, spectrum = false) {
		const rect = target.getBoundingClientRect();
		if (gl.isContextLost()) return false;
		if (canvas.width !== target.width) canvas.width = target.width;
		if (canvas.height !== target.height) canvas.height = target.height;
		
		gl.viewport(0, 0, width, height);
		gl.bindFramebuffer(gl.FRAMEBUFFER, targets[0].framebuffer);
		gl.useProgram(product);
		gl.uniform2f(uniform(product, "extent"), rect.width, rect.height);
		gl.uniform2f(uniform(product, "grid"), width, height);
		gl.uniform2f(uniform(product, "point"), 0.25 + 0.5 * field.sourceX, 0.25 + 0.5 * field.sourceY);

		const [rx, ry] = field.halfSize ?? [0, 0];
		gl.uniform2f(uniform(product, "sourceSize"), rx, ry);
		gl.uniform1f(uniform(product, "radius"), field.firstZeroPixels);
		gl.uniform1f(uniform(product, "strength"), field.strength ?? 1);
		gl.uniform1f(uniform(product, "spread"), field.dispersionPixels ?? 0);
		gl.uniform1i(uniform(product, "spectral"), field.dispersionPixels !== undefined);

		gl.drawArrays(gl.TRIANGLES, 0, 3);
		let current = 0;
		
		if (!spectrum) {
			gl.useProgram(butterfly);
			for (const [axis, length] of [width, height].entries()) {
				gl.uniform1i(uniform(butterfly, "axis"), axis);
				gl.uniform1i(uniform(butterfly, "lengthAxis"), length);
				for (let span = 2; span <= length; span *= 2) {
					bindInputs(current);
					current = 1 - current;
					gl.bindFramebuffer(gl.FRAMEBUFFER, targets[current].framebuffer);
					gl.uniform1i(uniform(butterfly, "span"), span);
					gl.drawArrays(gl.TRIANGLES, 0, 3);
				}
			}
		}

		gl.bindFramebuffer(gl.FRAMEBUFFER, null);
		gl.viewport(0, 0, canvas.width, canvas.height);
		gl.useProgram(display);
		bindInputs(current);
		
		gl.uniform2f(uniform(display, "screen"), canvas.width, canvas.height);
		gl.uniform2f(uniform(display, "extent"), rect.width, rect.height);
		gl.uniform2f(uniform(display, "grid"), width, height);
		gl.uniform1f(uniform(display, "exposure"), exposure);
		gl.uniform1i(uniform(display, "spectrum"), spectrum);
		
		gl.drawArrays(gl.TRIANGLES, 0, 3);
		target.getContext("2d").drawImage(canvas, 0, 0, rect.width, rect.height);
		return true;
	};
}
