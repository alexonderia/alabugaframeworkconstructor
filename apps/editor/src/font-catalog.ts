export const brandFontIds = [
  'alabuga-thin',
  'alabuga-extra-light',
  'alabuga-light',
  'alabuga-regular',
  'alabuga-medium',
  'alabuga-expanded-black',
  'alabuga-semiexpanded-bold',
  'alabuga-semiexpanded-extra-bold',
] as const;
export type BrandFontId = (typeof brandFontIds)[number];
export const brandFonts = {
  'alabuga-thin': { label: 'Alabuga Sans Thin', weight: 100, family: 'body' },
  'alabuga-extra-light': { label: 'Alabuga Sans Extra Light', weight: 200, family: 'body' },
  'alabuga-light': { label: 'Alabuga Sans Light', weight: 300, family: 'body' },
  'alabuga-regular': { label: 'Alabuga Sans Regular', weight: 400, family: 'body' },
  'alabuga-medium': { label: 'Alabuga Sans Medium', weight: 500, family: 'body' },
  'alabuga-expanded-black': {
    label: 'Alabuga Sans Expanded Black',
    weight: 900,
    family: 'heading',
  },
  'alabuga-semiexpanded-bold': {
    label: 'Alabuga Sans SemiExpanded Bold',
    weight: 700,
    family: 'heading',
  },
  'alabuga-semiexpanded-extra-bold': {
    label: 'Alabuga Sans SemiExpanded Extra Bold',
    weight: 800,
    family: 'heading',
  },
} as const;
export const googleFontIds = [
  'google-roboto',
  'google-open-sans',
  'google-montserrat',
  'google-inter',
  'google-noto-sans',
  'google-noto-serif',
  'google-pt-sans',
  'google-pt-serif',
  'google-rubik',
  'google-roboto-condensed',
] as const;
export type GoogleFontId = (typeof googleFontIds)[number];
export const googleFonts = {
  'google-roboto': { label: 'Roboto', weight: 400, family: 'body' },
  'google-open-sans': { label: 'Open Sans', weight: 400, family: 'body' },
  'google-montserrat': { label: 'Montserrat', weight: 400, family: 'body' },
  'google-inter': { label: 'Inter', weight: 400, family: 'body' },
  'google-noto-sans': { label: 'Noto Sans', weight: 400, family: 'body' },
  'google-noto-serif': { label: 'Noto Serif', weight: 400, family: 'body' },
  'google-pt-sans': { label: 'PT Sans', weight: 400, family: 'body' },
  'google-pt-serif': { label: 'PT Serif', weight: 400, family: 'body' },
  'google-rubik': { label: 'Rubik', weight: 400, family: 'body' },
  'google-roboto-condensed': { label: 'Roboto Condensed', weight: 400, family: 'body' },
} as const;
export const fontIds = [...brandFontIds, ...googleFontIds] as const;
export type FontId = (typeof fontIds)[number];
export const fonts = { ...brandFonts, ...googleFonts };
export const fontOptions = Object.fromEntries(fontIds.map((id) => [id, fonts[id].label]));
export function isBrandFont(value: string): value is BrandFontId {
  return Object.hasOwn(brandFonts, value);
}
export function isFont(value: string): value is FontId {
  return Object.hasOwn(fonts, value);
}

/** Keep old projects readable without offering their system fonts as new choices. */
export function fontSelection(value?: string) {
  if (!value || isFont(value)) return value ?? '';
  if (value === 'body') return 'alabuga-regular';
  if (value === 'heading') return 'alabuga-semiexpanded-extra-bold';
  return 'legacy';
}
export function fontChoices(value: string, inherited: string) {
  return {
    '': inherited,
    ...(value === 'legacy' ? { legacy: 'Сохранённый шрифт — выберите замену' } : {}),
    ...fontOptions,
  };
}
