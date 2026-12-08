// Node's type stripper does not add .ts to extensionless relative imports.
// This hook is only for unit tests that import the Astro/TS graph.
export async function resolve(specifier, context, nextResolve) {
  const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
  if (!isRelative || /\.[cm]?[jt]s$|\.json$|\.node$/i.test(specifier)) {
    return nextResolve(specifier, context);
  }
  try {
    return await nextResolve(`${specifier}.ts`, context);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  }
  try {
    return await nextResolve(`${specifier}.js`, context);
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  }
  return nextResolve(specifier, context);
}
