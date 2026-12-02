// Lazy-load the software decoder so scanning also works without BarcodeDetector
// (including iPhone browsers), without adding it to the dashboard's first load.
let decoderModule;
export async function createBarcodeReader() {
  decoderModule ||= import('@zxing/browser').catch((error) => { decoderModule = null; throw error; });
  const { BrowserMultiFormatReader } = await decoderModule;
  return new BrowserMultiFormatReader();
}

export function normalizeBarcode(value) {
  return String(value ?? '').trim().replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) - (digit <= '٩' ? 0x0660 : 0x06f0)));
}

export function readBarcodeFrame(reader, source, canvas) {
  const width = source.videoWidth || source.naturalWidth || source.width;
  const height = source.videoHeight || source.naturalHeight || source.height;
  if (!width || !height) return null;
  const scale = Math.min(1, 1600 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas unavailable');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  try {
    return normalizeBarcode(reader.decodeFromCanvas(canvas).getText()) || null;
  } catch (error) {
    // getKind is stable in minified builds; constructor.name is not.
    if (['NotFoundException', 'ChecksumException', 'FormatException'].includes(error.getKind?.())) return null;
    throw error;
  }
}

function cameraError(error) {
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error?.name)) return 'permission';
  if (['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(error?.name)) return 'noCamera';
  if (['NotReadableError', 'TrackStartError'].includes(error?.name)) return 'busyCamera';
  return 'cameraError';
}

// Return a stop handle synchronously: a permission prompt can resolve long after
// the dialog closes or a cached workspace tab becomes inactive.
export function startBarcodeCamera(video, { onResult, onError, onState }) {
  let stopped = false;
  let stream;
  let timer;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => { track.removeEventListener('ended', ended); track.stop(); });
    if (video.srcObject === stream) video.srcObject = null;
    stream = null;
  };
  const fail = (key) => { if (stopped) return; stop(); onError(key); };
  const ended = () => fail('cameraError');
  const start = async () => {
    if (globalThis.isSecureContext === false) return fail('secure');
    if (!navigator.mediaDevices?.getUserMedia) return fail('unavailable');
    onState('starting');
    try {
      let acquired;
      try {
        acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      } catch (error) {
        if (stopped || !['OverconstrainedError', 'ConstraintNotSatisfiedError'].includes(error?.name)) throw error;
        // Some mobile camera drivers reject even ideal rear-camera / size preferences.
        // Retry only unsupported constraints, never a permission denial or busy camera.
        acquired = await navigator.mediaDevices.getUserMedia({ audio: false, video: true });
      }
      if (stopped) { acquired.getTracks().forEach((track) => track.stop()); return; }
      stream = acquired;
      stream.getVideoTracks().forEach((track) => track.addEventListener('ended', ended));
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
    } catch (error) { fail(cameraError(error)); return; }
    if (stopped) return;
    let reader;
    try { reader = await createBarcodeReader(); } catch { fail('decoderError'); return; }
    if (stopped) return;
    onState('scanning');
    const canvas = document.createElement('canvas');
    const scan = () => {
      if (stopped) return;
      try {
        const code = readBarcodeFrame(reader, video, canvas);
        if (code) { stop(); onResult(code); return; }
      } catch { fail('cameraError'); return; }
      timer = setTimeout(scan, 300);
    };
    scan();
  };
  void start();
  return { stop };
}

export async function decodeBarcodePhoto(file, signal) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  let abort;
  try {
    await new Promise((resolve, reject) => {
      abort = () => reject(new DOMException('Cancelled', 'AbortError'));
      if (signal?.aborted) { abort(); return; }
      signal?.addEventListener('abort', abort, { once: true });
      image.onload = resolve;
      image.onerror = () => reject(new Error('Image could not be opened'));
      image.src = url;
    });
    const reader = await createBarcodeReader();
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    return readBarcodeFrame(reader, image, document.createElement('canvas'));
  } finally {
    signal?.removeEventListener('abort', abort);
    image.onload = null;
    image.onerror = null;
    image.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

// A deliberately bounded GS1 element-string parser. Unrecognised AIs fail closed.
// Plain EAN/UPC/internal SKU strings keep their existing identity.
export function parseReceivingBarcode(raw) {
  const code = normalizeBarcode(raw);
  if (!code || code.length > 200) throw new Error('Invalid scan code');
  const marked = /^\](?:C1|d2|Q3)/.test(code);
  const parenthesized = /^\(\d{2,4}\)/.test(code);
  if (!marked && !parenthesized && !code.includes('\x1d')) {
    if (/[\x00-\x1f\x7f]/.test(code)) throw new Error('Invalid scan code');
    return { code, gtin: null, batch: '', expiry: '', serial: '', weightKg: null };
  }
  let rest = marked ? code.slice(3) : code;
  const fields = {};
  const readAI = (ai, value) => {
    if (Object.hasOwn(fields, ai)) throw new Error('Duplicate GS1 field');
    const fixed = ai === '01' ? 14 : ai === '17' || /^310[0-5]$/.test(ai) ? 6 : null;
    if (fixed !== null ? !new RegExp('^\\d{' + fixed + '}$').test(value) : !['10','21'].includes(ai) || !/^[\x21-\x7e]{1,20}$/.test(value)) throw new Error('Invalid or unsupported GS1 field: ' + ai);
    fields[ai] = value;
  };
  if (parenthesized) {
    while (rest) {
      const match = rest.match(/^\((\d{2,4})\)([^()]*)/);
      if (!match) throw new Error('Invalid GS1 element string');
      readAI(match[1], match[2]); rest = rest.slice(match[0].length);
    }
  } else {
    while (rest) {
      const ai = rest.match(/^(01|17|10|21|310[0-5])/)?.[0];
      if (!ai) throw new Error('Unsupported GS1 element string');
      rest = rest.slice(ai.length);
      const fixed = ai === '01' ? 14 : ai === '17' || ai.startsWith('310') ? 6 : null;
      const boundary = fixed ?? (rest.indexOf('\x1d') < 0 ? rest.length : rest.indexOf('\x1d'));
      readAI(ai, rest.slice(0, boundary)); rest = rest.slice(boundary);
      if (rest.startsWith('\x1d')) rest = rest.slice(1);
    }
  }
  const gtin = fields['01'];
  if (!gtin) throw new Error('GS1 GTIN is required');
  if (!validGtin(gtin)) throw new Error('Invalid GTIN check digit');
  let expiry = '';
  if (fields['17']) {
    const v = fields['17'], year = 2000 + Number(v.slice(0,2)), month = Number(v.slice(2,4)), day = Number(v.slice(4,6));
    const last = new Date(Date.UTC(year,month,0)).getUTCDate();
    if (month < 1 || month > 12 || day < 1 || day > last) throw new Error('Invalid GS1 expiry date');
    expiry = year + '-' + String(month).padStart(2,'0') + '-' + String(day).padStart(2,'0');
  }
  const weights = Object.keys(fields).filter(k=>k.startsWith('310'));
  if (weights.length > 1) throw new Error('Conflicting GS1 weight fields');
  const weightKg = weights.length ? Number(fields[weights[0]]) / 10**Number(weights[0][3]) : null;
  return { code: gtin, gtin, batch: fields['10'] || '', expiry, serial: fields['21'] || '', weightKg };
}
export function receivingBarcodeCandidates(parsed) {
  if (!parsed.gtin) return [parsed.code];
  // Equivalent GTIN-14 / EAN-13 / UPC-A / EAN-8 only when padding is zero.
  return [14,13,12,8].filter(n => parsed.gtin.slice(0,14-n).split('').every(d=>d==='0')).map(n=>parsed.gtin.slice(-n));
}

function validGtin(code) {
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(code)) return false;
  const check = [...code.slice(0, -1)].reverse().reduce((n, d, i) => n + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - check % 10) % 10 === Number(code.at(-1));
}

// ZXing can normalize EAN-13 with a leading zero to UPC-A. Expand only
// checksum-valid GTINs and only by zero-padding; arbitrary numeric SKUs are exact.
export function equivalentProductBarcodes(parsed) {
  if (parsed.gtin) return receivingBarcodeCandidates(parsed);
  if (!validGtin(parsed.code)) return [parsed.code];
  return receivingBarcodeCandidates({ gtin: parsed.code.padStart(14, '0') });
}
