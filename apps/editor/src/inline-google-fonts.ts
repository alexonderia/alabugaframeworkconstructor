import { googleFontAssets } from './google-font-assets';

const resources = new Map<string, Promise<string>>();
function embeddedFont(src: string) {
  let resource = resources.get(src);
  if (!resource) {
    resource = (async () => {
      const response = await fetch(src, { signal: AbortSignal.timeout(10000) });
      if (!response.ok)
        throw new Error('Не удалось загрузить шрифт для экспорта. Повторите попытку.');
      const buffer = await response.arrayBuffer();
      if (new DataView(buffer).getUint32(0) !== 0x774f4632)
        throw new Error('Файл шрифта повреждён. Обновите конструктор и повторите попытку.');
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Не удалось встроить шрифт в документ.'));
        reader.readAsDataURL(new Blob([buffer], { type: 'font/woff2' }));
      });
    })().catch((error) => {
      resources.delete(src);
      throw error;
    });
    resources.set(src, resource);
  }
  return resource;
}

/** Only bundled font URLs can be fetched; unused families stay out of exported HTML. */
export async function inlineGoogleFonts(css: string) {
  const sources = new Set(
    Object.values(googleFontAssets).flatMap((font) => font.faces.map((face) => face.src)),
  );
  const used = [...sources].filter((src) => css.includes(`url("${src}")`));
  const data = await Promise.all(used.map(async (src) => [src, await embeddedFont(src)] as const));
  for (const [src, value] of data) css = css.replaceAll(`url("${src}")`, `url("${value}")`);
  return css;
}
