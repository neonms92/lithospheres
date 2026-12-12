// Google Fonts loading. Fonts are loaded on demand from fonts.googleapis.com.

export const FONT_LIST = [
  // Sans
  'Roboto', 'Open Sans', 'Montserrat', 'Lato', 'Poppins', 'Raleway', 'Nunito', 'Inter',
  'Oswald', 'Bebas Neue', 'Anton', 'Archivo Black', 'Fredoka', 'Quicksand', 'Rubik', 'Work Sans',
  // Serif
  'Playfair Display', 'Merriweather', 'Lora', 'EB Garamond', 'Cormorant Garamond', 'Libre Baskerville',
  'Abril Fatface', 'Cinzel', 'DM Serif Display', 'Roboto Slab', 'Zilla Slab',
  // Script & handwriting
  'Dancing Script', 'Pacifico', 'Great Vibes', 'Sacramento', 'Satisfy', 'Allura', 'Parisienne',
  'Kaushan Script', 'Lobster', 'Caveat', 'Shadows Into Light', 'Indie Flower', 'Amatic SC',
  'Permanent Marker', 'Homemade Apple', 'Courgette', 'Cookie', 'Alex Brush', 'Pinyon Script',
  // Display & fun
  'Bangers', 'Righteous', 'Lilita One', 'Bungee', 'Monoton', 'Press Start 2P', 'Special Elite',
  'Creepster', 'Fredericka the Great', 'Luckiest Guy', 'Rye', 'Uncial Antiqua', 'UnifrakturMaguntia',
  'Black Ops One', 'Audiowide', 'Orbitron',
];

const requested = new Set();

/**
 * Load a Google Font family. Resolves to true once the given weight is usable on canvas.
 * Weights the family doesn't offer fall back to the closest one the browser picks.
 */
export async function loadGoogleFont(family, weight = 400) {
  family = family.trim();
  if (!family) return false;
  if (!requested.has(family)) {
    requested.add(family);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    // Ask for the whole weight range; families without a variable axis simply return what they have.
    const fam = encodeURIComponent(family).replace(/%20/g, '+');
    link.href = `https://fonts.googleapis.com/css2?family=${fam}:wght@400;700&display=block`;
    const ok = await new Promise((resolve) => {
      link.onload = () => resolve(true);
      link.onerror = () => resolve(false);
      document.head.appendChild(link);
    });
    if (!ok) {
      // Some families (single-weight display fonts) reject a wght range; retry plain.
      link.remove();
      const plain = document.createElement('link');
      plain.rel = 'stylesheet';
      plain.href = `https://fonts.googleapis.com/css2?family=${fam}&display=block`;
      const ok2 = await new Promise((resolve) => {
        plain.onload = () => resolve(true);
        plain.onerror = () => resolve(false);
        document.head.appendChild(plain);
      });
      if (!ok2) { requested.delete(family); plain.remove(); return false; }
    }
  }
  try {
    const faces = await document.fonts.load(`${weight} 48px "${family}"`);
    return faces.length > 0;
  } catch {
    return false;
  }
}
