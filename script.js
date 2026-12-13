(() => {
	"use strict";

	const byId = (id) => document.getElementById(id);
	
	const GRID_WIDTH = 1024;
	const GRID_HEIGHT = 512;
	const PIXEL_COUNT = GRID_WIDTH * GRID_HEIGHT;

	const COLORS = {
		white: [238, 245, 255],
	};
	
	const controls = {
		brightness: byId("brightness"),
		radius: byId("radius"),
		kernel: byId("kernel"),
		dispersion: byId("dispersion-amount"),
	};
	
	const state = {
		brightness: Number(controls.brightness.value),
		radius: Number(controls.radius.value),
		kernel: Number(controls.kernel.value),
		dispersion: Number(controls.dispersion.value),
		pointer: { x: 0.5, y: 0.5 },
		dragging: false,
	};

	function fitCanvas(canvas) {
		const rect = canvas.getBoundingClientRect();
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		const pixelWidth = Math.max(1, Math.round(rect.width * ratio));
		const pixelHeight = Math.max(1, Math.round(rect.height * ratio));

		if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
			canvas.width = pixelWidth;
			canvas.height = pixelHeight;
		}

		const context = canvas.getContext("2d");
		context.setTransform(ratio, 0, 0, ratio, 0, 0);
		return { context, width: rect.width, height: rect.height };
	}

	function drawGrid(context, width, height, spacing = 40) {
		context.save();
		context.strokeStyle = "rgba(155, 180, 195, 0.07)";
		context.lineWidth = 1;
		for (let x = spacing; x < width; x += spacing) {
			context.beginPath();
			context.moveTo(x, 0);
			context.lineTo(x, height);
			context.stroke();
		}
		
		for (let y = spacing; y < height; y += spacing) {
			context.beginPath();
			context.moveTo(0, y);
			context.lineTo(width, y);
			context.stroke();
		}
		
		context.restore();
	}

	function drawPoint(context, x, y, radius = 2.5, color = COLORS.white) {
		context.save();
		context.fillStyle = `rgb(${color.join(",")})`;
		context.shadowColor = `rgb(${color.join(",")})`;
		context.shadowBlur = 0;
		context.beginPath();
		context.arc(x, y, radius, 0, Math.PI * 2);
		context.fill();
		context.restore();
	}

	const spectralNormalization = 31 / CIE_1931_XYZ.reduce((sum, xyz) => sum + xyz[1], 0);
	
	function wavelengthToRgb(wavelength) {
		const [x, y, z] = CIE_1931_XYZ[(wavelength - 400) / 10];
		return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z].map((value) => value * spectralNormalization * 255);
	}

	let gpu = null;
	try {
		gpu = createBloomGPU(GRID_WIDTH, GRID_HEIGHT, wavelengthToRgb);
	} catch (error) {
		console.warn("Interactive bloom renderer unavailable.", error);
	}

	function showFallback() {
		gpu = null;
		byId("gpu-fallback").hidden = false;
		document.querySelectorAll("[data-gpu-control]").forEach((control) => { control.disabled = true; });
		for (const id of ["glow-canvas", "fft-kernel", "fft-result", "dispersion-canvas"]) {
			const canvas = byId(id);
			canvas.classList.add("static-fallback");
			const context = canvas.getContext("2d");
			context.clearRect(0, 0, canvas.width, canvas.height);
			if (id === "fft-kernel") {
				canvas.classList.add("spectrum-fallback");
				context.fillStyle = "#fff";
				context.font = "14px sans-serif";
				context.fillText("Spectrum unavailable", 10, 24);
			}
			canvas.removeAttribute("tabindex");
			canvas.setAttribute("aria-label", id === "fft-kernel" ? "Frequency spectrum unavailable" : "Static illustration of spectral bloom; interactive rendering is unavailable");
		}
	}

	function renderField(canvas, field, exposure, spectrum = false) {
		if (!gpu) return;
		fitCanvas(canvas);
		if (!gpu(canvas, field, exposure * PIXEL_COUNT / (256 * 128), spectrum)) showFallback();
	}

	function drawGlow() {
		renderField(byId("glow-canvas"), {sourceX: state.pointer.x, sourceY: state.pointer.y, firstZeroPixels: state.radius, strength: state.brightness}, 220);
	}

	function drawSourcePanel(canvas) {
		const { context, width, height } = fitCanvas(canvas);
		context.fillStyle = "#080c12";
		context.fillRect(0, 0, width, height);
		drawGrid(context, width, height, 22);
		drawPoint(context, width / 2, height / 2, 3.2);
	}

	function drawFFT() {
		drawSourcePanel(byId("fft-source"));
		renderField(byId("fft-kernel"), {sourceX: 0.5, sourceY: 0.5, firstZeroPixels: state.kernel}, 1, true);
		renderField(byId("fft-result"), {sourceX: 0.5, sourceY: 0.5, firstZeroPixels: state.kernel, strength: 1.5}, 220);
	}

	function drawDispersion() {
		renderField(byId("dispersion-canvas"), {sourceX: 0.5, sourceY: 0.5, firstZeroPixels: 46, dispersionPixels: state.dispersion, strength: 9}, 180);
	}

	function updateHexagonImage() {
		const bloom = byId("hexagon-bloom").checked;
		byId("hexagon-canvas").src = bloom ? "assets/hexagon-bloom.png" : "assets/hexagon-source.png";
		byId("hexagon-canvas").alt = bloom ? "Hexagonal light with spectral bloom" : "Sharp hexagonal light";
	}

	byId("hexagon-bloom").addEventListener("change", updateHexagonImage);
	window.addEventListener("pageshow", updateHexagonImage);

	function updateLabels() {
		byId("brightness-out").textContent = `${state.brightness.toFixed(1)}×`;
		byId("radius-out").textContent = `${state.radius} px`;
		byId("kernel-out").textContent = `${state.kernel} px`;
		byId("dispersion-out").textContent = `${state.dispersion} px`;
	}

	function drawAll() {
		drawGlow();
		drawFFT();
		drawDispersion();
	}

	function setPointer(canvas, event) {
		const rect = canvas.getBoundingClientRect();
		state.pointer.x = Math.min(0.92, Math.max(0.08, (event.clientX - rect.left) / rect.width));
		state.pointer.y = Math.min(0.88, Math.max(0.12, (event.clientY - rect.top) / rect.height));
		drawGlow();
	}

	const glowCanvas = byId("glow-canvas");
	glowCanvas.addEventListener("pointerdown", (event) => {
		state.dragging = true;
		glowCanvas.setPointerCapture(event.pointerId);
		setPointer(glowCanvas, event);
	});

	glowCanvas.addEventListener("pointermove", (event) => {
		if (state.dragging) setPointer(glowCanvas, event);
	});

	glowCanvas.addEventListener("pointerup", () => {
		state.dragging = false;
	});

	glowCanvas.addEventListener("pointercancel", () => {
		state.dragging = false;
	});

	glowCanvas.addEventListener("keydown", (event) => {
		const step = event.shiftKey ? 0.08 : 0.025;
		if (event.key === "ArrowLeft") state.pointer.x -= step;
		else if (event.key === "ArrowRight") state.pointer.x += step;
		else if (event.key === "ArrowUp") state.pointer.y -= step;
		else if (event.key === "ArrowDown") state.pointer.y += step;
		else return;
		event.preventDefault();
		state.pointer.x = Math.min(0.92, Math.max(0.08, state.pointer.x));
		state.pointer.y = Math.min(0.88, Math.max(0.12, state.pointer.y));
		drawGlow();
	});

	const redraw = { brightness: drawGlow, radius: drawGlow, kernel: drawFFT, dispersion: drawDispersion };
	function updateControl(name) {
		state[name] = Number(controls[name].value);
		updateLabels();
		redraw[name]();
	}

	for (const name of Object.keys(controls)) {
		controls[name].addEventListener("input", () => updateControl(name));
	}

	byId("kernel-preset").addEventListener("click", () => {
		controls.kernel.value = "42";
		updateControl("kernel");
	});

	window.addEventListener("resize", drawAll, { passive: true });
	updateLabels();
	if (!gpu) showFallback();
	drawAll();
})();
