import {ArrowLeft, Cpu, ShieldAlert, Wifi} from 'lucide-react';

interface HardwareSafetyViewProps {
  onBack: () => void;
}

export function HardwareSafetyView({onBack}: HardwareSafetyViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E335A] pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Monitor dashboard"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#243B6B] bg-[#0E1C36] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#15284D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back</span>
          </button>
          <div>
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Hardware Architecture &amp; Safety Notice
            </h1>
            <p className="text-xs text-slate-300">
              Smart glasses integration roadmap, network constraints, and prototype limitations
            </p>
          </div>
        </div>
      </div>

      {/* Safety Notice */}
      <section
        aria-labelledby="safety-disclaimer-heading"
        className="rounded-xl border border-amber-400/40 bg-amber-950/40 p-5 text-amber-50"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-amber-300" aria-hidden="true" />
          <div className="space-y-2">
            <h2 id="safety-disclaimer-heading" className="text-base font-bold text-white">
              Experimental Assistive Prototype Disclaimer
            </h2>
            <p className="text-sm leading-relaxed text-amber-100">
              AI Vision Assistant is an experimental engineering prototype. It is not a medical device and must never replace a white cane, guide dog, orientation and mobility training, or human assistance.
            </p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-amber-100/90">
              <li>
                Object recognition, staircase detection, and OCR can miss hazards or misclassify items in low light, glare, or motion blur.
              </li>
              <li>
                No detection never implies a path is clear or safe for travel.
              </li>
              <li>
                Approximate metric distances are geometric estimates only and require calibrated camera geometry plus known object dimensions.
              </li>
            </ul>
          </div>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Hardware Spec */}
        <section className="space-y-4 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Cpu className="h-5 w-5 text-blue-300" aria-hidden="true" />
            <h2>Wearable Smart Glasses Hardware Architecture</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-300">
            The modular camera-source layer lets this smartphone web application transition directly from the built-in rear camera to wearable spectacle hardware without changing AI recognition, OCR, or voice output logic.
          </p>
          <dl className="divide-y divide-[#1E335A] text-sm">
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Camera &amp; Wi-Fi Node</dt>
              <dd className="text-right font-semibold text-white">AI-Thinker ESP32-CAM (GC2145 · 320×240)</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Power Cell</dt>
              <dd className="text-right font-semibold text-white">3.7V 2000mAh Li-ion battery</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Charging &amp; Protection</dt>
              <dd className="text-right font-semibold text-white">TP4056 module with protection</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Voltage Regulation</dt>
              <dd className="text-right font-semibold text-white">MT3608 5V boost converter</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Control &amp; Mount</dt>
              <dd className="text-right font-semibold text-white">Physical ON/OFF switch on spectacle frame</dd>
            </div>
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="font-medium text-slate-300">Compute &amp; Audio Host</dt>
              <dd className="text-right font-semibold text-white">Android smartphone (AI, OCR, Speech)</dd>
            </div>
          </dl>
        </section>

        {/* Network & Mixed-Content Constraints */}
        <section className="space-y-4 rounded-xl border border-[#1E335A] bg-[#0E1C36] p-5">
          <div className="flex items-center gap-2 text-base font-semibold text-white">
            <Wifi className="h-5 w-5 text-blue-300" aria-hidden="true" />
            <h2>ESP32-CAM Networking, CORS &amp; HTTPS Constraints</h2>
          </div>
          <div className="space-y-3 text-sm leading-relaxed text-slate-300">
            <p>
              An HTTPS web app hosted on the public internet cannot directly fetch plain HTTP snapshots or streams from a local LAN IP such as{' '}
              <code className="rounded bg-[#081226] px-1.5 py-0.5 font-mono text-xs text-blue-200">
                http://10.202.59.116
              </code>{' '}
              because modern browsers enforce mixed-content and Private Network Access blocking. The ESP32 camera is never exposed publicly.
            </p>
            <p className="font-semibold text-white">Testing &amp; integration paths:</p>
            <ol className="list-decimal space-y-2 pl-5">
              <li>
                <strong className="text-white">Local Execution on Same Wi-Fi:</strong> Run <code className="font-mono text-xs text-blue-200">npm run dev</code> locally and open <code className="font-mono text-xs text-blue-200">http://localhost:3000</code>. The local-only server bridge safely relays <code className="font-mono text-xs text-blue-200">:81/stream</code> and <code className="font-mono text-xs text-blue-200">/capture</code> without exposing your camera publicly.
              </li>
              <li>
                <strong className="text-white">CORS Firmware Headers:</strong> Adding <code className="font-mono text-xs text-blue-200">Access-Control-Allow-Origin: *</code> on the ESP32-CAM server allows direct browser fetches on local HTTP networks.
              </li>
              <li>
                <strong className="text-white">Native Android Bridge / Local HTTPS Gateway:</strong> Wrap this PWA inside an Android Kotlin WebView or terminate HTTPS on a local Wi-Fi gateway for mobile field use.
              </li>
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
