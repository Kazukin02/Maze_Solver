
class BirdsEyeCamera {

	constructor(){
		/**
		 * a camera that orbits above the island and always looks down at a target point
		 *
		 *  right click + drag = pan
		 *  Q / E              = rotate left / right
		 *  mouse scroll       = zoom in / out
		 */
		this.target_x = 0 // point on the ground the camera looks at
		this.target_z = 0
		this.yaw = 0 // rotation around the island (radians)
		this.pitch = 0.95 // how steeply the camera looks down (radians, 0 = horizon)
		this.distance = 820 // how far the camera is from the target
		this.min_distance = 160
		this.max_distance = 2200
		this.pan_limit_x = 650
		this.pan_limit_z = 500
		this.rotate_speed = 0.025 // radians per frame while Q or E is held
		this.zoom_speed = 1.0012
		this.fov = Math.PI/3
		this.near = 2
		this.far = 12000
		this.is_panning = false
		this.last_mouse_x = 0 // mouse position at the last drag event, used for panning
		this.last_mouse_y = 0
		this.eye = {x: 0, y: 0, z: 0}
	}

	attach(canvas){
		// stop the right click menu from popping up on the canvas, so right drag can pan
		canvas.elt.addEventListener("contextmenu", (event) =>{
			event.preventDefault()
		})
	}

	update(){
		// called every frame from draw()
		if (keyIsDown(69)){ // E
			this.yaw += this.rotate_speed
		}
		if (keyIsDown(81)){ // Q
			this.yaw -= this.rotate_speed
		}

		// p5's y axis points DOWN, so "up in the sky" is a negative y
		let flat = Math.cos(this.pitch) * this.distance
		this.eye.x = this.target_x + Math.sin(this.yaw) * flat
		this.eye.y = -Math.sin(this.pitch) * this.distance
		this.eye.z = this.target_z + Math.cos(this.yaw) * flat

		perspective(this.fov, width/height, this.near, this.far)
		camera(this.eye.x, this.eye.y, this.eye.z, this.target_x, 0, this.target_z, 0, 1, 0)
	}

	pan(dx, dy){
		// dx, dy = how many pixels the mouse moved. The ground follows the mouse.
		let world_per_pixel = this.distance * 2 * Math.tan(this.fov/2) / height
		let right_x = Math.cos(this.yaw)
		let right_z = -Math.sin(this.yaw)
		let forward_x = -Math.sin(this.yaw)
		let forward_z = -Math.cos(this.yaw)
		let tilt = Math.sin(this.pitch) // the ground looks squashed when viewed at an angle

		this.target_x += (-dx*right_x + dy*forward_x/tilt) * world_per_pixel
		this.target_z += (-dx*right_z + dy*forward_z/tilt) * world_per_pixel
		this.target_x = Math.max(-this.pan_limit_x, Math.min(this.pan_limit_x, this.target_x))
		this.target_z = Math.max(-this.pan_limit_z, Math.min(this.pan_limit_z, this.target_z))
	}

	zoom(delta){
		// delta > 0 = scroll down = zoom out
		this.distance *= Math.pow(this.zoom_speed, delta)
		this.distance = Math.max(this.min_distance, Math.min(this.max_distance, this.distance))
	}

	mouse_ray(mx, my){
		/**
		 * turns a mouse position on the canvas into a 3d direction coming out of the camera.
		 * builds the same x/y/z axes that p5's camera() uses internally.
		 */
		let zx = this.eye.x - this.target_x
		let zy = this.eye.y - 0
		let zz = this.eye.z - this.target_z
		let zlen = Math.sqrt(zx*zx + zy*zy + zz*zz)
		zx /= zlen; zy /= zlen; zz /= zlen

		// x axis = up (0,1,0) cross z
		let xx = zz
		let xy = 0
		let xz = -zx
		let xlen = Math.sqrt(xx*xx + xz*xz)
		xx /= xlen; xz /= xlen

		// y axis = z cross x
		let yx = zy*xz - zz*xy
		let yy = zz*xx - zx*xz
		let yz = zx*xy - zy*xx

		let t = Math.tan(this.fov/2)
		let sx = ((mx/width)*2 - 1) * t * (width/height)
		let sy = ((my/height)*2 - 1) * t
		return {
			x: -zx + xx*sx + yx*sy,
			y: -zy + xy*sx + yy*sy,
			z: -zz + xz*sx + yz*sy,
		}
	}

	ray_to_ground(mx, my, ground_y){
		// where does the mouse ray hit a flat floor at height ground_y (p5 coordinates)
		let dir = this.mouse_ray(mx, my)
		if (Math.abs(dir.y) < 0.00001){ return null }
		let t = (ground_y - this.eye.y) / dir.y
		if (t <= 0){ return null }
		return {x: this.eye.x + dir.x*t, z: this.eye.z + dir.z*t}
	}

	pick_cell(mx, my, maze){
		/**
		 * returns [row, col] of the tile under the mouse, or null.
		 * the terrain is bumpy, so we guess a height, find the tile,
		 * then try again using that tile's real height
		 */
		let height_up = maze.height_scale * 0.4
		let cell = null
		for (let i=0; i<3; i++){
			let hit = this.ray_to_ground(mx, my, -height_up)
			if (hit == null){ return null }
			cell = maze.world_to_cell(hit.x, hit.z)
			if (cell == null){ return null }
			height_up = maze.cell_surface_height(cell[0], cell[1])
		}
		return cell
	}

} // BirdsEyeCamera Class
