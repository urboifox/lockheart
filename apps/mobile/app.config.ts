import { existsSync } from 'node:fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Dynamic layer over app.json:
 *  - google-services.json (Firebase, needed for push) is used only when present, so the app
 *    still builds before Firebase is set up. On EAS it can come from a file env var
 *    GOOGLE_SERVICES_JSON (see SETUP.md).
 *  - The EAS project id can come from EAS_PROJECT_ID or app.json's extra.eas.projectId.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ?? (existsSync('./google-services.json') ? './google-services.json' : undefined);
  const projectId = process.env.EAS_PROJECT_ID ?? config.extra?.eas?.projectId;
  // Store builds talk to the HTTPS server only; dev builds may use http:// on the LAN.
  const isProduction = process.env.EAS_BUILD_PROFILE === 'production';
  if (isProduction && (!googleServicesFile || !existsSync(googleServicesFile))) {
    throw new Error(
      'Production build without google-services.json: push would never work. ' +
        'Set GOOGLE_SERVICES_JSON to the file (EAS env var on cloud builds, an absolute path for --local builds).',
    );
  }
  const plugins = (config.plugins ?? []).map((p) =>
    isProduction && Array.isArray(p) && p[0] === 'expo-build-properties'
      ? [p[0], { ...p[1], android: { ...p[1]?.android, usesCleartextTraffic: false } }]
      : p,
  );

  return {
    ...(config as ExpoConfig),
    plugins,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
    extra: {
      ...config.extra,
      eas: { ...config.extra?.eas, ...(projectId ? { projectId } : {}) },
    },
  };
};
