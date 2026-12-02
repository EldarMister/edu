let detector;
// tracker.html carries the loader, WASM and model gzip-compressed (base64) to stay small;
// inflating restores the pinned bytes listed in provenance.json.
const unpack = async (packed, type) => {
  const response = await fetch(`data:application/gzip;base64,${packed}`);
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')), { headers: { 'Content-Type': type } }).blob();
};
onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      const [loader, wasm, model] = await Promise.all([
        unpack(data.loader, 'text/javascript'), unpack(data.wasm, 'application/wasm'), unpack(data.model, 'application/octet-stream'),
      ]);
      const wasmLoaderPath = URL.createObjectURL(loader), wasmBinaryPath = URL.createObjectURL(wasm);
      try {
        detector = await Vision.HandLandmarker.createFromOptions({ wasmLoaderPath, wasmBinaryPath }, {
          baseOptions: { modelAssetBuffer: new Uint8Array(await model.arrayBuffer()), delegate: 'CPU' }, runningMode: 'VIDEO', numHands: 1,
          minHandDetectionConfidence: 0.7, minHandPresenceConfidence: 0.7, minTrackingConfidence: 0.7,
        });
      } finally { URL.revokeObjectURL(wasmLoaderPath); URL.revokeObjectURL(wasmBinaryPath); }
      postMessage({ type: 'ready' });
    } else if (data.type === 'frame') {
      try {
        const started = performance.now();
        const result = detector.detectForVideo(data.bitmap, data.timestamp);
        postMessage({ type: 'sample', timestamp: data.timestamp, duration: performance.now() - started,
          sample: result.landmarks[0] ? { landmarks: result.landmarks[0], confidence: result.handedness[0]?.[0]?.score || 0, aspect: data.bitmap.width / data.bitmap.height } : null });
      } finally { data.bitmap.close(); }
    }
  } catch (error) { postMessage({ type: 'error', message: error.message }); }
};
