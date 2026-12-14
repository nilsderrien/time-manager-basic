/**
 * Port of the current time, injected into the use cases that compare dates
 * (token expiry...) so the tests can move time without waiting.
 */

/** Returns the current instant. */
export type Clock = () => Date;

/** The real clock. */
export const systemClock: Clock = () => new Date();
