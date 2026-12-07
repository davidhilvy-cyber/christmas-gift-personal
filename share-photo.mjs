const maxPhotoEdge = 192;
const photoBackground = '#f4ebe0';

function loadImage(url) {
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(Error('照片无法读取，请重新选择。'));
    image.src = url;
  });
}

function photoCanvas() {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw Error('此浏览器无法处理照片，请用手机系统浏览器重试。');
  return { canvas, context };
}

function fittedSize(width, height, edge) {
  const scale = Math.min(1, edge / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function centerOffset(edge, size) {
  return Math.floor((edge - size) / 2);
}

function grid(count) {
  const columns = Math.ceil(Math.sqrt(count));
  return { columns, rows: Math.ceil(count / columns) };
}

async function fitJpeg(canvas, maxBytes) {
  for (const quality of [0.7, 0.48, 0.3, 0.18]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type !== 'image/jpeg') throw Error('此浏览器不能生成照片贴图，请用手机系统浏览器重试。');
    if (blob.size <= maxBytes) return new Uint8Array(await blob.arrayBuffer());
  }
  return null;
}

function paintBackground(canvas, context) {
  context.fillStyle = photoBackground;
  context.fillRect(0, 0, canvas.width, canvas.height);
}

export async function compressSharedPhoto(url, maxBytes) {
  const image = await loadImage(url);
  const { canvas, context } = photoCanvas();
  let previousSize;
  for (const edge of [maxPhotoEdge, 160, 128, 104, 80]) {
    const [width, height] = fittedSize(image.naturalWidth, image.naturalHeight, edge);
    if (previousSize?.[0] === width && previousSize[1] === height) continue;
    previousSize = [width, height];
    canvas.width = width;
    canvas.height = height;
    paintBackground(canvas, context);
    context.drawImage(image, 0, 0, width, height);
    const jpeg = await fitJpeg(canvas, maxBytes);
    if (jpeg) return jpeg;
  }
  throw Error('照片和文字放不进同一个分享链接。请缩短祝福或电子信，再生成链接。');
}

export async function compressSharedAlbum(urls, maxBytes) {
  const thumbnails = [];
  for (const url of urls) {
    const image = await loadImage(url);
    const { canvas, context } = photoCanvas();
    [canvas.width, canvas.height] = fittedSize(image.naturalWidth, image.naturalHeight, maxPhotoEdge);
    paintBackground(canvas, context);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.removeAttribute('src');
    thumbnails.push(canvas);
  }

  // All tiles share one JPEG header. Tile edges align to JPEG blocks to limit bleed.
  const { columns, rows } = grid(thumbnails.length);
  const { canvas, context } = photoCanvas();
  for (const edge of [144, 128, 112, 96, 80, 64, 48, 32]) {
    canvas.width = columns * edge;
    canvas.height = rows * edge;
    paintBackground(canvas, context);
    const dimensions = thumbnails.map((thumbnail, index) => {
      const [width, height] = fittedSize(thumbnail.width, thumbnail.height, edge);
      const x = (index % columns) * edge + centerOffset(edge, width);
      const y = Math.floor(index / columns) * edge + centerOffset(edge, height);
      context.drawImage(thumbnail, x, y, width, height);
      return [width, height];
    });
    const jpeg = await fitJpeg(canvas, maxBytes);
    if (jpeg) return { jpeg, dimensions };
  }
  throw Error('照片和文字放不进同一个分享链接。请缩短祝福，或减少要分享的照片。');
}

export async function openSharedAlbum({ jpeg, dimensions }) {
  const sheetUrl = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
  const photos = [];
  try {
    const sheet = await loadImage(sheetUrl);
    const { columns, rows } = grid(dimensions.length);
    const edge = sheet.naturalWidth / columns;
    if (!Number.isInteger(edge) || edge < 1 || edge > maxPhotoEdge ||
        sheet.naturalHeight !== rows * edge || dimensions.some(([width, height]) => width > edge || height > edge)) {
      throw Error('这个礼物的照片数据不完整，请向送礼人重新索取完整链接。');
    }
    const { canvas, context } = photoCanvas();
    for (const [index, [width, height]] of dimensions.entries()) {
      canvas.width = width;
      canvas.height = height;
      const x = (index % columns) * edge + centerOffset(edge, width);
      const y = Math.floor(index / columns) * edge + centerOffset(edge, height);
      context.drawImage(sheet, x, y, width, height, 0, 0, width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw Error('这个浏览器无法打开照片，请用手机系统浏览器重试。');
      photos.push(URL.createObjectURL(blob));
    }
    return photos;
  } catch (error) {
    photos.forEach((url) => URL.revokeObjectURL(url));
    throw error;
  } finally {
    URL.revokeObjectURL(sheetUrl);
  }
}
