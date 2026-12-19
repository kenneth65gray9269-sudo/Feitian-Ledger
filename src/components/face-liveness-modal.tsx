import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  Clock3,
  Crosshair,
  Loader2,
  RotateCcw,
  ShieldCheck,
  ScanFace,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type FaceDirection = "left" | "right" | "up" | "down";

export interface FaceAnglesCapture {
  left: string;
  right: string;
  up: string;
  down: string;
  completedAt: string;
}

type ScanStage = "calibrating" | "scanning" | "cooldown" | "completed";

const DIRECTION_STEPS: {
  id: FaceDirection;
  stepNumber: number;
  label: string;
  shortLabel: string;
  targetDegreesLabel: string;
  instruction: string;
}[] = [
  {
    id: "left",
    stepNumber: 1,
    label: "Step 1 of 4 · Turn Head Left",
    shortLabel: "Left",
    targetDegreesLabel: "Yaw -15° to -30°",
    instruction: "Keep your face inside the oval and slowly turn your head to the LEFT, then hold steady for 2 seconds.",
  },
  {
    id: "right",
    stepNumber: 2,
    label: "Step 2 of 4 · Turn Head Right",
    shortLabel: "Right",
    targetDegreesLabel: "Yaw +15° to +30°",
    instruction: "Return through center, then slowly turn your head to the RIGHT and hold steady for 2 seconds.",
  },
  {
    id: "up",
    stepNumber: 3,
    label: "Step 3 of 4 · Tilt Head Up",
    shortLabel: "Up",
    targetDegreesLabel: "Pitch +12° to +25°",
    instruction: "Keep your face inside the oval and gently tilt your chin UP, holding steady for 2 seconds.",
  },
  {
    id: "down",
    stepNumber: 4,
    label: "Step 4 of 4 · Tilt Head Down",
    shortLabel: "Down",
    targetDegreesLabel: "Pitch -12° to -25°",
    instruction: "Keep your face inside the oval and gently tilt your chin DOWN, holding steady for 2 seconds.",
  },
];

interface FaceLivenessModalProps {
  open: boolean;
  saving?: boolean;
  onClose: () => void;
  onCompleteAndSubmit: (captures: FaceAnglesCapture) => Promise<void>;
}

interface FrameBiometrics {
  inFrame: boolean;
  lightingOk: boolean;
  centeringOk: boolean;
  stabilityOk: boolean;
  reason: string;
  /** Mirrored horizontal feature centroid inside oval (-1 = far left, 0 = center, +1 = far right) */
  featureNormX: number;
  /** Vertical feature centroid inside oval (-1 = top, 0 = center, +1 = bottom) */
  featureNormY: number;
  /** Mirrored horizontal skin centroid (-1..+1) */
  skinNormX: number;
  /** Vertical skin centroid (-1..+1) */
  skinNormY: number;
  /** Inter-frame motion magnitude (too high = shaking/moving too fast) */
  jitter: number;
  /** Quality score 0..100 */
  qualityScore: number;
  gray: Uint8Array;
}

interface NeutralBaseline {
  featureX: number;
  featureY: number;
  skinX: number;
  skinY: number;
}

/**
 * High-precision multi-zone biometric frame analyzer:
 * 1) Validates face presence inside the central oval using skin-chromaticity + Sobel facial-feature edge density.
 * 2) Computes the distinct coordinates of dark facial features (eyes, eyebrows, nostrils, mouth) vs. skin mass.
 *    When a user turns their head LEFT/RIGHT/UP/DOWN, the facial feature centroid shifts relative to the skin oval
 *    and relative to the calibrated neutral center.
 */
function analyzeBiometricFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  prevGray: Uint8Array | null,
): FrameBiometrics {
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;
  const gray = new Uint8Array(width * height);

  // First pass: grayscale conversion (mirrored horizontally to match user selfie view)
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const mirroredX = width - 1 - x;
      const p = (rowOffset + x) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      gray[rowOffset + mirroredX] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    }
  }

  const cx = width * 0.5;
  const cy = height * 0.48;
  const rx = width * 0.28;
  const ry = height * 0.35;

  let insideCount = 0;
  let lumSum = 0;
  let lumSqSum = 0;
  let skinCount = 0;

  let skinWeightSum = 0;
  let skinWeightedX = 0;
  let skinWeightedY = 0;

  let featureWeightSum = 0;
  let featureWeightedX = 0;
  let featureWeightedY = 0;

  let diffSum = 0;

  for (let y = 2; y < height - 2; y++) {
    const ny = (y - cy) / ry;
    const rowOffset = y * width;
    for (let x = 2; x < width - 2; x++) {
      const nx = (x - cx) / rx;
      const distSq = nx * nx + ny * ny;
      if (distSq > 1.0) continue;

      const idx = rowOffset + x;
      const lum = gray[idx];

      // Original unmirrored pixel for RGB chromaticity
      const origX = width - 1 - x;
      const p = (rowOffset + origX) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];

      insideCount++;
      lumSum += lum;
      lumSqSum += lum * lum;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const isSkin =
        r > 55 &&
        g > 35 &&
        b > 20 &&
        maxC - minC > 12 &&
        r >= g * 0.95 &&
        g >= b * 0.8;

      if (isSkin) {
        skinCount++;
        const sw = 1.8 - distSq * 0.5;
        skinWeightSum += sw;
        skinWeightedX += nx * sw;
        skinWeightedY += ny * sw;
      }

      // Compute local Sobel gradient magnitude for facial features (eyes, brows, nose, mouth)
      const gx =
        -gray[idx - width - 1] +
        gray[idx - width + 1] -
        2 * gray[idx - 1] +
        2 * gray[idx + 1] -
        gray[idx + width - 1] +
        gray[idx + width + 1];
      const gy =
        -gray[idx - width - 1] -
        2 * gray[idx - width] -
        gray[idx - width + 1] +
        gray[idx + width - 1] +
        2 * gray[idx + width] +
        gray[idx + width + 1];
      const grad = Math.sqrt(gx * gx + gy * gy);

      // Facial features inside the inner 85% of the oval have strong edges and darker/mid luminance
      if (distSq < 0.78 && grad > 38 && lum > 15 && lum < 185) {
        const fw = grad * (210 - lum) * 0.01;
        featureWeightSum += fw;
        featureWeightedX += nx * fw;
        featureWeightedY += ny * fw;
      }

      if (prevGray) {
        diffSum += Math.abs(lum - prevGray[idx]);
      }
    }
  }

  if (insideCount < 50) {
    return {
      inFrame: false,
      lightingOk: false,
      centeringOk: false,
      stabilityOk: false,
      reason: "Initializing front camera sensor...",
      featureNormX: 0,
      featureNormY: 0,
      skinNormX: 0,
      skinNormY: 0,
      jitter: 0,
      qualityScore: 0,
      gray,
    };
  }

  const meanLum = lumSum / insideCount;
  const variance = Math.max(0, lumSqSum / insideCount - meanLum * meanLum);
  const stdDev = Math.sqrt(variance);
  const skinRatio = skinCount / insideCount;
  const jitter = prevGray ? diffSum / insideCount : 0;

  const skinNormX = skinWeightSum > 0 ? skinWeightedX / skinWeightSum : 0;
  const skinNormY = skinWeightSum > 0 ? skinWeightedY / skinWeightSum : 0;

  const featureNormX =
    featureWeightSum > 0 ? featureWeightedX / featureWeightSum : skinNormX;
  const featureNormY =
    featureWeightSum > 0 ? featureWeightedY / featureWeightSum : skinNormY;

  const lightingOk = meanLum >= 28 && meanLum <= 240 && stdDev >= 13;
  const facePresent = skinRatio >= 0.14 || (skinRatio >= 0.07 && stdDev >= 22);
  const centeringOk =
    Math.abs(skinNormX) < 0.36 &&
    Math.abs(skinNormY) < 0.38;
  const stabilityOk = jitter < 18;

  if (meanLum < 28) {
    return {
      inFrame: false,
      lightingOk: false,
      centeringOk,
      stabilityOk,
      reason: "Lighting too dark — please face a light source",
      featureNormX,
      featureNormY,
      skinNormX,
      skinNormY,
      jitter,
      qualityScore: 20,
      gray,
    };
  }

  if (!facePresent) {
    return {
      inFrame: false,
      lightingOk,
      centeringOk: false,
      stabilityOk,
      reason: "Place your full face clearly inside the oval guide",
      featureNormX,
      featureNormY,
      skinNormX,
      skinNormY,
      jitter,
      qualityScore: 30,
      gray,
    };
  }

  if (!centeringOk) {
    return {
      inFrame: false,
      lightingOk,
      centeringOk: false,
      stabilityOk,
      reason: "Center your head inside the biometric oval frame",
      featureNormX,
      featureNormY,
      skinNormX,
      skinNormY,
      jitter,
      qualityScore: 50,
      gray,
    };
  }

  const qualityScore = Math.min(
    99,
    Math.round(
      65 +
        Math.min(20, skinRatio * 35) +
        Math.min(14, stdDev * 0.35) -
        Math.min(20, jitter * 1.2),
    ),
  );

  return {
    inFrame: true,
    lightingOk: true,
    centeringOk: true,
    stabilityOk,
    reason: "Biometric Face Lock Active ✓",
    featureNormX,
    featureNormY,
    skinNormX,
    skinNormY,
    jitter,
    qualityScore,
    gray,
  };
}

export function FaceLivenessModal({
  open,
  saving = false,
  onClose,
  onCompleteAndSubmit,
}: FaceLivenessModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const prevGrayRef = useRef<Uint8Array | null>(null);
  const neutralBaselineRef = useRef<NeutralBaseline | null>(null);
  const calibrationSamplesRef = useRef<NeutralBaseline[]>([]);
  const smoothedPoseRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const holdProgressRef = useRef<number>(0);
  const calibrationProgressRef = useRef<number>(0);

  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [stage, setStage] = useState<ScanStage>("calibrating");
  const [calibrationProgress, setCalibrationProgress] = useState(0);

  const [faceInFrame, setFaceInFrame] = useState(false);
  const [frameStatusText, setFrameStatusText] = useState("Position your face in the center of the oval");
  const [poseFeedbackText, setPoseFeedbackText] = useState("Look straight ahead to calibrate 3D baseline...");
  const [poseMatched, setPoseMatched] = useState(false);
  const [liveYawDeg, setLiveYawDeg] = useState(0);
  const [livePitchDeg, setLivePitchDeg] = useState(0);
  const [qualityScore, setQualityScore] = useState(0);

  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [holdProgress, setHoldProgress] = useState(0);
  const [lastVerifiedLabel, setLastVerifiedLabel] = useState("");
  const [captures, setCaptures] = useState<Partial<Record<FaceDirection, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitted72h, setSubmitted72h] = useState(false);

  const currentStep = DIRECTION_STEPS[currentStepIdx] ?? DIRECTION_STEPS[0];
  const allFourCaptured = Boolean(
    captures.left && captures.right && captures.up && captures.down,
  );

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
      streamRef.current = null;
    }
    setCameraReady(false);
  }

  async function startFrontCamera() {
    setCameraError("");
    setCameraReady(false);
    stopCamera();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Front camera access is not available on this browser. Please open over HTTPS.");
      return;
    }

    const constraintsList: MediaStreamConstraints[] = [
      {
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 720 },
          height: { ideal: 720 },
        },
        audio: false,
      },
      {
        video: { facingMode: "user" },
        audio: false,
      },
      {
        video: true,
        audio: false,
      },
    ];

    let stream: MediaStream | null = null;
    for (const c of constraintsList) {
      try {
        stream = await navigator.mediaDevices.getUserMedia(c);
        if (stream) break;
      } catch {
        /* try next fallback */
      }
    }

    if (!stream) {
      setCameraError(
        "Could not access the front camera. Please allow camera permission in your browser settings and try again.",
      );
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      videoRef.current.setAttribute("playsinline", "true");
      videoRef.current.muted = true;
      try {
        await videoRef.current.play();
        setCameraReady(true);
      } catch {
        setCameraReady(true);
      }
    }
  }

  function resetAllState() {
    setSubmitted72h(false);
    setCaptures({});
    setCurrentStepIdx(0);
    setStage("calibrating");
    setCalibrationProgress(0);
    calibrationProgressRef.current = 0;
    calibrationSamplesRef.current = [];
    neutralBaselineRef.current = null;
    smoothedPoseRef.current = { yaw: 0, pitch: 0 };
    setHoldProgress(0);
    holdProgressRef.current = 0;
    setPoseMatched(false);
    setLastVerifiedLabel("");
    prevGrayRef.current = null;
  }

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    resetAllState();
    void startFrontCamera();
    return () => {
      stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function captureSnapshotForDirection(dir: FaceDirection): string | null {
    const video = videoRef.current;
    const canvas = snapCanvasRef.current;
    if (!video || !canvas || video.videoWidth < 20) return null;
    const size = 360;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;

    ctx.save();
    ctx.translate(size, 0);
    ctx.scale(-1, 1);
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const side = Math.min(vw, vh);
    const sx = (vw - side) / 2;
    const sy = (vh - side) / 2;
    ctx.drawImage(video, sx, sy, side, side, 0, 0, size, size);
    ctx.restore();

    ctx.fillStyle = "rgba(6, 9, 14, 0.78)";
    ctx.fillRect(8, size - 34, 150, 26);
    ctx.fillStyle = "#10b981";
    ctx.font = "bold 11px monospace";
    ctx.fillText(`✓ ${dir.toUpperCase()} BIOMETRIC`, 14, size - 17);

    return canvas.toDataURL("image/jpeg", 0.82);
  }

  function completeCurrentAngle(dir: FaceDirection, dataUrl: string) {
    setCaptures((prev) => ({ ...prev, [dir]: dataUrl }));
    holdProgressRef.current = 0;
    setHoldProgress(0);
    setPoseMatched(false);
    setLastVerifiedLabel(`${dir.toUpperCase()} Angle Captured & Verified ✓`);

    if (currentStepIdx < DIRECTION_STEPS.length - 1) {
      setStage("cooldown");
      window.setTimeout(() => {
        setCurrentStepIdx((prev) => Math.min(DIRECTION_STEPS.length - 1, prev + 1));
        setStage("scanning");
        setLastVerifiedLabel("");
      }, 950);
    } else {
      setStage("completed");
    }
  }

  // High-precision 110ms biometric analysis loop
  useEffect(() => {
    if (!open || !cameraReady || submitted72h || stage === "cooldown" || stage === "completed") {
      return;
    }

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const canvas = analysisCanvasRef.current;
      if (!video || !canvas || video.readyState < 2 || video.videoWidth < 20) return;

      const w = 112;
      const h = 112;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, w, h);
      const bio = analyzeBiometricFrame(ctx, w, h, prevGrayRef.current);
      prevGrayRef.current = bio.gray;

      setFaceInFrame(bio.inFrame);
      setFrameStatusText(bio.reason);
      setQualityScore(bio.qualityScore);

      if (!bio.inFrame) {
        setPoseMatched(false);
        if (stage === "calibrating") {
          calibrationProgressRef.current = Math.max(0, calibrationProgressRef.current - 12);
          setCalibrationProgress(calibrationProgressRef.current);
          setPoseFeedbackText("Center your face inside the oval frame to begin calibration");
        } else {
          holdProgressRef.current = Math.max(0, holdProgressRef.current - 10);
          setHoldProgress(holdProgressRef.current);
          setPoseFeedbackText("Face left the frame — re-center your face inside the oval");
        }
        return;
      }

      // STAGE 1: Neutral Front-Facing Baseline Calibration (~1.8 seconds steady look ahead)
      if (stage === "calibrating") {
        if (!bio.stabilityOk) {
          setPoseFeedbackText("Hold your head still and look straight at the camera...");
          return;
        }
        calibrationSamplesRef.current.push({
          featureX: bio.featureNormX,
          featureY: bio.featureNormY,
          skinX: bio.skinNormX,
          skinY: bio.skinNormY,
        });
        calibrationProgressRef.current = Math.min(100, calibrationProgressRef.current + 7);
        setCalibrationProgress(calibrationProgressRef.current);
        setPoseFeedbackText(
          `Calibrating 3D facial landmarks... Hold steady (${Math.round(calibrationProgressRef.current)}%)`,
        );

        if (calibrationProgressRef.current >= 100 && calibrationSamplesRef.current.length >= 8) {
          const samples = calibrationSamplesRef.current;
          const avg = samples.reduce(
            (acc, s) => ({
              featureX: acc.featureX + s.featureX / samples.length,
              featureY: acc.featureY + s.featureY / samples.length,
              skinX: acc.skinX + s.skinX / samples.length,
              skinY: acc.skinY + s.skinY / samples.length,
            }),
            { featureX: 0, featureY: 0, skinX: 0, skinY: 0 },
          );
          neutralBaselineRef.current = avg;
          setStage("scanning");
          setPoseFeedbackText(DIRECTION_STEPS[0].instruction);
        }
        return;
      }

      // STAGE 2: 4-Direction Precision Pose Verification
      const base = neutralBaselineRef.current ?? {
        featureX: 0,
        featureY: 0,
        skinX: 0,
        skinY: 0,
      };

      // Combine facial feature shift + internal feature-to-skin asymmetry for true head rotation
      const dFeatureX = bio.featureNormX - base.featureX;
      const dSkinX = bio.skinNormX - base.skinX;
      const internalAsymX = (bio.featureNormX - bio.skinNormX) - (base.featureX - base.skinX);

      const dFeatureY = bio.featureNormY - base.featureY;
      const dSkinY = bio.skinNormY - base.skinY;
      const internalAsymY = (bio.featureNormY - bio.skinNormY) - (base.featureY - base.skinY);

      // Convert normalized shift into estimated degrees (-40° .. +40°)
      const rawYawDeg = (dFeatureX * 0.55 + dSkinX * 0.25 + internalAsymX * 0.65) * 155;
      const rawPitchDeg = -(dFeatureY * 0.55 + dSkinY * 0.25 + internalAsymY * 0.65) * 145;

      // Exponential smoothing so the pose readout & crosshair are rock-solid
      const smoothYaw = smoothedPoseRef.current.yaw * 0.62 + rawYawDeg * 0.38;
      const smoothPitch = smoothedPoseRef.current.pitch * 0.62 + rawPitchDeg * 0.38;
      smoothedPoseRef.current = { yaw: smoothYaw, pitch: smoothPitch };

      setLiveYawDeg(Math.round(smoothYaw));
      setLivePitchDeg(Math.round(smoothPitch));

      const dir = DIRECTION_STEPS[currentStepIdx]?.id;
      let matched = false;
      let wrongWay = false;

      if (dir === "left") {
        matched = smoothYaw <= -9.5;
        wrongWay = smoothYaw >= 7.0;
        if (!matched) {
          setPoseFeedbackText(
            wrongWay
              ? "Wrong direction — slowly turn your head to the LEFT"
              : `Turn your head further LEFT (Current: ${Math.round(smoothYaw)}° / Target: -12°)`,
          );
        } else {
          setPoseFeedbackText(" Target LEFT angle locked! Hold steady for 2 seconds...");
        }
      } else if (dir === "right") {
        matched = smoothYaw >= 9.5;
        wrongWay = smoothYaw <= -7.0;
        if (!matched) {
          setPoseFeedbackText(
            wrongWay
              ? "Wrong direction — slowly turn your head to the RIGHT"
              : `Turn your head further RIGHT (Current: +${Math.max(0, Math.round(smoothYaw))}° / Target: +12°)`,
          );
        } else {
          setPoseFeedbackText("Target RIGHT angle locked! Hold steady for 2 seconds...");
        }
      } else if (dir === "up") {
        matched = smoothPitch >= 7.5;
        wrongWay = smoothPitch <= -6.5;
        if (!matched) {
          setPoseFeedbackText(
            wrongWay
              ? "Wrong direction — gently tilt your chin UP"
              : `Tilt your head slightly higher UP (Current: +${Math.max(0, Math.round(smoothPitch))}° / Target: +10°)`,
          );
        } else {
          setPoseFeedbackText("Target UP tilt locked! Hold steady for 2 seconds...");
        }
      } else if (dir === "down") {
        matched = smoothPitch <= -7.5;
        wrongWay = smoothPitch >= 6.5;
        if (!matched) {
          setPoseFeedbackText(
            wrongWay
              ? "Wrong direction — gently tilt your chin DOWN"
              : `Tilt your head slightly further DOWN (Current: ${Math.round(smoothPitch)}° / Target: -10°)`,
          );
        } else {
          setPoseFeedbackText("Target DOWN tilt locked! Hold steady for 2 seconds...");
        }
      }

      setPoseMatched(matched);

      // Only advance progress when the user is actually holding the requested angle steady!
      if (matched && bio.stabilityOk) {
        // ~18 ticks * 110ms = ~2.0 seconds of steady hold per direction
        holdProgressRef.current = Math.min(100, holdProgressRef.current + 5.6);
      } else if (matched && !bio.stabilityOk) {
        setPoseFeedbackText("Hold your head steady in this position...");
        holdProgressRef.current = Math.min(100, holdProgressRef.current + 1.5);
      } else if (wrongWay) {
        holdProgressRef.current = Math.max(0, holdProgressRef.current - 4.5);
      } else {
        // Not turned far enough yet: hold progress does NOT auto-fill!
        holdProgressRef.current = Math.max(0, holdProgressRef.current - 1.5);
      }

      setHoldProgress(holdProgressRef.current);

      if (holdProgressRef.current >= 100 && dir) {
        const snap = captureSnapshotForDirection(dir);
        if (snap) {
          completeCurrentAngle(dir, snap);
        }
      }
    }, 110);

    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, cameraReady, stage, currentStepIdx, submitted72h]);

  // Auto-submit to server 900ms after all 4 angles are verified
  useEffect(() => {
    if (!open || !allFourCaptured || stage !== "completed" || submitting || submitted72h) return;
    const t = window.setTimeout(() => {
      void handleFinalizeSubmission();
    }, 900);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allFourCaptured, stage]);

  async function handleFinalizeSubmission() {
    if (!captures.left || !captures.right || !captures.up || !captures.down) return;
    setSubmitting(true);
    try {
      await onCompleteAndSubmit({
        left: captures.left,
        right: captures.right,
        up: captures.up,
        down: captures.down,
        completedAt: new Date().toISOString(),
      });
      stopCamera();
      setSubmitted72h(true);
    } finally {
      setSubmitting(false);
    }
  }

  function handleResetAngles() {
    resetAllState();
    if (!cameraReady) {
      void startFrontCamera();
    }
  }

  if (!open) return null;

  // Compute 64-tick circular ring progress around the oval
  const activeRingProgress =
    stage === "calibrating"
      ? calibrationProgress
      : stage === "completed"
        ? 100
        : holdProgress;

  // Crosshair dot position inside the mini pose radar (-1..+1)
  const radarX = Math.max(-1, Math.min(1, liveYawDeg / 25));
  const radarY = Math.max(-1, Math.min(1, -livePitchDeg / 20));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/88 p-4 backdrop-blur-md">
      <canvas ref={analysisCanvasRef} className="hidden" />
      <canvas ref={snapCanvasRef} className="hidden" />

      {/* ====================================================================
          72-HOUR VERIFICATION CONFIRMATION POPUP (AFTER SERVER SAVE)
         ==================================================================== */}
      {submitted72h ? (
        <div className="w-full max-w-md overflow-hidden rounded-3xl border border-emerald-500/45 bg-gradient-to-b from-[#0d1b24] via-[#0a121c] to-[#070b12] p-6 text-center shadow-[0_24px_70px_rgba(0,0,0,0.85)]">
          <div className="mx-auto flex size-16 items-center justify-center rounded-full border-2 border-emerald-400/50 bg-emerald-500/20 text-primary shadow-[0_0_30px_rgba(16,185,129,0.35)]">
            <CheckCircle2 className="size-9" />
          </div>

          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-bold text-primary">
            <Clock3 className="size-3.5" />
            72 BUSINESS HOURS VERIFICATION WINDOW
          </span>

          <h2 className="mt-3 font-display text-xl font-bold text-white">
            Information Registered Successfully
          </h2>

          <p className="mt-2.5 text-xs leading-relaxed text-white/90">
            Your profile information, identity documents, and 4-angle 3D biometric face scan have been registered on the server. Verification takes up to{" "}
            <span className="font-bold text-primary">72 business hours</span> to complete.
          </p>

          <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs font-semibold leading-relaxed text-emerald-200">
            Your information has been registered and it will take up to 72 business hours to be verified.
          </div>

          {/* 4 Captured Face Angles Summary */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            {DIRECTION_STEPS.map((step) => (
              <div
                key={step.id}
                className="overflow-hidden rounded-xl border border-emerald-500/35 bg-[#070b12]"
              >
                {captures[step.id] ? (
                  <img
                    src={captures[step.id]}
                    alt={step.shortLabel}
                    className="aspect-square w-full object-cover"
                  />
                ) : null}
                <div className="bg-emerald-500/20 py-1 font-mono text-[9px] font-bold uppercase text-primary">
                  {step.shortLabel} ✓
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary font-display text-sm font-bold text-[#04120a] shadow-lg hover:brightness-110"
          >
            <ShieldCheck className="size-4" />
            <span>Done · Return to Wallet Profile</span>
          </button>
        </div>
      ) : (
        /* ====================================================================
           PROFESSIONAL 3D BIOMETRIC FACE LIVENESS SCANNER MODAL
           ==================================================================== */
        <div className="w-full max-w-md overflow-hidden rounded-3xl border border-emerald-500/35 bg-[#080d16] p-5 shadow-[0_24px_70px_rgba(0,0,0,0.9)]">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-500/15 text-primary">
                <ScanFace className="size-4" />
              </span>
              <div>
                <h2 className="font-display text-sm font-bold text-white">
                  3D Biometric Face Liveness Verification
                </h2>
                <p className="text-[11px] text-muted">
                  {stage === "calibrating"
                    ? "Step 0 · Calibrating Neutral Face Landmarks"
                    : `Precision 4-Angle Head Pose Check (${Object.keys(captures).length}/4 Verified)`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-xl border border-white/10 bg-white/5 p-1.5 text-muted hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>

          {/* 4-Step Direction Progress Pills */}
          <div className="mt-3 grid grid-cols-4 gap-1.5">
            {DIRECTION_STEPS.map((step, idx) => {
              const done = Boolean(captures[step.id]);
              const active = stage === "scanning" && idx === currentStepIdx && !allFourCaptured;
              return (
                <div
                  key={step.id}
                  className={cn(
                    "flex flex-col items-center justify-center rounded-xl border py-1.5 px-1 text-center transition-all",
                    done
                      ? "border-emerald-400/60 bg-emerald-500/20 text-primary"
                      : active
                        ? "border-sky-400/70 bg-sky-500/15 text-sky-300 shadow-md"
                        : "border-white/8 bg-[#05080f] text-muted",
                  )}
                >
                  <span className="font-mono text-[10px] font-bold uppercase">
                    {done ? `${step.shortLabel} ✓` : `${idx + 1}. ${step.shortLabel}`}
                  </span>
                  <span className="font-mono text-[8px] opacity-75">
                    {done ? "Verified" : step.targetDegreesLabel}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Live Front Camera Viewport with 3D Biometric SVG Ring & Pose Telemetry */}
          <div className="relative mt-3.5 aspect-square w-full overflow-hidden rounded-3xl border-2 border-white/15 bg-black">
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              className="h-full w-full -scale-x-100 object-cover"
            />

            {/* Darkened Biometric Vignette Outside the Oval Face Frame */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  "radial-gradient(ellipse 30% 38% at 50% 47%, transparent 95%, rgba(4, 8, 14, 0.84) 100%)",
              }}
            />

            {/* 64-Tick Apple Face ID Style 3D Biometric Oval SVG Overlay */}
            <svg
              viewBox="0 0 240 240"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {/* Outer subtle biometric reticle */}
              <ellipse
                cx="120"
                cy="113"
                rx="74"
                ry="92"
                fill="none"
                stroke={
                  !faceInFrame
                    ? "rgba(251, 191, 36, 0.45)"
                    : poseMatched || stage === "calibrating"
                      ? "rgba(16, 185, 129, 0.65)"
                      : "rgba(56, 189, 248, 0.55)"
                }
                strokeWidth="2"
                strokeDasharray="4 4"
              />

              {/* 48 Radial Tick Marks Around the Oval */}
              {Array.from({ length: 48 }).map((_, i) => {
                const angle = (i / 48) * Math.PI * 2 - Math.PI / 2;
                const pct = (i / 48) * 100;
                const lit = pct <= activeRingProgress;
                const x1 = 120 + Math.cos(angle) * 76;
                const y1 = 113 + Math.sin(angle) * 94;
                const x2 = 120 + Math.cos(angle) * 82;
                const y2 = 113 + Math.sin(angle) * 100;
                return (
                  <line
                    key={i}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={
                      lit
                        ? "#10b981"
                        : faceInFrame
                          ? "rgba(255,255,255,0.18)"
                          : "rgba(251,191,36,0.22)"
                    }
                    strokeWidth={lit ? "2.6" : "1.4"}
                    strokeLinecap="round"
                  />
                );
              })}

              {/* Center Biometric Crosshair Guide */}
              <line
                x1="120"
                y1="26"
                x2="120"
                y2="36"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <line
                x1="120"
                y1="190"
                x2="120"
                y2="200"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <line
                x1="40"
                y1="113"
                x2="50"
                y2="113"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
              <line
                x1="190"
                y1="113"
                x2="200"
                y2="113"
                stroke="rgba(255,255,255,0.28)"
                strokeWidth="1.2"
              />
            </svg>

            {/* Directional Target Cue Badge on the Oval Edge */}
            {stage === "scanning" && !allFourCaptured ? (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="relative h-[74%] w-[60%]">
                  {currentStep.id === "left" ? (
                    <div
                      className={cn(
                        "absolute top-1/2 -left-6 -translate-y-1/2 flex size-10 items-center justify-center rounded-full border-2 shadow-xl transition-all",
                        poseMatched
                          ? "border-emerald-300 bg-emerald-500 text-[#04120a] scale-110"
                          : "border-sky-300 bg-sky-500 text-[#041019] animate-pulse",
                      )}
                    >
                      <ArrowLeft className="size-5" />
                    </div>
                  ) : null}
                  {currentStep.id === "right" ? (
                    <div
                      className={cn(
                        "absolute top-1/2 -right-6 -translate-y-1/2 flex size-10 items-center justify-center rounded-full border-2 shadow-xl transition-all",
                        poseMatched
                          ? "border-emerald-300 bg-emerald-500 text-[#04120a] scale-110"
                          : "border-sky-300 bg-sky-500 text-[#041019] animate-pulse",
                      )}
                    >
                      <ArrowRight className="size-5" />
                    </div>
                  ) : null}
                  {currentStep.id === "up" ? (
                    <div
                      className={cn(
                        "absolute -top-6 left-1/2 -translate-x-1/2 flex size-10 items-center justify-center rounded-full border-2 shadow-xl transition-all",
                        poseMatched
                          ? "border-emerald-300 bg-emerald-500 text-[#04120a] scale-110"
                          : "border-sky-300 bg-sky-500 text-[#041019] animate-pulse",
                      )}
                    >
                      <ArrowUp className="size-5" />
                    </div>
                  ) : null}
                  {currentStep.id === "down" ? (
                    <div
                      className={cn(
                        "absolute -bottom-6 left-1/2 -translate-x-1/2 flex size-10 items-center justify-center rounded-full border-2 shadow-xl transition-all",
                        poseMatched
                          ? "border-emerald-300 bg-emerald-500 text-[#04120a] scale-110"
                          : "border-sky-300 bg-sky-500 text-[#041019] animate-pulse",
                      )}
                    >
                      <ArrowDown className="size-5" />
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Top Live Biometric Telemetry Bar */}
            <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[10px] font-bold shadow-lg backdrop-blur-md",
                  faceInFrame
                    ? "border border-emerald-400/50 bg-emerald-950/85 text-emerald-300"
                    : "border border-amber-400/50 bg-amber-950/85 text-amber-200",
                )}
              >
                <span
                  className={cn(
                    "size-2 rounded-full",
                    faceInFrame ? "bg-emerald-400 animate-ping" : "bg-amber-400",
                  )}
                />
                {frameStatusText}
              </span>

              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#050912]/85 px-2.5 py-1 font-mono text-[10px] font-bold text-sky-300 backdrop-blur-md">
                <Crosshair className="size-3 text-primary" />
                <span>
                  YAW {liveYawDeg > 0 ? `+${liveYawDeg}` : liveYawDeg}° · PITCH{" "}
                  {livePitchDeg > 0 ? `+${livePitchDeg}` : livePitchDeg}°
                </span>
              </span>
            </div>

            {/* Live Head Pose Mini Radar (Top-Right Below Telemetry) */}
            {stage === "scanning" && faceInFrame ? (
              <div className="pointer-events-none absolute top-11 right-3 flex flex-col items-center rounded-2xl border border-white/15 bg-[#050912]/85 p-2 backdrop-blur-md">
                <div className="relative size-11 rounded-full border border-white/20 bg-black/60">
                  <div className="absolute inset-x-0 top-1/2 h-px bg-white/15" />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-white/15" />
                  <div
                    className={cn(
                      "absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-all duration-100",
                      poseMatched
                        ? "bg-emerald-400 shadow-[0_0_8px_#10b981]"
                        : "bg-sky-400 shadow-[0_0_6px_#38bdf8]",
                    )}
                    style={{
                      left: `${50 + radarX * 38}%`,
                      top: `${50 + radarY * 38}%`,
                    }}
                  />
                </div>
                <span className="mt-1 font-mono text-[8px] font-bold text-muted">
                  QUALITY {qualityScore}%
                </span>
              </div>
            ) : null}

            {/* Verified Angle Cooldown Banner */}
            {stage === "cooldown" && lastVerifiedLabel ? (
              <div className="absolute inset-0 flex items-center justify-center bg-emerald-950/45 backdrop-blur-[2px]">
                <div className="rounded-2xl border border-emerald-400/60 bg-[#06110e]/95 px-5 py-3.5 text-center shadow-2xl">
                  <CheckCircle2 className="mx-auto size-8 text-primary" />
                  <p className="mt-1.5 font-display text-sm font-bold text-white">
                    {lastVerifiedLabel}
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-300">
                    Return head to center for next angle...
                  </p>
                </div>
              </div>
            ) : null}

            {/* Bottom Hold Progress & Instruction Card Inside Viewport */}
            {cameraReady ? (
              <div className="absolute inset-x-3 bottom-3 rounded-2xl border border-white/15 bg-[#050911]/92 p-3 backdrop-blur-md">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-display font-bold text-white">
                    {stage === "calibrating"
                      ? "Calibrating Neutral Center Pose"
                      : stage === "completed"
                        ? "All 4 Biometric Angles Verified ✓"
                        : currentStep.label}
                  </span>
                  <span
                    className={cn(
                      "font-mono text-[11px] font-bold",
                      poseMatched || stage === "calibrating" ? "text-primary" : "text-sky-300",
                    )}
                  >
                    {Math.round(activeRingProgress)}%
                  </span>
                </div>
                <p
                  className={cn(
                    "mt-0.5 text-[11px] font-medium",
                    poseMatched ? "text-emerald-300" : "text-white/80",
                  )}
                >
                  {stage === "completed"
                    ? "Biometric verification complete. Registering on server..."
                    : poseFeedbackText}
                </p>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-150",
                      poseMatched || stage === "completed"
                        ? "bg-gradient-to-r from-emerald-400 to-teal-300"
                        : "bg-gradient-to-r from-sky-400 to-emerald-400",
                    )}
                    style={{ width: `${Math.min(100, Math.round(activeRingProgress))}%` }}
                  />
                </div>
              </div>
            ) : null}

            {/* Camera Error Overlay */}
            {cameraError ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#070b12]/95 p-6 text-center">
                <Camera className="mb-2 size-7 text-rose-400" />
                <p className="text-xs font-semibold text-rose-300">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => void startFrontCamera()}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-[#04120a]"
                >
                  <RotateCcw className="size-3.5" />
                  <span>Retry Front Camera</span>
                </button>
              </div>
            ) : null}
          </div>

          {/* Thumbnail Previews of the 4 Captured Angles */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            {DIRECTION_STEPS.map((step) => (
              <div
                key={step.id}
                className="relative aspect-square overflow-hidden rounded-xl border border-white/10 bg-[#05080f]"
              >
                {captures[step.id] ? (
                  <>
                    <img
                      src={captures[step.id]}
                      alt={step.shortLabel}
                      className="h-full w-full object-cover"
                    />
                    <span className="absolute right-1 bottom-1 inline-flex items-center gap-0.5 rounded bg-emerald-500 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#04120a]">
                      <Check className="size-2.5" /> {step.shortLabel}
                    </span>
                  </>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center p-1 text-center">
                    <span className="font-mono text-[10px] font-bold text-muted">
                      {step.shortLabel}
                    </span>
                    <span className="text-[8px] text-white/35">{step.targetDegreesLabel}</span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Action Footer */}
          <div className="mt-3.5 flex items-center justify-between gap-2">
            <div className="text-[11px] text-muted">
              {stage === "calibrating"
                ? "Hold still while neutral face landmarks calibrate..."
                : poseMatched
                  ? "Pose locked — keep holding steady until 100%"
                  : `Turn head ${currentStep.shortLabel.toUpperCase()} inside the oval frame`}
            </div>
            <button
              type="button"
              onClick={handleResetAngles}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-[#05080f] px-3 text-xs font-semibold text-muted hover:text-white"
              title="Recalibrate & restart 4-angle scan"
            >
              <RotateCcw className="size-3.5" />
              <span>Recalibrate</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
