const maxPhotoEdge = 192;
const photoBackground = '#f4ebe0';

export const photoProfiles = {
  hd: { budget: 4 * 1024 * 1024, steps: [[1600,.90],[1600,.84],[1440,.83],[1280,.80],[1024,.77],[800,.73]] },
  balanced: { budget: 2 * 1024 * 1024, steps: [[1280,.86],[1280,.80],[1120,.79],[960,.76],[800,.73],[640,.70]] },
  many: { budget: 1250 * 1024, steps: [[1080,.82],[1080,.76],[960,.75],[800,.73],[680,.70],[576,.67]] }
};

export function loadImage(url) {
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

export function cropRectangle(width, height, crop) {
  if (!crop) return [0, 0, width, height];
  const aspect = crop.aspect || width / height;
  const cropWidth = Math.min(width, height * aspect) / crop.zoom;
  const cropHeight = cropWidth / aspect;
  return [(width - cropWidth) * crop.x, (height - cropHeight) * crop.y, cropWidth, cropHeight];
}

function sourceUrl(source) { return typeof source === 'string' ? source : source.url; }

export function drawPhoto(canvas, image, crop, edge) {
  const area = cropRectangle(image.naturalWidth, image.naturalHeight, crop);
  [canvas.width, canvas.height] = fittedSize(area[2], area[3], edge);
  const context = canvas.getContext('2d');
  if (!context) throw Error('此浏览器无法处理照片，请用手机系统浏览器重试。');
  paintBackground(canvas, context);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, ...area, 0, 0, canvas.width, canvas.height);
}

async function detailError(blob, reference, area) {
  const url = URL.createObjectURL(blob);
  try {
    const image = await loadImage(url);
    const { canvas, context } = photoCanvas();
    canvas.width = area[2];
    canvas.height = area[3];
    context.drawImage(image, ...area, 0, 0, canvas.width, canvas.height);
    const decoded = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let difference = 0;
    for (let i = 0; i < decoded.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) difference += (decoded[i + channel] - reference[i + channel]) ** 2;
    }
    return difference;
  } finally { URL.revokeObjectURL(url); }
}

async function chooseCodec(canvas, webp, jpeg) {
  if (!webp || !jpeg) return webp || jpeg;
  if (jpeg.size <= webp.size) return jpeg;
  if (jpeg.size > webp.size * 1.5) return webp;
  // Compare a native-size patch of the chosen crop. Extra bytes are useful when they preserve detail.
  const width = Math.min(128, canvas.width);
  const height = Math.min(128, canvas.height);
  const area = [Math.floor((canvas.width - width) / 2), Math.floor((canvas.height - height) / 2), width, height];
  const reference = canvas.getContext('2d').getImageData(...area).data;
  const [webpError, jpegError] = await Promise.all([detailError(webp, reference, area), detailError(jpeg, reference, area)]);
  return jpegError < webpError * .7 ? jpeg : webp;
}

async function encodePhoto(source, [edge, quality]) {
  const image = await loadImage(sourceUrl(source));
  const canvas = document.createElement('canvas');
  try {
    drawPhoto(canvas, image, source.crop, edge);
    const encode = (type) => new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob?.type === type ? blob : null), type, quality));
    const [webp, jpeg] = await Promise.all([encode('image/webp'), encode('image/jpeg')]);
    const blob = await chooseCodec(canvas, webp, jpeg);
    if (!blob) throw Error('此浏览器无法生成照片，请用手机系统浏览器重试。');
    return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height };
  } finally {
    canvas.width = canvas.height = 0;
    image.removeAttribute('src');
  }
}

export async function preparePhotoFiles(sources, mode) {
  const { steps, budget } = photoProfiles[mode] || photoProfiles.hd;
  const entries = [];
  for (const source of sources) entries.push({ source, level: 0, encoded: await encodePhoto(source, steps[0]) });
  const bytes = () => entries.reduce((total, item) => total + item.encoded.bytes.length, 0);
  while (bytes() > budget) {
    const next = entries.filter(({ level }) => level + 1 < steps.length)
      .sort((a, b) => b.encoded.bytes.length - a.encoded.bytes.length)[0];
    if (!next) throw Error('在所选模式的清晰度下，照片超出礼物容量。请调整裁剪范围、少选几张或换用另一档。');
    const candidate = await encodePhoto(next.source, steps[++next.level]);
    if (candidate.bytes.length < next.encoded.bytes.length) next.encoded = candidate;
  }
  return entries.map(({ encoded }) => encoded);
}

export async function compressSharedPhoto(source, maxBytes) {
  const image = await loadImage(sourceUrl(source));
  const { canvas, context } = photoCanvas();
  const area = cropRectangle(image.naturalWidth, image.naturalHeight, source.crop);
  let previousSize;
  for (const edge of [maxPhotoEdge, 160, 128, 104, 80]) {
    const [width, height] = fittedSize(area[2], area[3], edge);
    if (previousSize?.[0] === width && previousSize[1] === height) continue;
    previousSize = [width, height];
    canvas.width = width;
    canvas.height = height;
    paintBackground(canvas, context);
    context.drawImage(image, ...area, 0, 0, width, height);
    const jpeg = await fitJpeg(canvas, maxBytes);
    if (jpeg) return jpeg;
  }
  throw Error('照片和文字放不进同一个分享链接。请缩短祝福或电子信，再生成链接。');
}

export async function compressSharedAlbum(urls, maxBytes) {
  const thumbnails = [];
  for (const source of urls) {
    const image = await loadImage(sourceUrl(source));
    const canvas = document.createElement('canvas');
    drawPhoto(canvas, image, source.crop, maxPhotoEdge);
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
