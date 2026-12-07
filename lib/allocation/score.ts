export type ScoreWeights = {
  w_events: number;
  cap_events: number;
  w_awards: number;
  cap_awards: number;
  w_role: number;
  w_cert: number;
};

export type ScoreInput = {
  firstTimer: boolean;
  pastEvents: number;
  awards: number;
  heldRole: boolean;
  certApproved: boolean;
};

/**
 * First-timers score 0. Otherwise:
 * min(past_events, cap) x w_events + min(awards, cap) x w_awards + held_role x w_role + approved_certificate x w_cert
 */
export function delegateScore(d: ScoreInput, w: ScoreWeights): number {
  if (d.firstTimer) return 0;
  return (
    Math.min(Math.max(0, d.pastEvents), w.cap_events) * w.w_events +
    Math.min(Math.max(0, d.awards), w.cap_awards) * w.w_awards +
    (d.heldRole ? w.w_role : 0) +
    (d.certApproved ? w.w_cert : 0)
  );
}
