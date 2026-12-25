// Compares a selfie with a person's reference photo using Amazon Rekognition (a face-matching service).
//
// It is OFF until AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY are set. When it is off, Desk works exactly
// as before and someone who checks attendance verifies selfies by hand.
//
// The AI never rejects anyone. It only decides between "sure enough to verify" and "a person should look".
import { RekognitionClient, CompareFacesCommand } from "@aws-sdk/client-rekognition";

// At or above AUTO the selfie is verified automatically. Between REVIEW and AUTO, or below, a person looks.
const num = (v, fallback) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : fallback);
const AUTO = () => num(process.env.FACE_MATCH_AUTO, 95);
const REVIEW = () => num(process.env.FACE_MATCH_REVIEW, 80);

export const aiEnabled = () => !!(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);

let client;
const rekognition = () =>
  (client ??= new RekognitionClient({
    region: process.env.AWS_REGION || "ap-south-1",
    ...(process.env.REKOGNITION_ENDPOINT ? { endpoint: process.env.REKOGNITION_ENDPOINT } : {}),
  }));

// Returns { result, score } where result is:
//   match   - very likely the same person (auto-verified)
//   unsure  - looks similar, but a person should check (also used when more than one face is in the selfie)
//   nomatch - does not look like the reference photo
//   noface  - no clear face found in the selfie
//   error   - the check could not run (a person should check)
export async function compareFaces(referenceBytes, selfieBytes) {
  try {
    const out = await rekognition().send(
      new CompareFacesCommand({
        SourceImage: { Bytes: new Uint8Array(referenceBytes) },
        TargetImage: { Bytes: new Uint8Array(selfieBytes) },
        SimilarityThreshold: 0, // we judge the score ourselves
      }),
      { abortSignal: AbortSignal.timeout(8000) }
    );
    const matches = out.FaceMatches ?? [];
    const facesInSelfie = matches.length + (out.UnmatchedFaces ?? []).length;
    const score = Math.max(0, ...matches.map((m) => m.Similarity ?? 0));
    if (facesInSelfie === 0) return { result: "noface", score: null };
    // Two people in one selfie: one of them could match, so a person must look.
    if (facesInSelfie > 1) return { result: score >= REVIEW() ? "unsure" : "nomatch", score };
    if (score >= AUTO()) return { result: "match", score };
    return { result: score >= REVIEW() ? "unsure" : "nomatch", score };
  } catch (e) {
    if (e?.name === "InvalidParameterException") return { result: "noface", score: null };
    console.error("Face check failed:", e?.name, e?.message);
    return { result: "error", score: null };
  }
}

// Turns the saved value ("match:97.3", "noface", ...) into words for the screen.
export function describeAi(value) {
  if (!value) return null;
  const [kind, score] = value.split(":");
  const pct = score ? `${Math.round(Number(score))}%` : "";
  switch (kind) {
    case "match": return { tone: "green", text: `AI match ${pct}` };
    case "unsure": return { tone: "yellow", text: `AI unsure ${pct}` };
    case "nomatch": return { tone: "red", text: `AI: not like reference ${pct}` };
    case "noface": return { tone: "red", text: "AI: no clear face" };
    case "noref": return { tone: "grey", text: "No reference photo yet" };
    default: return { tone: "red", text: "AI check did not run" };
  }
}
