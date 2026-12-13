# How FFT Bloom Makes Light Spill Over

An interactive explorable explanation of convolution-based bloom accelerated with a discrete 2D fast Fourier transform (FFT), and wavelength-dependent spectral dispersion. Bright point sources are convolved with normalized Airy point-spread functions and the dispersion view integrates 31 samples from 400 to 700 nm.

![Thumbnail](assets/spectral-point.png)

## Run locally

Open `index.html` in a modern browser. No build step or dependencies are required. Browsers without floating-point WebGL 2 render targets show static illustrations instead of interactive previews.

## Explore

Allow about ten minutes for the article and experiments.

- Slide between the original and processed orbital photograph.
- Trace a nine-pixel convolution and measure contrast loss across spatial frequencies.
- Explore how kernel width affects FFT grid size, then diagnose three rendering problems.
- Adjust the brightness and glow radius of a point source.
- Change the point spread kernel width in the FFT convolution diagram.
- Adjust spectral spread to explore wavelength-dependent chromatic dispersion.

## Files

- `labs.js` Photo comparison, pixel and frequency experiments, and quiz.
- `index.html` Accessible page structure and explainer content.
- `styles.css` Responsive layout, typography, and visual design.
- `gpu.js` WebGL 2 shaders and FFT rendering passes.
- `script.js` Canvas visualizations and interaction logic.
- `cie1931.js` CIE color matching functions.

Spectral weights use the [CIE 1931 2-degree standard observer](https://doi.org/10.25039/CIE.DS.xvudnb9b), sampled at 10 nm and converted from XYZ to linear sRGB. Signed contributions are retained during integration and clipped for display. The offline photograph renderer normalizes each integrated color channel to preserve the input image's white balance.
