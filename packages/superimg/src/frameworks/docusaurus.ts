//! Docusaurus integration (`@foxworth/superimg/docusaurus`).

export type SuperimgDocusaurusOptions = {
  id?: string;
  asyncWebAssembly?: boolean;
  asyncWebAssemblyOnServer?: boolean;
  fallbackText?: string;
};

export type NormalizedSuperimgDocusaurusOptions = {
  id: string;
  asyncWebAssembly: boolean;
  asyncWebAssemblyOnServer: boolean;
  fallbackText: string;
};

export function normalizeOptions(
  options: SuperimgDocusaurusOptions | undefined,
): NormalizedSuperimgDocusaurusOptions {
  return {
    id: options?.id ?? "default",
    asyncWebAssembly: options?.asyncWebAssembly !== false,
    asyncWebAssemblyOnServer: options?.asyncWebAssemblyOnServer === true,
    fallbackText: options?.fallbackText ?? "Loading preview…",
  };
}

export type SuperimgDocusaurusPlugin = {
  name: string;
  configureWebpack: (
    config: unknown,
    isServer: boolean,
    utils?: unknown,
    content?: unknown,
  ) => { experiments?: { asyncWebAssembly?: boolean } } | Record<string, never>;
};

export default function superimgDocusaurus(
  _context: unknown,
  opts: SuperimgDocusaurusOptions = {},
): SuperimgDocusaurusPlugin {
  const options = normalizeOptions(opts);
  return {
    name: "docusaurus-plugin-superimg",
    configureWebpack(_config, isServer) {
      if (!options.asyncWebAssembly) return {};
      if (isServer && !options.asyncWebAssemblyOnServer) return {};
      return {
        experiments: {
          asyncWebAssembly: true,
        },
      };
    },
  };
}
