import { Capacitor } from '@capacitor/core';
import { sharedAudioEngine } from '../audio/AudioEngine';

export function isNativeIosApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';
}

export function getYouTubePlayerOrigin(): string {
  if (typeof window === 'undefined') return 'https://localhost';
  const origin = window.location.origin;
  if (
    origin.startsWith('capacitor://') ||
    origin.startsWith('ionic://') ||
    origin === 'null'
  ) {
    return 'https://localhost';
  }
  return origin;
}

function bindNativeAudioUnlock(): void {
  // Visual controls, including the skin gallery, also receive these global gestures.
  if (!window.AudioContext && !('webkitAudioContext' in window)) return;
  const unlock = () => {
    sharedAudioEngine.unlockForMobile();
  };
  window.addEventListener('touchstart', unlock, { passive: true });
  window.addEventListener('pointerdown', unlock, { passive: true });
}

export async function bootstrapNativeShell(): Promise<void> {
  bindNativeAudioUnlock();
  if (!Capacitor.isNativePlatform()) return;

  document.documentElement.classList.add('native-ios-app');

  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    await StatusBar.setOverlaysWebView({ overlay: true });
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    // Status bar plugin is optional on web preview.
  }

  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide();
  } catch {
    // Splash screen plugin is optional on web preview.
  }
}
