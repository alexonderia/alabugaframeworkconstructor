import {
  embedLocalImage as embed,
  isBuiltinAsset,
  resolveAssetUrl,
} from '@alabuga/framework/assets';
export const assetsBaseUrl = () => new URL('../assets/', location.href).href;

function dataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Не удалось прочитать материал.'));
    reader.readAsDataURL(blob);
  });
}

export async function embedLocalImage(src: string) {
  const options = { assetsBaseUrl: assetsBaseUrl() };
  let data: string;
  if (isBuiltinAsset(src) && /\.(png|jpe?g|webp|gif)$/i.test(src)) {
    // Keep the original compressed raster. Converting every photo to PNG can
    // exceed the Framework's inline image limit even for a small WebP file.
    const response = await fetch(resolveAssetUrl(src, options), {
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error('Не удалось загрузить материал: ' + src);
    data = await dataUrl(await response.blob());
  } else data = await embed(src, options);
  if (!data.startsWith('data:image/') || data.length <= 3000000) return data;

  // Recover PNGs produced by older releases without changing their pixel size
  // or transparency. The stored asset and its historical versions stay intact.
  const image = new Image();
  image.src = data;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  const compressed = canvas.toDataURL('image/webp', 0.95);
  if (compressed.length > 3000000)
    throw new Error('Материал слишком большой. Загрузите изображение меньшего размера.');
  return compressed;
}
