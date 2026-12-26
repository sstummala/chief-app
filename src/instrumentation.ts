/** Runs once when the app's server starts. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { warmReader } = await import('@/lib/mac-reader');
  void warmReader(); // Not awaited: the app must not wait for it.
}
