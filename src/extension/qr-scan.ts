/**
 * The phone's QR scanner (24 Dec, owner: "How am I meant to scan the QR code if there's no QR scanner built into turboviewer on mobile?"): the camera in a
 * sheet over the page, read with jsQR (Apache-2.0, bundled). A page of its own bundle (qr-scan.js), loaded the first time it is used, only in the app.
 * Pictures are looked at here and never kept or sent.
 */
import jsQR from 'jsqr';

(window as unknown as { __tvScan?: (ok: (text: string) => boolean) => Promise<string> }).__tvScan = async (ok) => {
  const d = document, box = d.createElement('div'); box.className = 'qr-scan'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Scan a code');
  box.innerHTML = '<video playsinline muted></video><i class="qr-frame"></i><p>Point the camera at the code on the other device</p><button class="btn" type="button">Cancel</button>';
  const video = box.querySelector('video')!, note = box.querySelector('p')!;
  d.body.appendChild(box);
  let stream: MediaStream | null = null, done = false;
  const w = window as unknown as { __tvScanClose?: () => boolean };
  try {
    return await new Promise<string>((resolve) => {
      const end = (t: string) => { done = true; resolve(t); };
      box.querySelector('button')!.addEventListener('click', () => end(''));
      w.__tvScanClose = () => { end(''); return true; }; // Back
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false }).then(async (s) => {
        if (done) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s; video.srcObject = s; await video.play().catch(() => undefined);
        const c = d.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true })!;
        const look = () => {
          if (done) return;
          if (video.videoWidth) {
            const k = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight)); c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
            g.drawImage(video, 0, 0, c.width, c.height);
            const r = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
            if (r?.data) { if (ok(r.data)) { end(r.data); return; } note.textContent = 'That is not a TurboViewer code. Open Pair devices on the other device to see one.'; }
          }
          setTimeout(look, 120);
        };
        look();
      }).catch((e: unknown) => { note.textContent = (e as Error)?.name === 'NotAllowedError' ? 'TurboViewer may not use the camera. Allow it in Android’s app settings, or pair over Wi-Fi instead.' : 'The camera could not be opened. Pair over Wi-Fi instead.'; });
    });
  } finally { delete w.__tvScanClose; (stream as MediaStream | null)?.getTracks().forEach((t) => t.stop()); box.remove(); }
};
