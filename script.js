(() => {
	"use strict";

	const byId = (id) => document.getElementById(id);
	
	const GRID_WIDTH = 1024;
	const GRID_HEIGHT = 512;
	const PIXEL_COUNT = GRID_WIDTH * GRID_HEIGHT;
	const VISIBLE_WAVELENGTHS = Array.from(
		{ length: 31 },
		(_, index) => 400 + index * 10,
	);

	const COLORS = {
		white: [238, 245, 255],
		green: [121, 255, 182],
	};
	
	const controls = {
		brightness: byId("brightness"),
		radius: byId("radius"),
		threshold: byId("toggle-threshold"),
		kernel: byId("kernel"),
		dispersion: byId("dispersion-amount"),
	};
	
	const state = {
		brightness: Number(controls.brightness.value),
		radius: Number(controls.radius.value),
		threshold: true,
		kernel: Number(controls.kernel.value),
		dispersion: Number(controls.dispersion.value),
		pointer: { x: 0.5, y: 0.5 },
		dragging: false,
		activeStage: 0,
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

	function besselJ1(value) {
		const absolute = Math.abs(value);
		if (absolute === 0) return 0;
		let result;

		if (absolute < 8) {
			const y = value * value;
			const numerator = value * (72362614232 + y * (-7895059235 + y * (242396853.1 + y * (-2972611.439 + y * (15704.4826 + y * -30.16036606)))));
			const denominator = 144725228442 + y * (2300535178 + y * (18583304.74 + y * (99447.43394 + y * (376.9991397 + y))));
			result = numerator / denominator;
		} else {
			const z = 8 / absolute;
			const y = z * z;
			const phase = absolute - 2.356194491;
			const first = 1 + y * (0.00183105 + y * (-0.00003516396496 + y * (0.000002457520174 + y * -0.000000240337019)));
			const second = 0.04687499995 + y * (-0.0002002690873 + y * (0.000008449199096 + y * (-0.00000088228987 + y * 0.000000105787412)));
			result = Math.sqrt(0.636619772 / absolute) * (Math.cos(phase) * first - z * Math.sin(phase) * second);
			if (value < 0) result = -result;
		}

		return result;
	}

	const spectralNormalization = 31 / CIE_1931_XYZ.reduce((sum, xyz) => sum + xyz[1], 0);
	
	function wavelengthToRgb(wavelength) {
		const [x, y, z] = CIE_1931_XYZ[(wavelength - 400) / 10];
		return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z].map((value) => value * spectralNormalization * 255);
	}

	function fft1d(real, imaginary, inverse = false) {
		const length = real.length;
		for (let index = 1, reversed = 0; index < length; index += 1) {
			let bit = length >> 1;
			for (; reversed & bit; bit >>= 1) reversed ^= bit;
			reversed ^= bit;
			if (index < reversed) {
				[real[index], real[reversed]] = [real[reversed], real[index]];
				[imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
			}
		}

		for (let size = 2; size <= length; size <<= 1) {
			const angle = ((inverse ? 2 : -2) * Math.PI) / size;
			const stepReal = Math.cos(angle);
			const stepImaginary = Math.sin(angle);
			const half = size >> 1;

			for (let start = 0; start < length; start += size) {
				let weightReal = 1;
				let weightImaginary = 0;
				for (let offset = 0; offset < half; offset += 1) {
					const even = start + offset;
					const odd = even + half;
					const oddReal = real[odd] * weightReal - imaginary[odd] * weightImaginary;
					const oddImaginary = real[odd] * weightImaginary + imaginary[odd] * weightReal;
					real[odd] = real[even] - oddReal;
					imaginary[odd] = imaginary[even] - oddImaginary;
					real[even] += oddReal;
					imaginary[even] += oddImaginary;
					[weightReal, weightImaginary] = [weightReal * stepReal - weightImaginary * stepImaginary, weightReal * stepImaginary + weightImaginary * stepReal];
				}
			}
		}

		if (inverse) {
			for (let index = 0; index < length; index += 1) {
				real[index] /= length;
				imaginary[index] /= length;
			}
		}
	}

	function fft2d(real, imaginary, inverse = false) {
		const rowReal = new Float64Array(GRID_WIDTH);
		const rowImaginary = new Float64Array(GRID_WIDTH);
		for (let y = 0; y < GRID_HEIGHT; y += 1) {
			const offset = y * GRID_WIDTH;
			rowReal.set(real.subarray(offset, offset + GRID_WIDTH));
			rowImaginary.set(imaginary.subarray(offset, offset + GRID_WIDTH));
			fft1d(rowReal, rowImaginary, inverse);
			real.set(rowReal, offset);
			imaginary.set(rowImaginary, offset);
		}

		const columnReal = new Float64Array(GRID_HEIGHT);
		const columnImaginary = new Float64Array(GRID_HEIGHT);
		for (let x = 0; x < GRID_WIDTH; x += 1) {
			for (let y = 0; y < GRID_HEIGHT; y += 1) {
				const index = y * GRID_WIDTH + x;
				columnReal[y] = real[index];
				columnImaginary[y] = imaginary[index];
			}

			fft1d(columnReal, columnImaginary, inverse);
			for (let y = 0; y < GRID_HEIGHT; y += 1) {
				const index = y * GRID_WIDTH + x;
				real[index] = columnReal[y];
				imaginary[index] = columnImaginary[y];
			}
		}
	}

	function airyPsf(firstZeroPixels, canvasWidth, canvasHeight) {
		const kernel = new Float64Array(PIXEL_COUNT);
		let totalEnergy = 0;

		for (let y = 0; y < GRID_HEIGHT; y += 1) {
			const dy = y <= GRID_HEIGHT / 2 ? y : y - GRID_HEIGHT;
			for (let x = 0; x < GRID_WIDTH; x += 1) {
				let dx = x <= GRID_WIDTH / 2 ? x : x - GRID_WIDTH;
				const pixelX = (dx * canvasWidth) / (GRID_WIDTH / 2);
				const pixelY = (dy * canvasHeight) / (GRID_HEIGHT / 2);
				const radius = Math.sqrt(pixelX * pixelX + pixelY * pixelY);
				const argument = (3.83170597 * radius) / Math.max(0.8, firstZeroPixels);
				const amplitude = argument === 0 ? 1 : (2 * besselJ1(argument)) / argument;
				const value = amplitude * amplitude;
				kernel[y * GRID_WIDTH + x] = value;
				totalEnergy += value;
			}
		}

		for (let index = 0; index < PIXEL_COUNT; index += 1)
			kernel[index] /= totalEnergy;
		return kernel;
	}

	let gpu = null;
	try {
		gpu = createBloomGPU(GRID_WIDTH, GRID_HEIGHT, wavelengthToRgb);
	} catch (error) {
		console.warn("Using the CPU bloom renderer.", error);
	}

	function pointField(options) {
		return gpu ? { gpuOptions: options } : convolvePoint(options);
	}

	function convolvePoint({sourceX, sourceY, firstZeroPixels, kernel, halfSize = [0, 0], strength = 1, canvasWidth = sourceWidth, canvasHeight = sourceHeight}) {
		const kernelReal = kernel ?? airyPsf(firstZeroPixels, canvasWidth, canvasHeight);
		const kernelImaginary = new Float64Array(PIXEL_COUNT);
		const pointX = Math.max(0, Math.min(GRID_WIDTH - 1, Math.round(GRID_WIDTH / 4 + (sourceX * GRID_WIDTH) / 2)));
		const pointY = Math.max(0, Math.min(GRID_HEIGHT - 1, Math.round(GRID_HEIGHT / 4 + (sourceY * GRID_HEIGHT) / 2)));
		const cacheKey = `${pointX}:${pointY}:${strength}:${canvasWidth}:${canvasHeight}:${halfSize}`;
		
		let imageReal;
		let imageImaginary;
		if (pointSpectrumCache?.key === cacheKey) {
			imageReal = pointSpectrumCache.real.slice();
			imageImaginary = pointSpectrumCache.imaginary.slice();
		} else {
			imageReal = new Float64Array(PIXEL_COUNT);
			imageImaginary = new Float64Array(PIXEL_COUNT);
			const [rx, ry] = halfSize;
			const rowRadius = (y) => Math.floor(rx * (1 - Math.abs(y) / (2 * Math.max(1, ry))));
			
			let samples = 0;
			for (let y = -ry; y <= ry; y += 1) samples += 2 * rowRadius(y) + 1;
			for (let y = -ry; y <= ry; y += 1) {
				const row = (pointY + y) * GRID_WIDTH + pointX;
				const span = rowRadius(y);
				imageReal.fill(strength / samples, row - span, row + span + 1);
			}

			fft2d(imageReal, imageImaginary);
			pointSpectrumCache = {key: cacheKey, real: imageReal.slice(), imaginary: imageImaginary.slice()};
		}

		fft2d(kernelReal, kernelImaginary);
		for (let index = 0; index < PIXEL_COUNT; index += 1) {
			const productReal = imageReal[index] * kernelReal[index] - imageImaginary[index] * kernelImaginary[index];
			const productImaginary = imageReal[index] * kernelImaginary[index] + imageImaginary[index] * kernelReal[index];
			imageReal[index] = productReal;
			imageImaginary[index] = productImaginary;
		}

		const spectrumReal = imageReal.slice();
		const spectrumImaginary = imageImaginary.slice();
		fft2d(imageReal, imageImaginary, true);

		return {intensity: imageReal, spectrumReal, spectrumImaginary, pointX, pointY};
	}

	let pointSpectrumCache = null;
	let sourceWidth = 650;
	let sourceHeight = 240;

	function canvasPoint(canvas, normalizedX, normalizedY) {
		const rect = canvas.getBoundingClientRect();
		sourceWidth = Math.max(1, rect.width);
		sourceHeight = Math.max(1, rect.height);
		return { x: normalizedX, y: normalizedY };
	}

	function makeSpectrumField({sourceX, sourceY, firstZeroPixels, dispersionPixels, strength = 1, halfSize}) {
		if (gpu)
			return { gpuOptions: {sourceX, sourceY, firstZeroPixels, dispersionPixels, strength, halfSize} };
		
		const red = new Float64Array(PIXEL_COUNT);
		const green = new Float64Array(PIXEL_COUNT);
		const blue = new Float64Array(PIXEL_COUNT);

		for (const wavelength of VISIBLE_WAVELENGTHS) {
			const radius = firstZeroPixels + (dispersionPixels * (wavelength - 550)) / 300;
			const response = airyPsf(radius, sourceWidth, sourceHeight);
			const color = wavelengthToRgb(wavelength);

			for (let index = 0; index < PIXEL_COUNT; index += 1) {
				const energy = response[index] / VISIBLE_WAVELENGTHS.length;
				red[index] += (energy * color[0]) / 255;
				green[index] += (energy * color[1]) / 255;
				blue[index] += (energy * color[2]) / 255;
			}
		}

		const apply = (kernel) => convolvePoint({ sourceX, sourceY, strength, kernel, halfSize }).intensity;
		return { red: apply(red), green: apply(green), blue: apply(blue) };
	}

	function renderField(canvas, field, options = {}) {
		const { context, width, height } = fitCanvas(canvas);
		if (field.gpuOptions) {
			const settings = field.gpuOptions;
			if (gpu(canvas, settings, ((options.exposure ?? 400) * PIXEL_COUNT) / (256 * 128))) {
				if (options.point)
					drawPoint(context, options.point.x * width, options.point.y * height, options.point.radius);
				return { context, width, height };
			}

			gpu = null;
			field = settings.dispersionPixels === undefined ? convolvePoint(settings) : makeSpectrumField(settings);
		}

		const buffer = document.createElement("canvas");
		buffer.width = GRID_WIDTH;
		buffer.height = GRID_HEIGHT;
		const bufferContext = buffer.getContext("2d");
		const frame = bufferContext.createImageData(GRID_WIDTH, GRID_HEIGHT);
		const exposure = ((options.exposure ?? 400) * PIXEL_COUNT) / (256 * 128);
		
		for (let index = 0; index < PIXEL_COUNT; index += 1) {
			const channels = field.red ? [field.red[index], field.green[index], field.blue[index]] : [field.intensity[index], field.intensity[index], field.intensity[index]];
			const pixel = index * 4;
			const hash = Math.imul(index ^ (index >>> 9), 0x9e3779b1);
			const dither = ((hash ^ (hash >>> 16)) >>> 0) / 0x100000000;
			for (let channel = 0; channel < 3; channel += 1) {
				const linear = 1 - Math.exp(-Math.max(0, channels[channel]) * exposure);
				frame.data[pixel + channel] = Math.floor(255 * Math.pow(linear, 0.62) + dither);
			}

			frame.data[pixel + 3] = 255;
		}

		bufferContext.putImageData(frame, 0, 0);
		context.fillStyle = "#080c12";
		context.fillRect(0, 0, width, height);
		if (options.grid)
			drawGrid(context, width, height, options.gridSpacing ?? 48);

		context.imageSmoothingEnabled = true;
		context.drawImage(buffer, GRID_WIDTH / 4, GRID_HEIGHT / 4, GRID_WIDTH / 2, GRID_HEIGHT / 2, 0, 0, width, height);
		if (options.point)
			drawPoint(context, options.point.x * width, options.point.y * height, options.point.radius ?? 2.5);

		return { context, width, height };
	}

	function drawGlow() {
		const canvas = byId("glow-canvas");
		const { width } = fitCanvas(canvas);
		sourceWidth = width;
		sourceHeight = canvas.getBoundingClientRect().height;
		const source = canvasPoint(canvas, state.pointer.x, state.pointer.y);
		const passes = state.threshold ? Math.max(0, state.brightness - 1) : state.brightness;
		const field = pointField({sourceX: source.x, sourceY: source.y, firstZeroPixels: state.radius, strength: passes});
		renderField(canvas, field, {exposure: 220, grid: true});
	}

	function drawSourcePanel(canvas) {
		const { context, width, height } = fitCanvas(canvas);
		context.fillStyle = "#080c12";
		context.fillRect(0, 0, width, height);
		drawGrid(context, width, height, 22);
		drawPoint(context, width / 2, height / 2, 3.2);
	}

	function drawFrequencyProduct(canvas, kernelWidth) {
		const { context, width, height } = fitCanvas(canvas);
		sourceWidth = width;
		sourceHeight = height;
		if (gpu && gpu(canvas, { sourceX: 0.5, sourceY: 0.5, firstZeroPixels: kernelWidth }, 1, true))
			return;
		
		const result = convolvePoint({sourceX: 0.5, sourceY: 0.5, firstZeroPixels: kernelWidth});
		const buffer = document.createElement("canvas");

		buffer.width = GRID_WIDTH;
		buffer.height = GRID_HEIGHT;
		const bufferContext = buffer.getContext("2d");
		const frame = bufferContext.createImageData(GRID_WIDTH, GRID_HEIGHT);

		let maximum = 0;
		const magnitudes = new Float64Array(PIXEL_COUNT);

		for (let index = 0; index < PIXEL_COUNT; index += 1) {
			const magnitude = Math.hypot(result.spectrumReal[index], result.spectrumImaginary[index]);
			magnitudes[index] = Math.log1p(magnitude);
			maximum = Math.max(maximum, magnitudes[index]);
		}

		for (let y = 0; y < GRID_HEIGHT; y += 1) {
			for (let x = 0; x < GRID_WIDTH; x += 1) {
				const shiftedX = (x + GRID_WIDTH / 2) % GRID_WIDTH;
				const shiftedY = (y + GRID_HEIGHT / 2) % GRID_HEIGHT;
				const magnitude = magnitudes[shiftedY * GRID_WIDTH + shiftedX] / maximum;
				const pixel = (y * GRID_WIDTH + x) * 4;
				const value = Math.round(18 + 225 * Math.pow(magnitude, 0.8));
				frame.data[pixel] = Math.round(value * 0.75);
				frame.data[pixel + 1] = Math.round(value * 0.82);
				frame.data[pixel + 2] = value;
				frame.data[pixel + 3] = 255;
			}
		}

		bufferContext.putImageData(frame, 0, 0);
		context.fillStyle = "#080c12";
		context.fillRect(0, 0, width, height);
		context.imageSmoothingEnabled = true;
		const frequencyPerPixel = 0.16 / height;
		const binsWide = width * frequencyPerPixel * (2 * width);
		const binsHigh = height * frequencyPerPixel * (2 * height);
		context.drawImage(buffer, (GRID_WIDTH + 1 - binsWide) / 2, (GRID_HEIGHT + 1 - binsHigh) / 2, binsWide, binsHigh, 0, 0, width, height);
	}

	function drawFFT() {
		const sourceCanvas = byId("fft-source");
		const outputCanvas = byId("fft-result");
		drawSourcePanel(sourceCanvas);
		drawFrequencyProduct(byId("fft-kernel"), state.kernel);
		const point = canvasPoint(outputCanvas, 0.5, 0.5);
		const field = pointField({sourceX: point.x, sourceY: point.y, firstZeroPixels: state.kernel, strength: 1.5});
		renderField(outputCanvas, field, {exposure: 220});
	}

	function drawDispersion() {
		const canvas = byId("dispersion-canvas");
		const { width } = fitCanvas(canvas);
		sourceWidth = width;
		sourceHeight = canvas.getBoundingClientRect().height;
		const field = makeSpectrumField({sourceX: 0.5, sourceY: 0.5, firstZeroPixels: 46, dispersionPixels: state.dispersion, strength: 9});
		renderField(canvas, field, {exposure: 180, grid: true});
	}

	function updateHexagonImage() {
		const bloom = byId("hexagon-bloom").checked;
		byId("hexagon-canvas").src = bloom ? "assets/hexagon-bloom.png" : "assets/hexagon-source.png";
		byId("hexagon-canvas").alt = bloom ? "Hexagonal light with spectral bloom" : "Sharp hexagonal light";
	}

	byId("hexagon-bloom").addEventListener("change", updateHexagonImage);
	window.addEventListener("pageshow", updateHexagonImage);

	const stageCopy = [
		["STAGE 01 / LIGHT ISOLATION", "Threshold the HDR image to isolate the bright parts that will scatter. Keep their values in linear light so the glow tracks actual energy."],
		["STAGE 02 / FOURIER TRANSFORM", "Transform the extracted image and the Airy point-spread function into spatial frequencies. The transform represents broad shapes as low frequencies and fine edges as high frequencies."],
		["STAGE 03 / FREQUENCY PRODUCT", "Multiply image and kernel spectra element by element. This is the actual frequency-domain product used by the convolution in the interactive examples."],
		["STAGE 04 / RETURN TO IMAGE SPACE", "The inverse FFT turns the spectrum product back into pixels. The point source now has the Airy pattern: a bright disk and concentric diffraction rings."],
		["STAGE 05 / COMPOSITE THE GLOW", "Add the blurred contribution to the original scene. Spectral dispersion integrates wavelength-dependent Airy patterns with a shared centre and a different radius for each wavelength."],
	];

	function drawStage() {
		const canvas = byId("stage-canvas");
		const { width, height } = fitCanvas(canvas);
		if (state.activeStage === 0) {
			const { context } = fitCanvas(canvas);
			context.fillStyle = "#080c12";
			context.fillRect(0, 0, width, height);
			drawPoint(context, width * 0.36, height * 0.5, 2);
			drawPoint(context, width * 0.5, height * 0.5, 5, COLORS.green);
			drawPoint(context, width * 0.64, height * 0.5, 1.7);
			context.fillStyle = "rgba(105, 198, 139, .18)";
			context.fillRect(width * 0.47, 0, width * 0.06, height);
			return;
		}

		if (state.activeStage === 1) {
			const { context } = fitCanvas(canvas);
			context.fillStyle = "#fff";
			context.fillRect(0, 0, width, height);
			context.fillStyle = "#222";
			context.fillText("Magnitude = 1", 8, height / 2);
			return;
		}

		if (state.activeStage === 2) {
			drawFrequencyProduct(canvas, state.kernel);
			return;
		}

		if (state.activeStage === 4) {
			canvasPoint(canvas, 0.5, 0.5);
			const field = makeSpectrumField({sourceX: 0.5, sourceY: 0.5, firstZeroPixels: 16, dispersionPixels: state.dispersion, strength: 3});
			renderField(canvas, field, { point: { x: 0.5, y: 0.5 } });
			return;
		}

		const source = canvasPoint(canvas, 0.5, 0.5);
		const field = pointField({sourceX: source.x, sourceY: source.y, firstZeroPixels: state.kernel, strength: 2});
		renderField(canvas, field, {exposure: 220, point: { ...source, radius: 2.4 }});
	}

	function updateLabels() {
		byId("brightness-out").textContent = `${state.brightness.toFixed(1)}×`;
		byId("radius-out").textContent = `${state.radius} px`;
		byId("kernel-out").textContent = `${state.kernel} px`;
		byId("dispersion-out").textContent = `${state.dispersion} px`;
		controls.threshold.setAttribute("aria-pressed", String(state.threshold));
		controls.threshold.lastChild.textContent = state.threshold ? " THRESHOLD ON" : " THRESHOLD OFF";
		byId("threshold-note").textContent = state.threshold ? "Only values above 1.0 enter the bloom pass." : "All values contribute to the glow.";
	}

	function drawAll() {
		drawGlow();
		drawFFT();
		drawDispersion();
		drawStage();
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

	controls.brightness.addEventListener("input", () => {
		state.brightness = Number(controls.brightness.value);
		updateLabels();
		drawGlow();
	});

	controls.radius.addEventListener("input", () => {
		state.radius = Number(controls.radius.value);
		updateLabels();
		drawGlow();
	});

	controls.threshold.addEventListener("click", () => {
		state.threshold = !state.threshold;
		updateLabels();
		drawGlow();
	});

	controls.kernel.addEventListener("input", () => {
		state.kernel = Number(controls.kernel.value);
		updateLabels();
		drawFFT();
		if (state.activeStage > 0) drawStage();
	});

	controls.dispersion.addEventListener("input", () => {
		state.dispersion = Number(controls.dispersion.value);
		updateLabels();
		drawDispersion();
		if (state.activeStage === 4) drawStage();
	});

	byId("kernel-preset").addEventListener("click", () => {
		controls.kernel.value = "42";
		state.kernel = 42;
		updateLabels();
		drawFFT();
		drawStage();
	});

	document.querySelectorAll(".stage").forEach((button) => {
		button.addEventListener("click", () => {
			state.activeStage = Number(button.dataset.stage);
			document.querySelectorAll(".stage").forEach((stageButton) => {
				const active = stageButton === button;
				stageButton.classList.toggle("active", active);
				stageButton.setAttribute("aria-selected", String(active));
			});
			
			byId("stage-kicker").textContent = stageCopy[state.activeStage][0];
			byId("stage-copy").textContent = stageCopy[state.activeStage][1];
			drawStage();
		});
	});

	window.addEventListener("resize", drawAll, { passive: true });
	updateLabels();
	drawAll();
})();
