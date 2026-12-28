import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  copyDecodeBuffer,
  fetchMediaArrayBuffer,
  isSuccessfulMediaResponse,
} from '../localMedia';

describe('localMedia Capacitor iOS fetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('把 Capacitor iOS 本機媒體的 HTTP 0 視為成功', () => {
    expect(isSuccessfulMediaResponse({ ok: false, status: 0 })).toBe(true);
    expect(isSuccessfulMediaResponse({ ok: true, status: 200 })).toBe(true);
    expect(isSuccessfulMediaResponse({ ok: true, status: 206 })).toBe(true);
    expect(isSuccessfulMediaResponse({ ok: false, status: 404 })).toBe(false);
  });

  it('status 0 但仍有完整 body 時可讀出音訊位元組', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 0,
        arrayBuffer: async () => bytes,
      }))
    );

    const result = await fetchMediaArrayBuffer('./tracks/j219/j219.mp3');
    expect(result.byteLength).toBe(4);
  });

  it('第一次失敗時改用 Range 請求重試', async () => {
    const bytes = new Uint8Array([9, 8, 7]).buffer;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        arrayBuffer: async () => new ArrayBuffer(0),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 206,
        arrayBuffer: async () => bytes,
      });
    vi.stubGlobal('fetch', fetchMock);

    const result = await fetchMediaArrayBuffer('./tracks/j219/j219.mp3');
    expect(result.byteLength).toBe(3);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][1]).toEqual({ headers: { Range: 'bytes=0-' } });
  });

  it('decode 前會複製 buffer，避免 iOS detach 原資料', () => {
    const original = new Uint8Array([5, 6, 7]).buffer;
    const copied = copyDecodeBuffer(original);
    expect(copied).not.toBe(original);
    expect(new Uint8Array(copied)).toEqual(new Uint8Array([5, 6, 7]));
  });
});
