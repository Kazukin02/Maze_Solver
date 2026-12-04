
var GEOMETRY_COUNT = 0 // gives every p5.Geometry we build its own id

class Maze {

	constructor(x,y,w,h,bgcolor,cs){
		this.x = x
		this.y = y
		this.width = w
		this.height = h
		this.bgcolor = bgcolor
		this.cellsize = cs
		this.vert_cells_num = Math.floor(this.height/this.cellsize)
		this.hor_cells_num =  Math.floor(this.width/this.cellsize)
		this.data = [] // 2d array that tracks what is in each tile

		// 3d terrain settings
		this.border = 6 // how many cells of sea floor surround the island
		this.height_scale = 24 // world units per 1.0 of terrain height
		this.origin_x = -(this.hor_cells_num*this.cellsize)/2 // island is centered on (0, 0)
		this.origin_z = -(this.vert_cells_num*this.cellsize)/2

		this.mesh = null // low poly corner points, built the first time we render
		this.centers = null // middle point of every cell (mountain peaks, trees, flags)
		this.terrain_geometry = null
		this.terrain_signature = "" // used to tell when this.data changed
		this.terrain_version = 0
		this.overlay_geometry = null
		this.overlay_signature = ""
	}

	createEmptyMaze(){
		/**
		 * this method will create a 2d list or array that is this.width by this.height
		 * eg. if width =  3 and height = 2
		 * this.data = [[0,0,0],
		 * 							[0,0,0]]
		 */

		for (let i=0; i < this.vert_cells_num; i++){
			this.data.push([])
			for (let n=0; n<this.hor_cells_num; n++){
				this.data[i].push(1)
			}
		}
	}

	hash_noise(a, b, seed){
		/**
		 * returns a "random" number between 0 and 1 that is always the same
		 * for the same (a, b, seed). This keeps the low poly mesh from
		 * wiggling every time it is rebuilt.
		 */
		let n = Math.sin(a*127.1 + b*311.7 + seed*74.7) * 43758.5453
		return n - Math.floor(n)
	}

	build_mesh(){
		/**
		 * builds a grid of slightly "jittered" points, one per cell corner.
		 * neighbouring cells share the same corner points, so all the
		 * triangles fit together like a low poly terrain mesh.
		 *
		 * the grid goes "border" cells past the maze on every side,
		 * that extra ring is the sea floor sloping away from the island.
		 * corner (row, col) lives at this.mesh[row + border][col + border]
		 */
		let rows = this.vert_cells_num
		let cols = this.hor_cells_num
		let B = this.border
		let jitter = this.cellsize * 0.22

		this.mesh = []
		for (let r=-B; r<=rows+B; r++){
			this.mesh.push([])
			for (let c=-B; c<=cols+B; c++){
				this.mesh[r+B].push({
					x: this.origin_x + c*this.cellsize + (this.hash_noise(r, c, 1) - 0.5) * 2 * jitter,
					z: this.origin_z + r*this.cellsize + (this.hash_noise(r, c, 2) - 0.5) * 2 * jitter,
					n: this.hash_noise(r, c, 3),
					h: 0,
				})
			}
		}

		this.centers = []
		for (let r=0; r<rows; r++){
			this.centers.push([])
			for (let c=0; c<cols; c++){
				let [tl, tr, br, bl] = this.cell_corners(r, c)
				this.centers[r].push({
					x: (tl.x + tr.x + br.x + bl.x)/4 + (this.hash_noise(r, c, 4) - 0.5) * this.cellsize * 0.2,
					z: (tl.z + tr.z + br.z + bl.z)/4 + (this.hash_noise(r, c, 5) - 0.5) * this.cellsize * 0.2,
					h: 0,
				})
			}
		}
	}

	corner(row, col){
		return this.mesh[row + this.border][col + this.border]
	}

	cell_corners(row, col){
		// returns the 4 corner points of a cell: [top left, top right, bottom right, bottom left]
		return [this.corner(row, col), this.corner(row, col+1), this.corner(row+1, col+1), this.corner(row+1, col)]
	}

	in_grid(row, col){
		return row >= 0 && row < this.vert_cells_num && col >= 0 && col < this.hor_cells_num
	}

	world_to_cell(wx, wz){
		// turns a 3d ground position into [row, col], or null if it is off the island
		let col = Math.floor((wx - this.origin_x)/this.cellsize)
		let row = Math.floor((wz - this.origin_z)/this.cellsize)
		if (!this.in_grid(row, col)){ return null }
		return [row, col]
	}

	cell_surface_height(row, col){
		// rough height of a tile's surface (world units, up is positive). water tiles = sea level
		if (this.mesh == null){ return 0 }
		let [tl, tr, br, bl] = this.cell_corners(row, col)
		let avg = ((tl.h + tr.h + br.h + bl.h)/4 + this.centers[row][col].h)/2
		return Math.max(avg, 0) * this.height_scale
	}

	terrain_style(tile){
		/**
		 * the low poly look of each tile type
		 *  c    = base color [r,g,b]
		 *  h    = ground height (0 = sea level, below 0 is under water)
		 *  peak = extra height pushed up in the middle of the cell (mountains & hills)
		 */
		if (tile == 0){
			return {c: [176, 206, 120], h: 0.4, peak: 0} } // path (meadow)
		else if (tile == 1){
			return {c: [150, 140, 130], h: 1.3, peak: 1.2} } // wall (rocky mountain)
		else if (tile == 2){
			return {c: [200, 184, 136], h: -0.8, peak: 0} } // water (sandy lake bed, the ocean fills it)
		else if (tile == 3){
			return {c: [238, 243, 250], h: 0.9, peak: 0.5} } // snow (snowy hills)
		else if (tile == 4){
			return {c: [92, 146, 66], h: 0.45, peak: 0} } // forest (ground under the trees)
		else if (tile == 5){
			return {c: [236, 214, 150], h: 0.25, peak: 0} } // sand
		else if (tile == 6){
			return {c: [255, 102, 178], h: 0.4, peak: 0} } // start
		else if (tile == 7){
			return {c: [230, 40, 40], h: 0.4, peak: 0} } // end
		else {
			return {c: [176, 206, 120], h: 0.4, peak: 0} } // traversed / unknown -> meadow
	}

	compute_heights(){
		/**
		 * corner heights:
		 *  - only land around it   -> average height of those tiles (+ a little noise)
		 *  - land AND water        -> just under sea level, that is the shoreline
		 *  - only water            -> lake / sea bottom
		 *  - out past the maze     -> sea floor getting deeper the further out it goes
		 * everything outside the maze counts as water, so the maze becomes an island
		 */
		let rows = this.vert_cells_num
		let cols = this.hor_cells_num
		let B = this.border

		for (let r=-B; r<=rows+B; r++){
			for (let c=-B; c<=cols+B; c++){
				let land_total = 0
				let land_count = 0
				let water_count = 0
				for (let [rr, cc] of [[r-1, c-1], [r-1, c], [r, c-1], [r, c]]){
					if (this.in_grid(rr, cc) && this.data[rr][cc] != 2){
						land_total += this.terrain_style(this.data[rr][cc]).h
						land_count += 1
					}
					else {
						water_count += 1
					}
				}

				let pt = this.corner(r, c)
				let wobble = pt.n - 0.5
				let outside = Math.max(-r, r - rows, -c, c - cols, 0) // how many cells past the maze edge
				if (water_count == 0){
					pt.h = land_total/land_count + wobble*0.12 }
				else if (land_count > 0){
					pt.h = -0.12 + wobble*0.06 }
				else if (outside == 0){
					pt.h = this.terrain_style(2).h + wobble*0.1 }
				else {
					pt.h = -0.12 - 0.38*Math.pow(outside, 1.25) + wobble*0.15 }
			}
		}

		for (let r=0; r<rows; r++){
			for (let c=0; c<cols; c++){
				let style = this.terrain_style(this.data[r][c])
				let [tl, tr, br, bl] = this.cell_corners(r, c)
				let avg = (tl.h + tr.h + br.h + bl.h)/4
				if (style.peak > 0){
					this.centers[r][c].h = avg + style.peak * (0.6 + 0.8*this.hash_noise(r, c, 7)) }
				else if (this.data[r][c] == 2){
					this.centers[r][c].h = style.h - 0.15*this.hash_noise(r, c, 7) }
				else {
					this.centers[r][c].h = style.h + (this.hash_noise(r, c, 7) - 0.5)*0.1 }
			}
		}
	}

	start_geometry(){
		// plain arrays we fill up, then turn into a p5.Geometry in finish_geometry()
		return {positions: [], normals: [], colors: [], uvs: [], faces: []}
	}

	add_triangle(g, a, b, c, col, out){
		/**
		 * adds one flat shaded triangle. a, b, c are [x, y, z] in p5 coordinates.
		 * every triangle gets its own 3 vertices so the lighting stays faceted (low poly).
		 * "out" is roughly which way the face should point, so the normal is not flipped.
		 */
		let ux = b[0]-a[0], uy = b[1]-a[1], uz = b[2]-a[2]
		let vx = c[0]-a[0], vy = c[1]-a[1], vz = c[2]-a[2]
		let nx = uy*vz - uz*vy
		let ny = uz*vx - ux*vz
		let nz = ux*vy - uy*vx
		let len = Math.sqrt(nx*nx + ny*ny + nz*nz) || 1
		nx /= len; ny /= len; nz /= len
		if (nx*out[0] + ny*out[1] + nz*out[2] < 0){ nx = -nx; ny = -ny; nz = -nz }

		let alpha = col.length > 3 ? col[3] : 255
		let i = g.positions.length/3
		for (let p of [a, b, c]){
			g.positions.push(p[0], p[1], p[2])
			g.normals.push(nx, ny, nz)
			g.colors.push(col[0]/255, col[1]/255, col[2]/255, alpha/255)
			g.uvs.push(0, 0)
		}
		g.faces.push([i, i+1, i+2])
	}

	finish_geometry(g, name){
		let geom = new p5.Geometry(1, 1)
		GEOMETRY_COUNT += 1
		geom.gid = name + "_" + GEOMETRY_COUNT // p5 caches gpu buffers by this id
		for (let i=0; i<g.positions.length; i+=3){
			geom.vertices.push(createVector(g.positions[i], g.positions[i+1], g.positions[i+2]))
			geom.vertexNormals.push(createVector(g.normals[i], g.normals[i+1], g.normals[i+2]))
		}
		geom.uvs = g.uvs
		geom.vertexColors = g.colors
		geom.faces = g.faces
		return geom
	}

	free_geometry(geom){
		// releases the old gpu buffers before we replace a geometry
		if (geom != null && geom.vertices.length > 0){ freeGeometry(geom) }
	}

	to_p5(pt, lift){
		// ground point {x, z, h} -> [x, y, z] in p5 coordinates (p5's y points down)
		return [pt.x, -(pt.h*this.height_scale + lift), pt.z]
	}

	tint(c, amount){
		return [c[0]*amount, c[1]*amount, c[2]*amount]
	}

	add_tree(g, cx, ground, cz, size, spin){
		// a little low poly pine: a 5 sided cone on a 3 sided trunk
		let cone_radius = size*0.32
		let cone_bottom = ground + size*0.25
		let cone_top = ground + size*1.1
		let leaf = this.tint([46, 112, 52], 0.9 + 0.2*this.hash_noise(cx, cz, 20))
		for (let i=0; i<5; i++){
			let a1 = spin + i/5*Math.PI*2
			let a2 = spin + (i+1)/5*Math.PI*2
			let mid = (a1 + a2)/2
			this.add_triangle(g,
				[cx + Math.cos(a1)*cone_radius, -cone_bottom, cz + Math.sin(a1)*cone_radius],
				[cx + Math.cos(a2)*cone_radius, -cone_bottom, cz + Math.sin(a2)*cone_radius],
				[cx, -cone_top, cz],
				leaf, [Math.cos(mid), -0.4, Math.sin(mid)])
		}
		let trunk_radius = size*0.07
		for (let i=0; i<3; i++){
			let a1 = spin + i/3*Math.PI*2
			let a2 = spin + (i+1)/3*Math.PI*2
			let mid = (a1 + a2)/2
			let out = [Math.cos(mid), 0, Math.sin(mid)]
			let p1 = [cx + Math.cos(a1)*trunk_radius, -ground, cz + Math.sin(a1)*trunk_radius]
			let p2 = [cx + Math.cos(a2)*trunk_radius, -ground, cz + Math.sin(a2)*trunk_radius]
			let p3 = [p2[0], -cone_bottom, p2[2]]
			let p4 = [p1[0], -cone_bottom, p1[2]]
			this.add_triangle(g, p1, p2, p3, [98, 70, 46], out)
			this.add_triangle(g, p1, p3, p4, [98, 70, 46], out)
		}
	}

	add_flag(g, cx, ground, cz, c){
		// start / end marker: a thin pole with a two tone pennant
		let s = this.cellsize
		let w = s*0.05
		let top = ground + s*1.5
		let sides = [[1, 0], [0, 1], [-1, 0], [0, -1]]
		for (let i=0; i<4; i++){
			let [ax, az] = sides[i]
			let [bx, bz] = sides[(i+1)%4]
			let out = [ax + bx, 0, az + bz]
			let p1 = [cx + ax*w, -ground, cz + az*w]
			let p2 = [cx + bx*w, -ground, cz + bz*w]
			this.add_triangle(g, p1, p2, [p2[0], -top, p2[2]], [70, 60, 52], out)
			this.add_triangle(g, p1, [p2[0], -top, p2[2]], [p1[0], -top, p1[2]], [70, 60, 52], out)
		}
		this.add_triangle(g, [cx, -top, cz], [cx + s*0.8, -(top - s*0.25), cz], [cx, -(top - s*0.25), cz], c, [0, 0, 1])
		this.add_triangle(g, [cx, -(top - s*0.25), cz], [cx + s*0.8, -(top - s*0.25), cz], [cx, -(top - s*0.5), cz], this.tint(c, 0.7), [0, 0, 1])
	}

	build_terrain(){
		let rows = this.vert_cells_num
		let cols = this.hor_cells_num
		let B = this.border
		let UP = [0, -1, 0]
		this.compute_heights()
		let g = this.start_geometry()

		// pass 1: the island. every cell is 4 triangles meeting at its middle point
		for (let y=0; y<rows; y++){
			for (let x=0; x<cols; x++){
				// draw the sqaure with different color base on the tile data.
				//once done push to your maze branch again
				/**
				 * git checkout <branchname> ( move to "branchname" branch)
				 * git status ( to check the current staging area, and branch)
				 *
				 * 1. git add . (add all change to staging area)
				 * 2. git commit -m "message"  ( confirm changes in staging area)
				 * 3. git push ( )
				 */
				let style = this.terrain_style(this.data[y][x])
				let [tl, tr, br, bl] = this.cell_corners(y, x).map(pt => this.to_p5(pt, 0))
				let mid = this.to_p5(this.centers[y][x], 0)
				this.add_triangle(g, tl, tr, mid, this.tint(style.c, 0.94 + 0.12*this.hash_noise(y, x, 10)), UP)
				this.add_triangle(g, tr, br, mid, this.tint(style.c, 0.94 + 0.12*this.hash_noise(y, x, 11)), UP)
				this.add_triangle(g, br, bl, mid, this.tint(style.c, 0.94 + 0.12*this.hash_noise(y, x, 12)), UP)
				this.add_triangle(g, bl, tl, mid, this.tint(style.c, 0.94 + 0.12*this.hash_noise(y, x, 13)), UP)
			}
		}

		// pass 2: the sea floor around the island (2 triangles per cell), sandy near shore, darker deeper
		for (let y=-B; y<rows+B; y++){
			for (let x=-B; x<cols+B; x++){
				if (this.in_grid(y, x)){ continue }
				let corners = this.cell_corners(y, x)
				let avg = (corners[0].h + corners[1].h + corners[2].h + corners[3].h)/4
				let deep = Math.min(Math.max(-avg/3, 0), 1)
				let col = [214 - 144*deep, 196 - 96*deep, 148 - 43*deep]
				let [tl, tr, br, bl] = corners.map(pt => this.to_p5(pt, 0))
				if (this.hash_noise(y, x, 8) < 0.5){
					this.add_triangle(g, tl, tr, br, this.tint(col, 0.95 + 0.1*this.hash_noise(y, x, 10)), UP)
					this.add_triangle(g, tl, br, bl, this.tint(col, 0.95 + 0.1*this.hash_noise(y, x, 11)), UP)
				}
				else {
					this.add_triangle(g, tl, tr, bl, this.tint(col, 0.95 + 0.1*this.hash_noise(y, x, 10)), UP)
					this.add_triangle(g, tr, br, bl, this.tint(col, 0.95 + 0.1*this.hash_noise(y, x, 11)), UP)
				}
			}
		}

		// pass 3: things standing on the ground
		for (let y=0; y<rows; y++){
			for (let x=0; x<cols; x++){
				let mid = this.centers[y][x]
				let ground = mid.h*this.height_scale
				if (this.data[y][x] == 4){ // forest
					this.add_tree(g, mid.x, ground, mid.z, this.cellsize*(0.85 + 0.4*this.hash_noise(y, x, 9)), this.hash_noise(y, x, 14)*6.28)
				}
				else if (this.data[y][x] == 6){ // start
					this.add_flag(g, mid.x, ground, mid.z, this.terrain_style(6).c)
				}
				else if (this.data[y][x] == 7){ // end
					this.add_flag(g, mid.x, ground, mid.z, this.terrain_style(7).c)
				}
			}
		}

		this.free_geometry(this.terrain_geometry)
		this.terrain_geometry = this.finish_geometry(g, "terrain")
	}

	render_map(){
		if (this.mesh == null){ this.build_mesh() }

		// only rebuild the 3d terrain when a tile actually changed
		let signature = this.data.map(row => row.join(",")).join("|")
		if (signature != this.terrain_signature){
			this.build_terrain()
			this.terrain_signature = signature
			this.terrain_version += 1
		}

		noStroke()
		model(this.terrain_geometry)
	}

	build_overlay(terrain){
		// see-through colored tiles that sit just above the terrain, following its shape
		let g = this.start_geometry()
		let UP = [0, -1, 0]
		let lift = 1.5

		for (let y=0; y<this.vert_cells_num; y++){
			for (let x=0; x<this.hor_cells_num; x++){
				let col = null
				if (this.data[y][x] == 6){
					col = [255, 102, 178, 255] } // start
				else if (this.data[y][x] == 7){
					col = [255, 0, 0, 255] } //end
				else if (this.data[y][x] == 10){ // traversed
					col = [255, 30, 200, 115] }
				else if (this.data[y][x] == 11){ // final path
					col = [255, 165, 0, 200] }
				if (col == null){ continue }

				// float on top of the water for lake tiles
				let lifted = (pt) => [pt.x, -(Math.max(pt.h, 0.05)*terrain.height_scale + lift), pt.z]
				let [tl, tr, br, bl] = terrain.cell_corners(y, x).map(lifted)
				let mid = lifted(terrain.centers[y][x])
				this.add_triangle(g, tl, tr, mid, col, UP)
				this.add_triangle(g, tr, br, mid, col, UP)
				this.add_triangle(g, br, bl, mid, col, UP)
				this.add_triangle(g, bl, tl, mid, col, UP)
			}
		}

		this.free_geometry(this.overlay_geometry)
		this.overlay_geometry = this.finish_geometry(g, "overlay")
	}

	render_color(terrain){
		/**
		 * draw the search progress on top of the terrain
		 *  6 = start
		 *  7 = end
		 *  10 = traversed
		 *  11 = final path
		 * "terrain" is the maze whose 3d ground we are drawing on top of
		 */
		if (terrain.mesh == null){ return }

		let signature = this.data.map(row => row.join(",")).join("|") + "#" + terrain.terrain_version
		if (signature != this.overlay_signature){
			this.build_overlay(terrain)
			this.overlay_signature = signature
		}

		noLights() // flat colors, no shading
		noStroke()
		model(this.overlay_geometry)

	}// render_color()

} // Maze Class

if (typeof globalThis !== 'undefined') {
	globalThis.Maze = Maze;
}

if (typeof module !== 'undefined' && module.exports) {
	module.exports = Maze;
}
