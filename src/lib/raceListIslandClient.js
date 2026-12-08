/** Browser-safe predicate. The island imports this file; it must not touch Node builtins. */

export function shouldFetchLocalDataset(args) {
  return Boolean(args?.localRowsUrl)
    && !args.hasInlineRows
    && !args.alreadyLoaded
    && Boolean(args.interactionBeyondSnapshot);
}
