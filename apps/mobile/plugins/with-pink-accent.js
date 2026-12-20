// Android's own accent color, or the cursor in a text field falls back to the default green whenever
// Android draws it again from the theme. The app sets it pink too (`pinkCaret`), but that doesn't always last.
const { AndroidConfig, withAndroidColors, withAndroidStyles } = require('expo/config-plugins');

module.exports = function withPinkAccent(config, { color }) {
  config = withAndroidColors(config, (cfg) => {
    cfg.modResults = AndroidConfig.Colors.assignColorValue(cfg.modResults, { name: 'colorAccent', value: color });
    return cfg;
  });
  return withAndroidStyles(config, (cfg) => {
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'colorAccent',
      value: '@color/colorAccent',
    });
    return cfg;
  });
};
