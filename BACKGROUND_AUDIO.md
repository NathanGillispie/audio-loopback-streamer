# Background Audio on iOS

This document explains how to enable background audio playback on iOS devices.

## Overview

The application now supports background audio playback with the following features:

- **MediaSession API**: Tells iOS this is media content (shows on lock screen)
- **PWA Support**: Install as a Progressive Web App for enhanced capabilities
- **Auto-resume**: Automatically resumes audio when suspended
- **Visibility Handling**: Keeps audio alive when switching apps

## How It Works

### 1. **Browser Backgrounded (Switching Apps)**
✅ **Works automatically** - Audio continues when you switch to another app

### 2. **Browser Minimized**
✅ **Works automatically** - Audio continues in the background

### 3. **Browser Completely Closed**
⚠️ **Limited** - iOS Safari terminates the page when browser is closed
✅ **Works as PWA** - If installed to home screen, audio can persist longer

## iOS Setup Instructions

### Option A: Use in Safari (Basic Background Support)
1. Open the app in Safari
2. Click "Start Audio"
3. Audio will continue when you switch apps or minimize Safari
4. Lock screen controls will appear

**Limitations:**
- Audio stops when Safari is completely closed/force-quit
- Limited background time (iOS may suspend after a while)

### Option B: Install as PWA (Best Background Support)
1. Open the app in Safari
2. Tap the Share button (⎋)
3. Scroll down and tap "Add to Home Screen"
4. Tap "Add"
5. Launch the app from your home screen
6. Click "Start Audio"

**Benefits:**
- Better background persistence
- Runs in standalone mode (no Safari UI)
- Faster launch times
- Offline capability

## Features Implemented

### Silent Audio Keepalive (Critical for iOS)
- Plays a silent looping audio track in the background
- **Essential** for maintaining iOS audio session
- Prevents automatic pause when swiping down notifications
- Keeps media controls active on lock screen
- Volume set to 0.01 (nearly silent but iOS detects it)

### MediaSession API
- Displays audio metadata on lock screen
- Shows "Audio Loopback Stream" with controls
- Responds to play/pause from control center
- Keeps audio session active
- Integrates with iOS Control Center and lock screen

### Visibility Handling
- Monitors when page is hidden/visible
- Auto-resumes audio context if suspended
- Prevents accidental audio interruption
- Warns before closing if audio is playing

### Service Worker
- Caches app for offline use
- Enables PWA installation
- Faster subsequent loads
- Version update notifications

## Technical Details

### Why MediaStream + Audio Element is Required

iOS has a critical limitation: the Web Audio API alone is **not sufficient** to maintain an active audio session when the screen is locked. Without an actual `<audio>` element playing real audio data:

- ❌ MediaSession controls don't appear reliably
- ❌ Audio pauses when swiping down for notifications
- ❌ Audio stops when screen is locked
- ❌ Audio stops when switching apps
- ❌ Lock screen controls don't work

**Solution:** We use a dual approach:

1. **MediaStream Destination** (Primary - for lock screen):
   - Routes Web Audio API output to a MediaStream
   - Connects MediaStream to an `<audio>` element
   - iOS sees "real" audio content flowing through an audio element
   - Maintains audio session when screen is locked
   - Enables full lock screen controls

2. **Silent Audio Loop** (Fallback):
   - Plays a silent looping audio track as backup
   - Volume set to 0.01 (iOS ignores volume=0)
   - Provides additional session persistence
   - Helps maintain audio category

This combination tells iOS: "This is legitimate media playback, keep it alive even when locked."

### Audio Context Management
```javascript
// Auto-resume on suspension (iOS suspends audio when backgrounded)
if (audioContext.state === 'suspended') {
  audioContext.resume()
}
```

### MediaSession Integration
```javascript
navigator.mediaSession.metadata = new MediaMetadata({
  title: 'Audio Loopback Stream',
  artist: 'Live Audio',
  album: 'System Audio Capture'
})
```

### Background State Handling
```javascript
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // Keep audio running
  }
})
```

## Limitations

### iOS Safari Constraints
iOS has strict policies for web apps to preserve battery and security:

1. **Complete Browser Close**: Page terminates (native behavior)
2. **Background Time Limits**: iOS may suspend after ~30 seconds of inactivity
3. **No True Background**: Web apps can't run indefinitely like native apps
4. **WebSocket Limits**: Connection may close in background (app reconnects automatically)

### What We Can't Do
- Keep audio running when Safari is force-quit
- Run indefinitely without user interaction
- Bypass iOS background execution limits
- Prevent iOS from suspending the app after extended background time

## Best Practices

### For Longest Background Playback:
1. **Install as PWA** (adds to home screen)
2. **Keep screen on occasionally** (prevents deep suspension)
3. **Use lock screen controls** (shows iOS this is active media)
4. **Avoid force-quitting** (swipe up from app switcher)

### Monitoring Audio State:
- Check the status panel for real-time state
- Green = Running
- Yellow = Suspended (attempting to resume)
- Red = Stopped/Error

## Troubleshooting

### Audio stops when screen is locked
**This should now work!** The MediaStream audio element maintains the session when locked.

If audio still stops when you lock the screen:
1. Check logs for "🔊 MediaStream audio playing (iOS lock screen active)"
2. **Critical**: Must be running as PWA (added to home screen) - Safari browser mode has stricter limits
3. Look for console errors: `[iOS Audio] MediaStream...`
4. Ensure you see "MediaStream audio started for lock screen support" in logs
5. Try force-closing and reopening the app

### Audio pauses when I swipe down for notifications
**This should now be fixed!** The MediaStream + silent audio maintains the session.

If still happening:
1. Verify "MediaStream audio playing" appears in logs
2. Make sure you're running as PWA (added to home screen)
3. Check browser console for `[iOS Audio]` debug messages
4. Try toggling playback off/on

### Lock screen controls don't appear
**After update:** Controls should appear immediately when audio starts.

If not appearing:
1. Check logs for "iOS audio session keepalive active"
2. Ensure app is added to home screen as PWA
3. Try toggling audio off/on
4. Check that you granted audio permissions

### Audio stops when I switch apps
- Should NOT happen with new silent audio keepalive
- Check logs for "Silent audio paused" warnings
- If happening: ensure you're running as installed PWA
- The app auto-resumes, but may take 1-2 seconds

### Audio stops after a few minutes in background
- iOS background time limits may still apply
- Less common with silent audio keepalive active
- Briefly open the app to refresh background timer
- This is an iOS system limitation

### "Keepalive audio failed" error in logs
This means the silent audio couldn't start:
1. Try restarting the app
2. Make sure you clicked "Start Audio" (user gesture required)
3. Check iOS Settings → Safari → Camera & Microphone access
4. Try adding to home screen as PWA

### App disconnects from server
- WebSocket auto-reconnects (check logs)
- Normal behavior when backgrounded
- Reconnection happens within seconds
- Not affected by silent audio feature

## For Native-Like Experience

If you need true background audio that persists through browser close, consider:
1. Building a native iOS app wrapper (React Native, Flutter, etc.)
2. Using a desktop browser (no background restrictions)
3. Running on Android (less restrictive background policies)

## Debug Logs

The app logs all background audio events to help you understand what's happening:

### In-App Logs (visible in UI):
- "🔊 MediaStream audio playing (iOS lock screen active)" - Lock screen support is working
- "▶️ Playback started" - Audio streaming began
- "Page backgrounded, maintaining audio stream..." - App backgrounded
- "Audio context suspended, attempting to resume..." - iOS suspended audio
- "Audio context resumed" - Audio restored successfully
- "MediaSession API configured for background audio" - Lock screen controls enabled

### Browser Console Logs (for debugging):
Open Safari Dev Tools and look for:
- `[iOS Audio] MediaStream playing, lock screen will stay active` - Success!
- `[iOS Audio] Context suspended, attempting resume...` - Recovering from suspension
- `[iOS Audio] MediaStream paused` - Something paused the stream
- `[iOS Audio] Failed to start MediaStream` - Critical error

### How to View Console Logs on iOS:
1. Connect iPhone to Mac via USB
2. On Mac: Safari → Develop → [Your iPhone] → [Your App]
3. Console tab shows all `[iOS Audio]` debug messages
4. Lock your screen and watch what happens

### Key Success Indicators:
✅ See "🔊 MediaStream audio playing" in app logs  
✅ See `[iOS Audio] MediaStream playing` in console  
✅ Lock screen shows media controls  
✅ Notifications don't pause audio  
✅ Screen lock doesn't stop audio  
