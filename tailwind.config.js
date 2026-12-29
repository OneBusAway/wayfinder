import dotenv from 'dotenv';
import {
	contrastRatio,
	generatePalette,
	darkenColor,
	ensureContrast,
	readableOn
} from './src/lib/colorUtils.js';

dotenv.config();

const brand = process.env.COLOR_BRAND_PRIMARY || '#78aa36';
const brandAccent = process.env.COLOR_BRAND_ACCENT || '#486621';
const brandForeground = process.env.COLOR_BRAND_PRIMARY_FOREGROUND || '#ffffff';
const surface = process.env.COLOR_SURFACE || '#ffffff';
const surfaceDark = '#16191c';
// WCAG AA: 3:1 for the shape of a control, 4.5:1 for text.
const brandFillDark = ensureContrast(brand, surfaceDark, 3);

/** @type {import('tailwindcss').Config} */
export default {
	content: ['./src/**/*.{html,js,svelte,ts}'],

	theme: {
		extend: {
			colors: {
				brand,
				'brand-foreground': brandForeground,
				'brand-accent': brandAccent,
				// Text on the navigation bar, which is the accent color rather than the
				// brand color that COLOR_BRAND_PRIMARY_FOREGROUND was chosen for.
				'nav-foreground':
					contrastRatio(brandForeground, brandAccent) >= 4.5
						? brandForeground
						: readableOn(brandAccent),
				'brand-accent-dark': darkenColor(brandAccent, 0.15),

				// Surfaces (panels, page backgrounds, etc.)
				// the foreground color is the text color that goes on top of the surface
				// and must have good contrast with the background.
				surface,
				'surface-foreground': process.env.COLOR_SURFACE_FOREGROUND || '#000000',

				// Brand colors moved just far enough to be seen, or read, on each surface.
				'brand-fill-dark': brandFillDark,
				'brand-fill-dark-foreground': readableOn(brandFillDark),
				'brand-link': ensureContrast(brandAccent, surface, 4.5),
				'brand-link-dark': ensureContrast(brand, surfaceDark, 7),

				'surface-dark': surfaceDark,
				'surface-foreground-dark': '#f3f5f6',

				// dynamically generated from brand accent color
				primary: generatePalette(brandAccent)
			},
			rotate: {
				135: '135deg',
				225: '225deg'
			}
		}
	},

	plugins: [require('@tailwindcss/forms')],
	darkMode: 'class'
};
