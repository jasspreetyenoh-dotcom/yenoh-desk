"use client";

import { useEffect, useRef, useState } from "react";

// Check in / check out with a live selfie.
//  - Only the live camera is used (no choosing a photo from the gallery).
//  - The photo is shrunk to a small JPEG in the browser before it is sent.
//  - If the camera is blocked or missing, the person can continue without a photo.
//    That is saved as "no photo" so the owner can see it.
export default function SelfieAttendance({ mode, action, keepDays = 90 }) {
  const label = mode === "in" ? "Check in" : "Check out";
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState("starting"); // starting | live | captured | blocked
  const [shot, setShot] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const close = () => {
    stopCamera();
    setOpen(false);
    setPhase("starting");
    setShot("");
    setProblem("");
  };

  // Start the camera whenever the screen is open and we are in the "starting" phase.
  useEffect(() => {
    if (!open || phase !== "starting") return;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          const err = new Error("no camera support");
          err.name = "NotSupportedError";
          throw err;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }
        setPhase("live");
      } catch (e) {
        if (cancelled) return;
        setProblem(e.name === "NotAllowedError" ? "blocked" : e.name === "NotFoundError" ? "missing" : "other");
        setPhase("blocked");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, phase]);

  // Switch the camera off if the person leaves the page, and close on Escape.
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && open && close();
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  useEffect(() => () => stopCamera(), []);

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const w = 480;
    const h = Math.round((w * video.videoHeight) / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(video, 0, 0, w, h);
    setShot(canvas.toDataURL("image/jpeg", 0.72));
    stopCamera(); // camera off as soon as the photo is taken
    setPhase("captured");
  };

  const send = async (fd) => {
    setBusy(true);
    try {
      await action(fd);
    } finally {
      setBusy(false);
      close();
    }
  };

  const problemText = {
    blocked: "Desk cannot use your camera. Tap the lock or camera icon in your browser's address bar, allow the camera, then try again.",
    missing: "No camera was found on this device.",
    other: "The camera could not start.",
  }[problem];

  return (
    <>
      <button
        type="button"
        className={mode === "in" ? "btn" : "btn-sm btn-white"}
        onClick={() => {
          setPhase("starting");
          setOpen(true);
        }}
      >
        {label}
      </button>

      {open && (
        <div className="selfie-back" role="dialog" aria-modal="true" aria-label={`${label} with a selfie`}>
          <div className="selfie-box">
            <h2>{label}</h2>

            {(phase === "starting" || phase === "live") && (
              <>
                <div className="selfie-frame">
                  <video ref={videoRef} playsInline muted autoPlay className="selfie-video selfie-live" />
                  {phase === "starting" && <p className="selfie-wait">Starting the camera…</p>}
                </div>
                <p className="muted">Look at the camera, then tap Take photo.</p>
                <div className="acts">
                  <button type="button" className="btn" disabled={phase !== "live"} onClick={takePhoto}>
                    Take photo
                  </button>
                  <button type="button" className="linkbtn" onClick={close}>Cancel</button>
                </div>
              </>
            )}

            {phase === "captured" && (
              <form action={send}>
                <input type="hidden" name="photo" value={shot} />
                <div className="selfie-frame">
                  <img src={shot} alt="Your photo" className="selfie-video" />
                </div>
                <p className="muted">Is this you? Check that your face is clear.</p>
                <div className="acts">
                  <button className="btn" disabled={busy}>{busy ? "Saving…" : `Confirm ${label.toLowerCase()}`}</button>
                  <button
                    type="button"
                    className="btn-sm btn-white"
                    disabled={busy}
                    onClick={() => {
                      setShot("");
                      setPhase("starting");
                    }}
                  >
                    Retake
                  </button>
                  <button type="button" className="linkbtn" onClick={close}>Cancel</button>
                </div>
              </form>
            )}

            {phase === "blocked" && (
              <form action={send}>
                <input type="hidden" name="flag" value="no-camera" />
                <div className="msg err">{problemText}</div>
                <p className="muted" style={{ marginBottom: 12 }}>
                  You can continue without a photo, but it will be marked "no photo" for the owner.
                </p>
                <div className="acts">
                  <button type="button" className="btn-sm btn-white" onClick={() => setPhase("starting")}>Try again</button>
                  <button className="btn-sm" disabled={busy}>{busy ? "Saving…" : `${label} without photo`}</button>
                  <button type="button" className="linkbtn" onClick={close}>Cancel</button>
                </div>
              </form>
            )}

            <p className="muted selfie-privacy">
              Your photo is saved with the time and seen only by the owner and the people who check attendance. It is deleted after {keepDays} days.
            </p>
          </div>
        </div>
      )}
    </>
  );
}
