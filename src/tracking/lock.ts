// Serializes the jobs that read and write the per-queue rank snapshots: a
// tracking cycle still running at the daily reset could otherwise count a
// game on the wrong day, or have its rank update overwritten by the reset.
let tail: Promise<unknown> = Promise.resolve();

export function runExclusive<T>(job: () => Promise<T>): Promise<T> {
	const run = tail.then(job, job);
	// The next job waits for this one whatever its outcome.
	tail = run.catch(() => undefined);
	return run;
}

// Resolves once the running job (and the ones already queued) are done —
// used to stop cleanly without cutting a tracking cycle in half.
export function whenIdle(): Promise<void> {
	return tail.then(() => undefined);
}
