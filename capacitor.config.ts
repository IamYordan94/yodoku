import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.yodoku',
  appName: 'Yodoku',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 400,
      backgroundColor: '#141414',
      showSpinner: false,
      launchFadeOutDuration: 250,
      // Android 11 and older show a picture: fill the screen without stretching it.
      androidScaleType: 'CENTER_CROP',
    },
    LocalNotifications: {
      // The daily reminder shows the sticker Y, not Android's generic "i".
      smallIcon: 'ic_stat_yodoku',
      iconColor: '#141414',
    },
  },
};

export default config;
