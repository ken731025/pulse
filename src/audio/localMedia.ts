/**
 * Capacitor iOS 以 capacitor:// 提供本機 mp3/mp4 時，fetch 會得到 status 0、ok false，
 * 但 body 其實是完整檔案。若只檢查 response.ok，J219 這類本機曲會被誤判成載入失敗。
 */
export function isSuccessfulMediaResponse(res: Pick<Response, 'ok' | 'status'>): boolean {
  return res.ok || res.status === 0 || res.status === 206;
}

export async function fetchMediaArrayBuffer(url: string): Promise<ArrayBuffer> {
  const primary = await fetch(url);
  if (isSuccessfulMediaResponse(primary)) {
    const buf = await primary.arrayBuffer();
    if (buf.byteLength > 0) return buf;
  }

  // 帶 Range 時，Capacitor iOS 會改回真正的 HTTP 206，可避開 status 0。
  const ranged = await fetch(url, { headers: { Range: 'bytes=0-' } });
  if (isSuccessfulMediaResponse(ranged)) {
    const buf = await ranged.arrayBuffer();
    if (buf.byteLength > 0) return buf;
  }

  throw new Error(`Failed to fetch media ${url} (HTTP ${primary.status})`);
}

export function copyDecodeBuffer(buffer: ArrayBuffer): ArrayBuffer {
  // iOS Safari / WKWebView 的 decodeAudioData 會 detach 傳入的 buffer，先複製較穩。
  return buffer.slice(0);
}
