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

  return {
    ...(config as ExpoConfig),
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
