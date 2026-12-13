import { requestedGestures, validateGestures } from "./gestureIntent";
import { LiveStreamError } from "./liveShared";
import { validateOpenUiProgram } from "./liveRepair";
import { validateRequestFidelity } from "./requestFidelity";

/** A contradiction is not a syntax issue. The model gets its own request, not workspace metadata. */
const conflict = "A recorded measurement conflicts with its row and field. Restore the requested values and units without moving them to another row.";

export function creationCheck(prompt: string, reviewedSelection = false) {
  const gestures = requestedGestures(prompt);
  return (code: string) => {
    const errors = [...validateOpenUiProgram(code).errors, ...validateGestures(gestures,code)];
    if (!reviewedSelection && validateRequestFidelity(prompt,code).length) errors.push(conflict);
    return { ok:!errors.length, errors };
  };
}

export function afterInvalidCreation(errors: readonly string[]) {
  return new LiveStreamError({type:errors.includes(conflict) ? "measurement_conflict" : "parse_error",
    message:"The generated tool is incomplete. Review your request."});
}

export function afterUnsuccessfulRepair(errors: readonly string[]) {
  return errors.includes(conflict)
    ? new LiveStreamError({ type:"measurement_conflict", message:"Generated measurement did not match the request." })
    : new LiveStreamError({ type:"parse_error", message:"Live model returned invalid OpenUI Lang after auto-repair. Retry or switch model." });
}
