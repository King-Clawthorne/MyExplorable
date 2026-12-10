# How FFT Bloom Makes Light Spill Over

An interactive explorable explanation of convolution-based bloom accelerated with a discrete 2D fast Fourier transform (FFT), and wavelength-dependent spectral dispersion. Bright point sources are convolved with normalized Airy point-spread functions and the dispersion view integrates 31 samples from 400 to 700 nm.

![Thumbnail](assets/spectral-point.png)

## Run locally

Open `index.html` in a modern browser. No build step or dependencies are required. WebGL 2 evaluates the circular aperture transfer function and the point-source spectrum, integrates the wavelength contributions, and runs a two-dimensional inverse FFT. Browsers without floating-point WebGL 2 render targets use the JavaScript FFT.

## Explore

- Drag the light source and adjust brightness, glow radius, and threshold.
- Change the point spread kernel width in the FFT convolution diagram.
- Adjust spectral spread to explore wavelength-dependent chromatic dispersion.
- Select pipeline stages to see how the bloom effect is assembled.

## Files

- `index.html` Accessible page structure and explainer content.
- `styles.css` Responsive layout, typography, and visual design.
- `gpu.js` WebGL 2 shaders and FFT rendering passes.
- `script.js` Canvas visualizations and interaction logic.
- `cie1931.js` CIE color matching functions.

Spectral weights use the [CIE 1931 2-degree standard observer](https://doi.org/10.25039/CIE.DS.xvudnb9b), sampled at 10 nm and converted from XYZ to linear sRGB. Signed contributions are retained during integration and clipped for display. The offline photograph renderer normalizes each integrated color channel to preserve the input image's white balance.
