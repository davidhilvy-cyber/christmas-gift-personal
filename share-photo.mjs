export async function compressSharedPhoto(url, maxBytes) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    image.onload = resolve;
    image.onerror = () => reject(Error('照片无法读取，请重新选择。'));
    image.src = url;
  });

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw Error('此浏览器无法压缩照片，请用手机系统浏览器重试。');
  const edge = Math.max(image.naturalWidth, image.naturalHeight);
  let previousScale;
  for (const maxEdge of [192, 160, 128, 104, 80]) {
    const scale = Math.min(1, maxEdge / edge);
    if (scale === previousScale) continue;
    previousScale = scale;
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.fillStyle = '#f4ebe0';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.7, 0.48, 0.3, 0.18]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob?.type !== 'image/jpeg') throw Error('此浏览器不能生成照片贴图，请用手机系统浏览器重试。');
      if (blob.size <= maxBytes) return new Uint8Array(await blob.arrayBuffer());
    }
  }
  throw Error('照片和文字放不进同一个分享链接。请缩短祝福或电子信，再生成链接。');
}
