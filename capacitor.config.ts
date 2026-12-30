/**
 * Capacitor configuration for building ALSHUKRI PLUS as an Android APK or iOS app.
 * Run:
 *   npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios
 *   npm run build
 *   npx cap add android
 *   npx cap sync android
 *   cd android && ./gradlew assembleDebug
 */
const config = {
  appId: 'com.alshukri.plus',
  appName: 'ALSHUKRI PLUS',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    // Set to your deployed server URL when packaging the live backend APK:
    // url: 'https://your-deployed-alshukri-plus-url.com',
  },
  android: {
    backgroundColor: '#08080A',
    allowMixedContent: false,
  },
  ios: {
    backgroundColor: '#08080A',
    contentInset: 'automatic',
  },
};

export default config;
