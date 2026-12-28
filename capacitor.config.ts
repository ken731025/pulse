import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pulse.bm98',
  appName: 'PULSE',
  webDir: 'dist',
  backgroundColor: '#06070d',
  zoomEnabled: false,
  ios: {
    contentInset: 'never',
    scrollEnabled: false,
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    backgroundColor: '#06070d',
    limitsNavigationsToAppBoundDomains: false,
  },
  server: {
    hostname: 'localhost',
    // 實機 WKWebView 播本機 mp4 時，https scheme 比 capacitor:// 穩定。
    iosScheme: 'https',
    allowNavigation: [
      '*.youtube.com',
      '*.youtube-nocookie.com',
      '*.youtu.be',
      '*.googlevideo.com',
      '*.ytimg.com',
      '*.ggpht.com',
      '*.google.com',
      '*.gstatic.com',
      '*.googleapis.com',
    ],
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
      launchShowDuration: 900,
      backgroundColor: '#06070dff',
      showSpinner: false,
    },
    StatusBar: {
      overlaysWebView: true,
      style: 'DARK',
      backgroundColor: '#06070d',
    },
  },
};

export default config;
