
// GLSL shaders for the ocean. They work in "y is up" coordinates,
// and flip y only at the very end because p5's y axis points down.

const OCEAN_VERT = `
precision highp float;

attribute vec3 aPosition;

uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
uniform float uTime;
uniform sampler2D uHeightMap;
uniform vec4 uMapRect;     // x, z, width, depth of the area the height map covers
uniform vec2 uHeightRange; // terrain height for a black / white pixel

varying vec3 vPos;     // world position (y up)
varying vec3 vNormal;  // world normal (y up)
varying float vCrest;  // how high this point of the wave is

float terrainHeight(vec2 xz){
	vec2 uv = (xz - uMapRect.xy) / uMapRect.zw;
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0){ return uHeightRange.x; }
	return mix(uHeightRange.x, uHeightRange.y, texture2D(uHeightMap, uv).r);
}

// one Gerstner wave: points move in little circles, which gives sharp crests and wide troughs
vec3 gerstner(vec4 wave, vec2 p, float damp, inout vec3 tangent, inout vec3 binormal){
	float steepness = wave.z * damp;
	float k = 6.2831853 / wave.w;
	float speed = sqrt(45.0 / k);
	vec2 d = normalize(wave.xy);
	float f = k * (dot(d, p) - speed * uTime);
	float a = steepness / k;
	float s = sin(f);
	float c = cos(f);
	tangent += vec3(-d.x * d.x * steepness * s, d.x * steepness * c, -d.x * d.y * steepness * s);
	binormal += vec3(-d.x * d.y * steepness * s, d.y * steepness * c, -d.y * d.y * steepness * s);
	return vec3(d.x * a * c, a * s, d.y * a * c);
}

void main(){
	vec2 p = aPosition.xz;

	// waves calm down in shallow water near the island
	float depth = -terrainHeight(p);
	float damp = 0.3 + 0.7 * smoothstep(0.0, 45.0, depth);

	vec3 tangent = vec3(1.0, 0.0, 0.0);
	vec3 binormal = vec3(0.0, 0.0, 1.0);
	vec3 offset = vec3(0.0);
	offset += gerstner(vec4(1.0, 0.35, 0.06, 310.0), p, damp, tangent, binormal);
	offset += gerstner(vec4(0.15, 1.0, 0.05, 213.0), p, damp, tangent, binormal);
	offset += gerstner(vec4(-0.45, 1.0, 0.05, 157.0), p, damp, tangent, binormal);
	offset += gerstner(vec4(0.9, -0.55, 0.045, 101.0), p, damp, tangent, binormal);
	offset += gerstner(vec4(-0.95, -0.3, 0.04, 73.0), p, damp, tangent, binormal);

	vec3 world = vec3(p.x, 0.0, p.y) + offset;
	vPos = world;
	vNormal = normalize(cross(binormal, tangent));
	vCrest = offset.y;
	gl_Position = uProjectionMatrix * uModelViewMatrix * vec4(world.x, -world.y, world.z, 1.0);
}
`

const OCEAN_FRAG = `
precision highp float;

varying vec3 vPos;
varying vec3 vNormal;
varying float vCrest;

uniform float uTime;
uniform vec3 uCamPos;      // camera position (y up)
uniform vec3 uSunDir;      // direction towards the sun (y up)
uniform vec3 uSkyColor;    // horizon / fog color
uniform vec3 uZenithColor; // sky color straight up
uniform float uFogFar;
uniform sampler2D uHeightMap;
uniform vec4 uMapRect;
uniform vec2 uHeightRange;

float terrainHeight(vec2 xz){
	vec2 uv = (xz - uMapRect.xy) / uMapRect.zw;
	if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0){ return uHeightRange.x; }
	return mix(uHeightRange.x, uHeightRange.y, texture2D(uHeightMap, uv).r);
}

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float noise(vec2 p){
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
	           mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// slope of one small ripple (too small to move the mesh, only bends the light)
vec2 ripple(vec2 p, vec2 dir, float wavelength, float steepness, float speed){
	vec2 d = normalize(dir);
	float k = 6.2831853 / wavelength;
	return d * steepness * cos(k * dot(d, p) - speed * uTime);
}

void main(){
	vec3 toCam = uCamPos - vPos;
	float dist = length(toCam);
	vec3 V = toCam / dist;

	// small ripples fade out in the distance so they do not shimmer
	float detail = 1.0 - smoothstep(600.0, 2200.0, dist);
	vec2 slope = vec2(0.0);
	slope += ripple(vPos.xz, vec2(0.8, 0.6), 37.0, 0.09, 2.1);
	slope += ripple(vPos.xz, vec2(-0.6, 0.9), 23.0, 0.07, 2.9);
	slope += ripple(vPos.xz, vec2(0.2, -1.0), 14.0, 0.05, 3.7);
	vec3 N = normalize(vNormal + vec3(-slope.x, 0.0, -slope.y) * detail);

	// how deep the water is here
	float depth = max(vPos.y - terrainHeight(vPos.xz), 0.0);
	float murk = 1.0 - exp(-depth * 0.045);

	// color of the water itself: turquoise in the shallows, deep blue further out
	vec3 shallow = vec3(0.18, 0.66, 0.64);
	vec3 deep = vec3(0.03, 0.22, 0.36);
	float sunUp = max(dot(N, uSunDir), 0.0);
	vec3 body = mix(shallow, deep, murk) * (0.55 + 0.45 * sunUp);
	body += vec3(0.03, 0.12, 0.10) * smoothstep(2.0, 6.5, vCrest); // light shining through wave tops

	// reflection of the sky (fresnel: more mirror-like at low angles)
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
	vec3 R = reflect(-V, N);
	vec3 sky = mix(uSkyColor, uZenithColor, pow(clamp(R.y, 0.0, 1.0), 0.6));
	vec3 color = mix(body, sky, fresnel);

	// sun glints
	float sunDot = max(dot(R, uSunDir), 0.0);
	vec3 glint = vec3(1.0, 0.95, 0.85) * (pow(sunDot, 300.0) * 1.6 + pow(sunDot, 50.0) * 0.18);

	// foam: lapping bands along the shore + a bit on the wave crests
	float n = noise(vPos.xz * 0.12 + vec2(uTime * 0.15, -uTime * 0.1));
	float n2 = noise(vPos.xz * 0.35 - vec2(uTime * 0.2, uTime * 0.05));
	float shore = 1.0 - smoothstep(0.0, 7.0, depth);
	float bands = 0.5 + 0.5 * sin(depth * 1.1 - uTime * 2.2 + n * 6.0);
	float foam = shore * smoothstep(0.35, 0.8, bands * (0.6 + 0.6 * n2));
	foam = max(foam, smoothstep(0.75, 1.0, shore) * 0.8);
	foam += smoothstep(5.5, 7.5, vCrest) * smoothstep(0.55, 0.85, n * n2 * 1.6) * 0.45;
	foam = clamp(foam, 0.0, 1.0);
	color = mix(color, vec3(0.95, 0.97, 0.98), foam);

	// shallow water is see-through, deep water is not
	float alpha = clamp(murk + fresnel * (1.0 - murk) + foam, 0.0, 1.0);
	alpha *= smoothstep(0.0, 0.6, depth); // soft edge where water meets the beach

	// fade into the sky far away
	float fog = smoothstep(uFogFar * 0.35, uFogFar, dist);
	color = mix(color, uSkyColor, fog);
	alpha = mix(alpha, 1.0, fog);
	glint *= 1.0 - fog;

	// p5 blends with premultiplied alpha
	gl_FragColor = vec4(color * alpha + glint * alpha, alpha);
}
`


class Ocean {

	constructor(size, detail){
		this.size = size // the ocean goes from -size to +size in x and z
		this.detail = detail // how many squares along each side of the ocean mesh
		this.geometry = null
		this.shader = null
		this.heightmap = null // a small image of the terrain heights, so the water knows how deep it is
		this.heightmap_version = -1
		this.map_rect = [0, 0, 1, 1]
		this.min_height = -4 // terrain heights stored in the height map (before height_scale)
		this.max_height = 4
		this.fog_far = 4200
	}

	build_geometry(){
		/**
		 * a big flat grid of points. the squares are small near the island
		 * and get bigger further out, so we spend detail where you can see it
		 */
		let geom = new p5.Geometry(1, 1)
		geom.gid = "ocean_surface"
		let n = this.detail
		let spread = (u) => this.size * (0.25*u + 0.75*u*u*u)
		for (let j=0; j<=n; j++){
			for (let i=0; i<=n; i++){
				let u = i/n*2 - 1
				let v = j/n*2 - 1
				geom.vertices.push(createVector(spread(u), 0, spread(v)))
				geom.vertexNormals.push(createVector(0, -1, 0))
				geom.uvs.push(i/n, j/n)
			}
		}
		for (let j=0; j<n; j++){
			for (let i=0; i<n; i++){
				let a = j*(n+1) + i
				let b = a + 1
				let c = a + (n+1)
				let d = c + 1
				geom.faces.push([a, b, d])
				geom.faces.push([a, d, c])
			}
		}
		this.geometry = geom
	}

	update_heightmap(terrain){
		/**
		 * samples the terrain every half cell (corners, edge middles and cell middles)
		 * and stores the height as a grey value in an image the shader can read
		 */
		let B = terrain.border
		let cs = terrain.cellsize
		let corners_x = terrain.hor_cells_num + 2*B + 1
		let corners_z = terrain.vert_cells_num + 2*B + 1
		let w = corners_x*2 - 1
		let h = corners_z*2 - 1
		if (this.heightmap == null){ this.heightmap = createImage(w, h) }

		let mesh = terrain.mesh
		this.heightmap.loadPixels()
		for (let j=0; j<h; j++){
			for (let i=0; i<w; i++){
				let ci = Math.floor(i/2)
				let cj = Math.floor(j/2)
				let height
				if (i%2 == 0 && j%2 == 0){ // a corner
					height = mesh[cj][ci].h }
				else if (i%2 == 1 && j%2 == 1){ // the middle of a cell
					let row = cj - B
					let col = ci - B
					if (terrain.in_grid(row, col)){
						height = terrain.centers[row][col].h }
					else {
						height = (mesh[cj][ci].h + mesh[cj][ci+1].h + mesh[cj+1][ci].h + mesh[cj+1][ci+1].h)/4 }
				}
				else if (i%2 == 1){ // middle of a top / bottom edge
					height = (mesh[cj][ci].h + mesh[cj][ci+1].h)/2 }
				else { // middle of a left / right edge
					height = (mesh[cj][ci].h + mesh[cj+1][ci].h)/2 }

				let value = (height - this.min_height)/(this.max_height - this.min_height)
				value = Math.round(Math.max(0, Math.min(1, value)) * 255)
				let index = 4*(j*w + i)
				this.heightmap.pixels[index] = value
				this.heightmap.pixels[index+1] = value
				this.heightmap.pixels[index+2] = value
				this.heightmap.pixels[index+3] = 255
			}
		}
		this.heightmap.updatePixels()

		let step = cs/2
		this.map_rect = [terrain.origin_x - B*cs - step/2, terrain.origin_z - B*cs - step/2, w*step, h*step]
		this.heightmap_version = terrain.terrain_version
	}

	render(terrain, cam, sun_dir, sky_color){
		if (this.shader == null){
			this.shader = createShader(OCEAN_VERT, OCEAN_FRAG)
			this.build_geometry()
		}
		if (this.heightmap_version != terrain.terrain_version){
			this.update_heightmap(terrain)
		}

		noLights() // p5 ignores a custom shader while its own lights are on, the water does its own lighting
		shader(this.shader)
		this.shader.setUniform("uTime", millis()/1000)
		this.shader.setUniform("uCamPos", [cam.eye.x, -cam.eye.y, cam.eye.z])
		this.shader.setUniform("uSunDir", sun_dir)
		this.shader.setUniform("uSkyColor", [sky_color[0]/255, sky_color[1]/255, sky_color[2]/255])
		this.shader.setUniform("uZenithColor", [0.30, 0.52, 0.80])
		this.shader.setUniform("uFogFar", this.fog_far)
		this.shader.setUniform("uHeightMap", this.heightmap)
		this.shader.setUniform("uMapRect", this.map_rect)
		this.shader.setUniform("uHeightRange", [this.min_height*terrain.height_scale, this.max_height*terrain.height_scale])
		noStroke()
		model(this.geometry)
		resetShader()
	}

} // Ocean Class
