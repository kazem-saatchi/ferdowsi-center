// The keys of ElectionTally rows, shared by the writers (opening, casting) and
// the count. Client-safe.

/** The key of a race's tally row for ballots that chose nobody in it. */
export const BLANK_TALLY_KEY = "BLANK";
