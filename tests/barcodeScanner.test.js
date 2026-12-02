// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import JsBarcode from 'jsbarcode';
import { createBarcodeReader, normalizeBarcode, readBarcodeFrame, startBarcodeCamera, parseReceivingBarcode, receivingBarcodeCandidates } from '@/lib/barcodeScanner';

function barcodePixels(code, format) {
  const output = {};
  JsBarcode(output, code, { format, displayValue: false });
  const bars = output.encodings.map((part) => part.data).join('');
  const width = bars.length * 3 + 60, height = 120;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 10; y < height - 10; y++) {
    for (let x = 30; x < width - 30; x++) {
      if (bars[Math.floor((x - 30) / 3)] !== '1') continue;
      const index = (y * width + x) * 4;
      data[index] = data[index + 1] = data[index + 2] = 0;
    }
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn(), getImageData: () => ({ data }) });
  return { width, height };
}

function media() {
  const track = { stop: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } };
}
const callbacks = () => ({ onState: vi.fn(), onResult: vi.fn(), onError: vi.fn() });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('software barcode decoding without a native BarcodeDetector', () => {
  it.each([['BC-000000000017', 'CODE128'], ['4006381333931', 'EAN13'], ['000742', 'CODE128'], ['0036000291452', 'EAN13', '036000291452']])('reads actual %s pixels', async (code, format, expected = code) => {
    vi.stubGlobal('BarcodeDetector', undefined);
    const source = barcodePixels(code, format);
    const reader = await createBarcodeReader();
    expect(readBarcodeFrame(reader, source, document.createElement('canvas'))).toBe(expected);
  });
  it('keeps leading zeroes and converts Arabic and Persian digits without numeric coercion', () => {
    expect(normalizeBarcode(' ۰۰۰۱۲٣ ')).toBe('000123');
    expect(normalizeBarcode('000742-ABC')).toBe('000742-ABC');
  });
  it('treats an empty frame as a retry but propagates unexpected decoder errors', () => {
    const source = barcodePixels('000742', 'CODE128');
    const reader = { decodeFromCanvas: () => { throw { getKind: () => 'NotFoundException' }; } };
    expect(readBarcodeFrame(reader, source, document.createElement('canvas'))).toBeNull();
    reader.decodeFromCanvas = () => { throw new Error('broken canvas'); };
    expect(() => readBarcodeFrame(reader, source, document.createElement('canvas'))).toThrow('broken canvas');
  });
});

describe('camera lifecycle', () => {
  it('releases a permission result received after navigation without playing or decoding', async () => {
    let resolve;
    const { stream, track } = media();
    const getUserMedia = vi.fn(() => new Promise((done) => { resolve = done; }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const video = { play: vi.fn() };
    const events = callbacks();
    const session = startBarcodeCamera(video, events);
    session.stop(); resolve(stream);
    await Promise.resolve();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.play).not.toHaveBeenCalled();
    expect(events.onResult).not.toHaveBeenCalled();
    expect(events.onError).not.toHaveBeenCalled();
  });
  it('shows a permission error without throwing or disabling manual input', async () => {
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')) } });
    const events = callbacks();
    startBarcodeCamera({}, events);
    await Promise.resolve();
    expect(events.onError).toHaveBeenCalledWith('permission');
  });
  it('falls back to a basic video stream when the mobile camera rejects preferred constraints', async () => {
    vi.useFakeTimers();
    await createBarcodeReader();
    const dimensions = barcodePixels('000742', 'CODE128');
    const { stream, track } = media();
    const getUserMedia = vi.fn().mockRejectedValueOnce(new DOMException('Unsupported constraints', 'OverconstrainedError')).mockResolvedValueOnce(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const video = { videoWidth: dimensions.width, videoHeight: dimensions.height, play: vi.fn().mockResolvedValue() };
    const events = callbacks();
    startBarcodeCamera(video, events);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenLastCalledWith({ audio: false, video: true });
    expect(events.onResult).toHaveBeenCalledWith('000742');
    expect(track.stop).toHaveBeenCalledOnce();
  });
  it('releases the camera if inline video playback fails', async () => {
    const { stream, track } = media();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } });
    const events = callbacks();
    const video = { play: vi.fn().mockRejectedValue(new DOMException('Cannot play', 'NotReadableError')) };
    startBarcodeCamera(video, events);
    await Promise.resolve(); await Promise.resolve();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    expect(events.onError).toHaveBeenCalledWith('busyCamera');
  });
  it('requests the rear camera without audio, decodes once, and stops all tracks', async () => {
    vi.useFakeTimers();
    await createBarcodeReader();
    const dimensions = barcodePixels('000742', 'CODE128');
    const { stream, track } = media();
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const video = { videoWidth: dimensions.width, videoHeight: dimensions.height, play: vi.fn().mockResolvedValue() };
    const events = callbacks();
    const session = startBarcodeCamera(video, events);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false, video: expect.objectContaining({ facingMode: { ideal: 'environment' } }) }));
    expect(video.playsInline).toBe(true);
    expect(events.onResult).toHaveBeenCalledOnce();
    expect(events.onResult).toHaveBeenCalledWith('000742');
    expect(track.stop).toHaveBeenCalledOnce();
    expect(video.srcObject).toBeNull();
    session.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(events.onResult).toHaveBeenCalledOnce();
  });
});

describe('bounded GS1 receiving decoder', () => {
  it('retains an ordinary SKU and leading zeroes', () => {
    expect(parseReceivingBarcode('000742')).toMatchObject({ code: '000742', gtin: null, weightKg: null });
  });
  it('decodes GTIN, expiration, lot and serial without changing product identity', () => {
    const parsed = parseReceivingBarcode('(01)04006381333931(17)271231(10)LOT-A(21)SER-1');
    expect(parsed).toMatchObject({ gtin: '04006381333931', expiry: '2027-12-31', batch: 'LOT-A', serial: 'SER-1' });
    expect(receivingBarcodeCandidates(parsed)).toEqual(['04006381333931', '4006381333931']);
  });
  it('reads scanner FNC1 separators and decimal weight', () => {
    const parsed = parseReceivingBarcode(']C1010400638133393110LOT-A\x1d172712313102000125');
    expect(parsed).toMatchObject({ batch: 'LOT-A', expiry: '2027-12-31', weightKg: 1.25 });
  });
  it.each(['(01)04006381333932', '(01)04006381333931(17)270231', '(01)04006381333931(99)abc', '(01)04006381333931(10)A(10)B'])('rejects malformed or unsupported element strings: %s', code => {
    expect(() => parseReceivingBarcode(code)).toThrow();
  });
});
