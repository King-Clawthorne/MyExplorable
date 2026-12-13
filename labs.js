(() => {
	const get = id => document.getElementById(id);
	function bind(ids, update) {
		for (const id of ids) get(id).addEventListener("input", update);
		update();
	}

	function progress() {
		get("progress").style.width = 100 * scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight) + "%";
	}

	addEventListener("scroll", progress, {passive:true});
	addEventListener("resize", progress);
	progress();
	
	get("split").addEventListener("keydown", event => {
		if (event.key.startsWith("Arrow")) event.preventDefault();
	});
	
	bind(["split"], () => get("split").parentElement.style.setProperty("--split", get("split").value + "%"));

	let selected = 4;
	for (let i = 0; i < 9; i++) {
		get("sourceRow").append(document.createElement("span"));
		const button = document.createElement("button");
		button.onclick = () => { selected = i; pixels(); };
		get("resultRow").append(button);
	}
	
	const fmt = n => Number(n.toFixed(2));
	function pixels() {
		const source = [0,0,0,8,0,get("second").checked ? 8 : 0,0,0,0];
		const side = get("share").value / 100;
		const weights = [side, 1 - 2 * side, side];
		const neighbours = i => [source[i-1] || 0, source[i], source[i+1] || 0];
		const result = source.map((_,i) => neighbours(i).reduce((sum,n,j) => sum + n * weights[j], 0));
		function paint(cell, value, active) {
			cell.textContent = fmt(value);
			cell.style.background = 'hsl(230 55% ' + (12 + 10 * value) + '%)';
			cell.style.color = value >= 5 ? "#10132a" : "white";
			cell.classList.toggle("active", active);
		}
		
		source.forEach((n,i) => {
			paint(get("sourceRow").children[i], n, Math.abs(selected-i) <= 1);
			const cell = get("resultRow").children[i];
			paint(cell, result[i], selected === i);
			cell.setAttribute("aria-pressed", selected === i);
			cell.setAttribute("aria-label", "Pixel " + (i+1) + ", " + fmt(result[i]) + " units");
		});
		
		get("sum").textContent = neighbours(selected).map((n,j) => n + " x " + fmt(weights[j])).join(" + ") + " = " + fmt(result[selected]);
		get("shareLabel").textContent = get("share").value + "%";
		get("total").textContent = "Total light  ·  " + (8 + source[5]) + " in  →  " + fmt(result.reduce((a,b) => a+b)) + " out";
	}

	bind(["share","second"], pixels);
	bind(["cycles","sigma"], () => {
		const cycles = +get("cycles").value;
		const sigma = +get("sigma").value / 100;
		const gain = Math.exp(-2 * (Math.PI * cycles * sigma) ** 2);
		function wave(id, amplitude) {
			const stops = Array.from({length:65}, (_,i) => "hsl(230 0% " + (50 + 50 * amplitude * Math.cos(i * Math.PI / 32)) + "%)");
			get(id).style.backgroundImage = "linear-gradient(to right," + stops.join(",") + ")";
			get(id).style.backgroundSize = (100 / cycles) + "% 100%";
		}

		wave("waveIn", 1);
		wave("waveOut", gain);
		get("cyclesLabel").textContent = cycles;
		get("sigmaLabel").textContent = get("sigma").value + "%";
		get("contrast").textContent = (gain < .001 ? "<0.1" : (100 * gain).toFixed(1)) + "% of the original contrast remains";
	});

	bind(["dispersion-amount"], () => {
		const delta = get("dispersion-amount").value / 2;
		get("radii").textContent = "First dark ring at this setting · Violet " + (46-delta) + " px, green 46 px, red " + (46+delta) + " px.";
	});

	bind(["widthChoice"], () => {
		const width = Number(get("widthChoice").value);
		const required = 480 + width - 1;
		const size = 2 ** Math.ceil(Math.log2(required));
		get("widthLabel").textContent = width + " px";
		get("needed").textContent = required + " x " + required;
		get("gridSize").textContent = size + " x " + size;
		get("fftSquare").style.width = 100 * size / 1024 + "%";
		get("neededSquare").style.width = 100 * required / size + "%";
		get("neededSquare").firstElementChild.style.width = 100 * 480 / required + "%";
		get("work").textContent = (width ** 2).toLocaleString("en-US") + " neighbours per output pixel with direct convolution. " + (size ** 2).toLocaleString("en-US") + " cells per FFT grid.";
	});

	const questions = [
		["A lamp on the left casts a ghost on the right.", "Add black padding", "Reduce spectral spread", 0, "The FFT repeats the frame. Extra space catches the halo before it wraps around. Changing colour separation leaves the repeating boundary in place."],
		["The red ring sits too far outside the violet one.", "Dim the source", "Reduce spectral spread", 1, "Spread sets the distance between the two rings. Dimming changes how easily you see them, but their radii stay fixed."],
		["Every distant lamp needs six spikes.", "Draw hexagonal lamps", "Use a hexagonal aperture", 1, "A point source reveals the shape of the lens response. The aperture gives every point the same six rays."]
	];

	const solved = new Set();
	const score = document.createElement("output");
	for (const [title,a,b,correct,reason] of questions) {
		const box = document.createElement("fieldset");
		const legend = document.createElement("legend");
		legend.textContent = title;
		box.append(legend);
		const feedback = document.createElement("output");
		[a,b].forEach((answer,i) => {
			const button = document.createElement("button");
			button.textContent = answer;
			button.onclick = () => {
				for (const item of box.querySelectorAll("button")) item.setAttribute("aria-pressed", item === button);
				if (i === correct) solved.add(title);
				else solved.delete(title);
				feedback.textContent = (i === correct ? "Exactly. " : "Try the other change. ") + reason;
				score.textContent = solved.size + " of 3 solved";
			};

			box.append(button);
		});

		box.append(feedback);
		get("questions").append(box);
	}

	get("questions").append(score);
})();
